import assert from "node:assert/strict";
import { test } from "node:test";
import "fake-indexeddb/auto";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { emptyState, makeEvent } from "../src/coach.ts";
import { createOnboardingDraft } from "../src/planning.ts";

const archiveName = "private-gym-coach";
const profile = {
  type: "profile",
  name: "原档案",
  goal: "熟悉场地",
  days: [1, 4],
  minutes: 30,
};
const currentDay = "2026-05-20";
let moduleId = 0;
function openTab() {
  return import("../src/storage.ts?reset-test-tab=" + ++moduleId);
}
function fakeBrowser(t) {
  const original = globalThis.indexedDB;
  globalThis.indexedDB = new IDBFactory();
  t.after(() => {
    globalThis.indexedDB = original;
  });
}
function open(name, version, upgrade = () => {}) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function finish(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}
async function rows(db, store) {
  const tx = db.transaction(store);
  const request = tx.objectStore(store).getAll();
  await finish(tx);
  return request.result;
}
async function seedV1(event) {
  const db = await open(archiveName, 1, (db) => {
    db.createObjectStore("events", { autoIncrement: true }).createIndex(
      "eventId",
      "id",
      { unique: true },
    );
    db.createObjectStore("unrelated");
  });
  const tx = db.transaction(["events", "unrelated"], "readwrite");
  tx.objectStore("events").add(event);
  tx.objectStore("unrelated").put("其余资料", "untouched");
  await finish(tx);
  db.close();
}

test("旧库升级保留历史，清空只删本应用个人事件，空档案离线重开可使用", async (t) => {
  fakeBrowser(t);
  await seedV1(makeEvent(profile, "legacy"));
  const other = await open("other-application", 1, (db) =>
    db.createObjectStore("entries"),
  );
  t.after(() => other.close());
  const tx = other.transaction("entries", "readwrite");
  tx.objectStore("entries").put("别的应用", "record");
  await finish(tx);
  const network = t.mock.method(globalThis, "fetch", () => {
    throw Error("离线");
  });
  const cacheApi = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    get() {
      throw Error("不应接触离线资源");
    },
  });
  t.after(() => {
    if (cacheApi) Object.defineProperty(globalThis, "caches", cacheApi);
    else delete globalThis.caches;
  });
  const tab = await openTab();
  const loaded = await tab.loadCoach();
  assert.equal(loaded.profile.name, "原档案");
  assert.equal(tab.coachGeneration(loaded), 0);
  const clean = await tab.resetCoach(0);
  assert.deepEqual(clean, { ...emptyState(), storageGeneration: 1 });
  const raw = await open(archiveName, 2);
  t.after(() => raw.close());
  assert.deepEqual(await rows(raw, "events"), []);
  assert.deepEqual(await rows(raw, "unrelated"), ["其余资料"]);
  assert.deepEqual(await rows(other, "entries"), ["别的应用"]);
  const reopened = await openTab();
  assert.deepEqual(await reopened.loadCoach(), clean);
  const fresh = await reopened.dispatch(
    { ...profile, name: "新档案" },
    "legacy",
    1,
  );
  assert.equal(fresh.profile.name, "新档案");
  assert.deepEqual(fresh.seen, ["legacy"]);
  assert.equal(network.mock.callCount(), 0);
});

test("两个标签页同时保存与清空，迟到的旧草稿、首次保存和旧清除弹窗都无效", async (t) => {
  fakeBrowser(t);
  const [a, b] = await Promise.all([openTab(), openTab()]);
  const [first, second] = await Promise.all([a.loadCoach(), b.loadCoach()]);
  const stale = a.coachGeneration(first);
  const draft = createOnboardingDraft(currentDay);
  const oldSave = {
    type: "saveOnboarding",
    draft: { ...draft, name: "不应复活的人名" },
    expectedDraftRevision: null,
  };
  let timer;
  let stop;
  const heardReset = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Error("另一标签页未收到清除信号")), 3000);
    stop = a.subscribeCoach((reason) => {
      if (reason === "reset") resolve();
    });
  });
  t.after(() => {
    clearTimeout(timer);
    stop();
  });
  const results = await Promise.allSettled([
    a.dispatch(profile, "in-flight", stale),
    b.resetCoach(b.coachGeneration(second)),
    a.dispatch(oldSave, "old-queued", stale),
  ]);
  assert.equal(results[1].status, "fulfilled");
  await heardReset;
  clearTimeout(timer);
  assert.deepEqual(await a.loadCoach(), {
    ...emptyState(),
    storageGeneration: 1,
  });
  await assert.rejects(a.dispatch(oldSave, "old-autosave", stale), /已清空/);
  await assert.rejects(a.dispatch(oldSave, "unbound-old-client"), /已清空/);
  const after = await b.dispatch(
    { ...profile, name: "后来新建" },
    "new-profile",
    1,
  );
  await assert.rejects(a.resetCoach(stale), /已清空/);
  assert.deepEqual(await a.loadCoach(), after);
  assert.deepEqual(after.seen, ["new-profile"]);
});

test("清空中途写入失败会回滚全部变更，订阅者只收到已提交的清除", async (t) => {
  fakeBrowser(t);
  const tab = await openTab();
  const saved = await tab.dispatch(profile, "existing");
  const notices = [];
  const off = tab.subscribeCoach((reason) => notices.push(reason));
  t.after(off);
  const original = IDBObjectStore.prototype.put;
  const failure = t.mock.method(
    IDBObjectStore.prototype,
    "put",
    function (...args) {
      if (this.name === "archive-meta") throw new Error("模拟元数据写入失败");
      return original.apply(this, args);
    },
  );
  await assert.rejects(tab.resetCoach(0), /模拟元数据写入失败/);
  assert.deepEqual(await tab.loadCoach(), saved);
  assert.deepEqual(notices, []);
  failure.mock.restore();
  assert.equal((await tab.resetCoach(0)).storageGeneration, 1);
  assert.deepEqual(notices, ["reset"]);
});

test("首访空库可直接重新开始；已有损坏事件也能清除", async (t) => {
  fakeBrowser(t);
  const pristine = await openTab();
  assert.deepEqual(await pristine.resetCoach(0), {
    ...emptyState(),
    storageGeneration: 1,
  });
  const raw = await open(archiveName, 2);
  t.after(() => raw.close());
  const tx = raw.transaction("events", "readwrite");
  tx.objectStore("events").add({
    id: "broken",
    localDay: "错误日期",
    at: "未知",
    command: profile,
  });
  await finish(tx);
  await assert.rejects(pristine.loadCoach(), /训练事件日期无效/);
  assert.deepEqual(await pristine.resetCoach(1), {
    ...emptyState(),
    storageGeneration: 2,
  });
  assert.deepEqual(await rows(raw, "events"), []);
});
