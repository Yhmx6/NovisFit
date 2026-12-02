// npm run build 后运行 node --experimental-strip-types scripts/test-training.mjs。使用独立端口和临时浏览器档案。
import assert from "node:assert/strict";
import { launchTestBrowser } from "./test-browser.mjs";
import { preview } from "vite";
import { setTimeout as delay } from "node:timers/promises";
import { makeEvent, replay } from "../src/coach.ts";
import { activities } from "../src/knowledge.ts";
import { createOnboardingDraft } from "../src/planning.ts";
import { trainingArchive } from "../src/backup.ts";
import { weekUpgradeFixture, reviewDay } from "../tests/fixtures/week-upgrade.mjs";
let root;
const date1 = "2026-06-01",
  wk2 = "2026-06-08";
const now = (d) => new Date(d + "T10:00:00+08:00");
const cases = [
  ["endurance", "walk"],
  ["endurance", "treadmill-walk"],
  ["endurance", "recumbent-bike"],
  ["strength", "chest-press"],
  ["strength", "pec-fly"],
  ["strength", "wall-pushup"],
  ["muscle", "leg-press"],
  ["muscle", "leg-extension"],
  ["muscle", "chair-rise"],
  ["strength", "seated-row"],
  ["strength", "lat-pulldown"],
  ["strength", "dumbbell-curl"],
];
// 只读临时浏览器的事件，用同一公开回放接口核对界面写入的事实。
async function getState(page) {
  const events = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const opened = indexedDB.open("private-gym-coach");
        opened.onerror = () => reject(opened.error);
        opened.onsuccess = () => {
          const db = opened.result;
          const rows = db
            .transaction("events", "readonly")
            .objectStore("events")
            .getAll();
          rows.onsuccess = () => {
            db.close();
            resolve(rows.result);
          };
          rows.onerror = () => {
            db.close();
            reject(rows.error);
          };
        };
      }),
  );
  return replay(events);
}
async function expectState(page, predicate) {
  const deadline = Date.now() + 7500;
  do {
    if (predicate(await getState(page))) return;
    await delay(45);
  } while (Date.now() < deadline);
  throw new Error("未读到预期的训练日志。");
}
async function prepare(b, focus, id, width = 390, options = {}) {
  const ctx = await b.newContext({
      viewport: { width, height: 850 },
      timezoneId: "Asia/Singapore",
    }),
    p = await ctx.newPage();
  p.setDefaultTimeout(7000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  const rowDay = ["seated-row", "lat-pulldown", "dumbbell-curl"].includes(id)
    ? wk2
    : date1;
  await p.clock.setFixedTime(now(date1));
  await p.goto(root + "/#console", { waitUntil: "networkidle" });
  const draft = {
    ...createOnboardingDraft(date1),
    name: "训练测试",
    age: 30,
    health: "ready",
    limitationsStatus: "none",
    goalStatus: "stated",
    goal: "按场地练习",
    goalFocus: focus,
    days: [1, 4],
    minutes: 30,
    weeks: 3,
    experience: "new",
    machineExperience: "new",
    ...options,
  };
  const scheme = makeEvent(
    { type: "confirmScheme", draft, expectedDraftRevision: null },
    "synthetic-scheme",
    now(date1),
  );
  const approved = replay([scheme]);
  const confirm = makeEvent(
    {
      type: "confirmPlan",
      draft: {
        ...approved.onboarding,
        sessionChoices: { [date1]: "chest-press", [rowDay]: id },
        sessionReadiness: {
          [date1]: { equipmentId: "chest-press", status: "ready" },
          [rowDay]: {
            equipmentId: activities[id].equipmentId,
            status: "ready",
          },
        },
      },
      rulesVersion: 4,
      expectedDraftRevision: approved.onboardingRevision,
    },
    "synthetic-plan",
    now(date1),
  );
  const backup = trainingArchive([scheme, confirm]);
  await p.getByLabel("读取备份").setInputFiles({
    name: "合成计划.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await p.getByRole("button", { name: /确认导入新增/ }).click();
  await p.getByText("训练档案已恢复。", { exact: true }).waitFor();
  await p.clock.setFixedTime(now(rowDay));
  await p.goto(root + "/#today");
  await p.reload({ waitUntil: "networkidle" });
  return { ctx, p, rowDay, errors };
}
async function begin(p) {
  const start = p
    .getByRole("button", { name: /开始今天的首课|开始今天的训练|开始本次训练/ })
    .first();
  await start.click();
  const box = p.getByRole("dialog");
  await box.getByRole("checkbox").check();
  await box.getByRole("button", { name: "开始训练", exact: true }).click();
  await box.getByRole("button", { name: "确认并查看动作" }).waitFor();
  return box;
}
async function bind(box, site = "测试馆 01", unit = "kg") {
  if (await box.locator("input[name=location]:visible").count())
    await box.locator("input[name=location]:visible").fill(site);
  if (await box.locator("input[name=setting]:visible").count())
    await box.locator("input[name=setting]:visible").fill("座椅 3 / 标记");
  if (await box.locator("select[name=unit]").count())
    await box.locator("select[name=unit]").selectOption(unit);
  await box.getByRole("checkbox", { name: /我已核对/ }).check();
  await box.getByRole("button", { name: "确认并查看动作" }).click();
  await box.locator("input[name=amount]").waitFor();
}
async function log(box, n, load, feel = "合适") {
  await box.locator("input[name=amount]").fill(String(n));
  if (await box.locator("input[name=load]").count())
    await box.locator("input[name=load]").fill(String(load));
  await box.getByRole("button", { name: feel, exact: true }).click();
  await box.getByRole("button", { name: "保存实绩" }).click();
}
async function untilCount(p, count) {
  await expectState(p, (state) => state.sessions.at(-1)?.sets.length === count);
}
async function verifyBlockQueue(browser) {
  const { ctx, p, rowDay, errors } = await prepare(browser, "strength", "seated-row", 320, {
    minutes: 45,
  });
  try {
    await p.getByRole("button", { name: "计划", exact: true }).click();
    const lesson = p.locator("article.plan-date").filter({ has: p.locator('time[datetime="' + rowDay + '"]') });
    await lesson.getByRole("button", { name: /编排多动作/ }).click();
    await lesson.getByRole("button", { name: "力量 + 有氧 2 项" }).click();
    await lesson.getByRole("button", { name: "保存动作编排" }).click();
    const chain = activities["chest-press"].name + " → " + activities["recumbent-bike"].name;
    await lesson.getByText(chain, { exact: true }).waitFor();
    await p.getByRole("button", { name: "今日", exact: true }).click();
    await p.getByText(chain, { exact: true }).waitFor();
    const box = await begin(p);
    const queue = box.getByRole("region", { name: "本课动作队列" });
    await queue.getByText("进行中", { exact: true }).waitFor();
    const pressName = "串行测试馆 · 推胸 A";
    await bind(box, pressName, "kg");
    await log(box, 5, 7.5);
    await untilCount(p, 1);
    await box.getByRole("region", { name: "NovisFit 下组微调建议" }).waitFor();
    await queue.getByRole("button", { name: "这台机器在排队 · 先练下一项" }).click();
    await box.getByRole("heading", { name: /确认.*单车/ }).waitFor();
    assert.equal(await box.locator("input[name=location]").inputValue(), "");
    assert.equal(await box.getByRole("region", { name: "NovisFit 下组微调建议" }).count(), 0);
    const active = (await getState(p)).sessions.at(-1);
    const [bike, press] = active.blocks;
    assert.deepEqual(active.blocks.map((block) => block.exerciseId), ["recumbent-bike", "chest-press"]);
    assert.equal(active.blocks[active.activeBlockIndex].id, bike.id);
    assert.equal(active.blockStations[press.id].label, pressName);
    assert.equal(active.sets[0].blockId, press.id);

    await bind(box, "串行测试馆 · 单车 B");
    await log(box, 6.5);
    await untilCount(p, 2);
    await box.getByRole("button", { name: "完成本项，进入下一项（" + press.title + "）" }).click();
    await box.getByRole("heading", { name: "记录第 1 组正式练习" }).waitFor();
    assert.equal(await box.locator("input[name=amount]").inputValue(), "");
    assert.equal(await box.locator("input[name=load]").inputValue(), "");
    assert.equal(await box.getByRole("region", { name: "NovisFit 下组微调建议" }).count(), 0);
    await queue.getByText("已完成", { exact: true }).waitFor();
    const resumed = (await getState(p)).sessions.at(-1);
    assert.equal(resumed.station.label, pressName);
    assert.equal(resumed.blockStatuses[bike.id], "completed");
    for (let index = 0; index < press.workGoal; index++) {
      await log(box, 8, 7.5);
      await untilCount(p, 3 + index);
    }
    await box.getByRole("button", { name: "完成最后一项，查看整课实绩" }).click();
    const summary = box.getByRole("region", { name: "整课实绩" });
    await summary.getByText(press.title, { exact: true }).waitFor();
    await summary.getByText(bike.title, { exact: true }).waitFor();
    assert.match(await summary.innerText(), /有氧 6.5 分钟/);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await box.getByRole("button", { name: "结束本次训练" }).click();
    await box.waitFor({ state: "hidden" });
    await p.reload({ waitUntil: "networkidle" });
    const finished = (await getState(p)).sessions.at(-1);
    assert.equal(finished.status, "finished");
    assert(finished.blocks.every((block) => finished.blockStatuses[block.id] === "completed"));
    assert(finished.sets.every((row) => row.station.exerciseId === finished.blocks.find((b) => b.id === row.blockId).exerciseId));
    assert.equal(finished.sets.filter((row) => row.station.exerciseId === "chest-press").length, 1 + press.workGoal);
    assert.equal(finished.sets.find((row) => row.blockId === bike.id).minutes, 6.5);
    assert.deepEqual(errors, []);
    console.log("通过 · 手机计划页编排推胸和单车，已核机和试做后排队换序，单车练完返回原机并收尾。");
  } catch (e) {
    console.error("FAIL 多动作队列", errors, (await p.locator("body").innerText()).slice(-1700));
    throw e;
  } finally {
    await ctx.close();
  }
}
async function verifyWeekUpgrade(browser) {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 850 }, timezoneId: "Asia/Singapore" });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  try {
    const fixture = weekUpgradeFixture();
    await p.clock.setFixedTime(now(reviewDay));
    await p.goto(root + "/#console");
    await p.getByLabel("读取备份").setInputFiles({
      name: "周复盘样本.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(trainingArchive(fixture.events))),
    });
    await p.getByRole("button", { name: /确认导入新增/ }).click();
    await p.getByText("训练档案已恢复。", { exact: true }).waitFor();
    const nav = p.getByRole("navigation", { name: "移动导航" });
    const open = p.getByRole("button", { name: "一键生成下周升级课表", exact: true });
    const dialog = p.getByRole("dialog", { name: "下周升级课表预览" });
    const list = dialog.getByRole("list", { name: "下周训练日" });
    const confirm = dialog.getByRole("button", { name: "确认应用到下周课表" });
    await nav.getByRole("button", { name: "计划", exact: true }).click();
    await open.click();
    await dialog.waitFor();
    await p.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await getState(p)).plan.lastUpgrade, undefined, "关闭预览不应写入课表");
    await nav.getByRole("button", { name: "画像", exact: true }).click();
    await open.click();
    const original = await list.innerText();
    const dates = await list.locator("time").evaluateAll((nodes) => nodes.map((node) => node.dateTime));
    assert.deepEqual(dates, ["2026-11-30", "2026-12-03"]);
    assert.match(original, /→/);
    await dialog.getByRole("radio", { name: "改用减载恢复周（Deload）" }).check();
    assert.notEqual(await list.innerText(), original);
    assert.doesNotMatch(await list.innerText(), /→/);
    await dialog.getByRole("radio", { name: "按推荐升级" }).check();
    assert.equal(await list.innerText(), original);
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await confirm.click();
    await dialog.waitFor({ state: "hidden" });
    await p.getByText(/已更新.+共 2 个训练日/).waitFor();
    await expectState(p, (s) => s.plan.lastUpgrade?.strategy === "weakness-fill");
    const saved = await getState(p);
    assert.deepEqual(saved.sessions, fixture.state.sessions);
    assert.equal(saved.planHistory.length, fixture.state.planHistory.length + 1);
    const days = saved.plan.days.filter((day) => dates.includes(day.date));
    assert.equal(days.length, 2);
    function firstLesson() {
      return p.locator("article.plan-date").filter({ has: p.locator('time[datetime="' + dates[0] + '"]') });
    }
    const chain = days[0].blocks.map((b) => b.title).join(" → ");
    await firstLesson().getByText(chain, { exact: true }).waitFor();
    await p.reload({ waitUntil: "networkidle" });
    await firstLesson().getByText(chain, { exact: true }).waitFor();
    assert.deepEqual((await getState(p)).plan, saved.plan);
    await nav.getByRole("button", { name: "今日", exact: true }).click();
    await p.getByRole("button", { name: /下周已排 2 天/ }).waitFor();
    await p.clock.setFixedTime(now(dates[0]));
    await p.goto(root + "/#today");
    await p.reload({ waitUntil: "networkidle" });
    await p.getByText(chain, { exact: true }).waitFor();
    const box = await begin(p);
    await box.getByRole("region", { name: "本课动作队列" }).waitFor();
    assert.deepEqual((await getState(p)).sessions.at(-1).blocks, days[0].blocks);
    assert.deepEqual(errors, []);
    console.log("通过 · 320px 双入口预览下周、切换减载和推荐、确认扩展课表、刷新持久化及到期从今日开练。");
  } finally {
    await ctx.close();
  }
}
async function clickDayFollow(p, feeling) {
  await p
    .getByRole("button", {
      name: /今天的恢复回访|记录恢复感受|更新恢复情况|填写回访/,
    })
    .first()
    .click();
  const box = p.getByRole("dialog");
  await box.getByRole("radio", { name: feeling }).check();
  await box.getByRole("button", { name: "保存回访" }).click();
}
const countdown = (seconds) =>
  "休息倒计时 " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");

async function everyday(b) {
  const filter = process.argv[2];
  for (const [i, [focus, id]] of cases.entries()) {
    if (filter && filter !== id && filter !== "all") continue;
    const { ctx, p, rowDay, errors } = await prepare(
      b,
      focus,
      id,
      i % 2 === 0 ? 320 : 736,
    );
    try {
      const d = await begin(p);
      if (id === "chest-press") {
        await d.getByRole("button", { name: "本馆 · 1 号机", exact: true }).click();
        await d.getByRole("button", { name: "座椅 2 档", exact: true }).click();
        assert.equal(await d.locator("input[name=location]").inputValue(), "本馆 · 1 号机");
        assert.equal(await d.locator("input[name=setting]").inputValue(), "座椅 2 档");
        assert(await d.getByRole("button", { name: "确认并查看动作" }).isDisabled());
      }
      const visibleImage = d.locator("img:visible").first();
      const natural = await visibleImage.evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth > 0;
      });
      assert(natural);
      assert.match(
        await visibleImage.getAttribute("src"),
        /\/diagrams\/.+\.svg$/,
      );
      await d
        .getByRole("button", { name: /^看.+实拍$/ })
        .first()
        .click();
      await visibleImage.evaluate((img) => img.decode());
      assert.match(await visibleImage.getAttribute("src"), /\.webp$/);
      await d
        .getByRole("button", { name: /^看.+示意图$/ })
        .first()
        .click();
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await bind(d);
      const timed = ["walk", "treadmill-walk", "recumbent-bike"].includes(id);
      if (id === "recumbent-bike") {
        await d.getByLabel("实际骑行分钟").waitFor();
        assert.equal(await d.getByLabel("实际步行分钟").count(), 0);
      }
      await log(d, timed ? 7.5 : 3, 2.5);
      await untilCount(p, 1);
      if (!timed) {
        await d.getByText(/休息倒计时|休息结束/).waitFor();
        await log(d, 6, 2.5);
        await untilCount(p, 2);
      }
      await d.getByRole("button", { name: "结束本次训练" }).click();
      await d.waitFor({ state: "hidden" });
      await p.reload({ waitUntil: "networkidle" });
      const before = await getState(p);
      const session = before.sessions.at(-1);
      assert.equal(session.status, "finished");
      assert.equal(session.station.exerciseId, id);
      assert.equal(session.sets.length, timed ? 1 : 2);
      assert(session.sets.every((s) => s.station.id === session.station.id));
      const follow = rowDay === date1 ? "2026-06-02" : "2026-06-09";
      await p.clock.setFixedTime(now(follow));
      await p.reload({ waitUntil: "networkidle" });
      await clickDayFollow(p, "和平时差不多");
      await expectState(
        p,
        (state) => state.sessions.at(-1)?.recovery?.feeling === "good",
      );
      assert.equal(errors.length, 0, errors.join(" / "));
      console.log(
        "OK",
        id,
        timed ? session.sets[0].minutes : session.sets.map((s) => s.reps),
        "recovery good",
      );
    } catch (e) {
      console.error(
        "FAIL",
        id,
        errors,
        (await p.locator("body").innerText()).slice(-1250),
      );
      throw e;
    } finally {
      await ctx.close();
    }
  }
}

async function verifyGuidedRest(browser) {
  const { ctx, p, errors } = await prepare(browser, "strength", "chest-press", 320, {
    machineExperience: "independent",
    intensityPreference: "moderate",
  });
  try {
    const box = await begin(p);
    await box.getByText("记录本机的相邻档差（选填）", { exact: true }).click();
    await box.getByLabel("相邻两档相差多少").fill("2.5");
    await bind(box);
    await box.getByRole("button", { name: "很稳", exact: true }).click();
    await log(box, 4, 5, "轻松");
    await untilCount(p, 1);
    const initial = (await getState(p)).sessions.at(-1);
    const [trial] = initial.sets;
    assert.equal(trial.stability, "steady");
    const work = initial.plannedDay.items.find((item) => item.kind === "work");
    assert.equal(initial.workGoal, 2);

    const rest = box.getByRole("region", { name: "组间休息" });
    const proposal = box.getByRole("region", { name: "NovisFit 下组微调建议" });
    const accept = proposal.getByRole("button", { name: "采用建议", exact: true });
    const style = rest.getByRole("combobox", { name: "休息陪伴风格" });
    const copy = rest.locator(".rest-companion-copy");
    const amount = box.locator("input[name=amount]");
    const load = box.locator("input[name=load]");
    assert.equal(await style.inputValue(), "encouraging");
    await copy.waitFor();
    const encouraging = await copy.innerText();
    assert.match(encouraging, /第 1 组/);
    assert.match(encouraging, /4 次/);
    assert.match(encouraging, /5 kg/);
    assert.equal(await rest.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && element.scrollWidth <= element.clientWidth;
    }), true, "320px 下休息卡应完全可见且无横向溢出");
    for (const control of [
      style, rest.getByRole("button", { name: "+30 秒" }),
      rest.getByRole("button", { name: "准备好了" }), accept,
      proposal.getByRole("button", { name: "保持原目标" }),
      box.getByRole("button", { name: "很稳", exact: true }),
    ]) {
      const bounds = await control.boundingBox();
      assert.ok(bounds && bounds.height >= 44 && bounds.width >= 44, "单手操作控件至少 44 × 44px");
    }
    await style.selectOption("concise");
    assert.notEqual(await copy.innerText(), encouraging);
    await style.selectOption("silent");
    await copy.waitFor({ state: "hidden" });
    const originalInputs = [await amount.inputValue(), await load.inputValue()];
    await proposal.getByRole("button", { name: "保持原目标" }).click();
    await proposal.getByRole("status").waitFor();
    assert.deepEqual([await amount.inputValue(), await load.inputValue()], originalInputs);

    // 浏览器使用固定日期，前进 15 秒模拟锁屏，再以已缓存的页面恢复。
    const baseline = initial.plannedDay.items.find((item) => item.kind === "trial").restSeconds;
    await rest.getByText(countdown(baseline), { exact: true }).waitFor();
    await rest.getByRole("button", { name: "+30 秒", exact: true }).click();
    await rest.getByText(countdown(baseline + 30), { exact: true }).waitFor();
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 });
    await ctx.setOffline(true);
    await p.clock.setFixedTime(new Date(Date.parse(trial.at) + 15000));
    await p.reload();
    await p.getByRole("button", { name: "继续训练", exact: true }).click();
    await rest.getByText(countdown(baseline + 15), { exact: true }).waitFor();
    assert.equal(await accept.count(), 0);
    assert.equal(await style.inputValue(), "silent");
    assert.equal(await copy.count(), 0);
    await style.selectOption("encouraging");
    await copy.waitFor();
    await rest.getByRole("button", { name: "准备好了", exact: true }).click();
    await box.locator("input[name=amount]:focus").waitFor();
    assert.deepEqual((await getState(p)).sessions.at(-1).sets, [trial]);

    const target = work.reps[1];
    await box.getByRole("button", { name: "很稳", exact: true }).click();
    await log(box, target, 5, "轻松");
    await untilCount(p, 2);
    const previous = (await getState(p)).sessions.at(-1).sets;
    await accept.click();
    await proposal.getByRole("status").waitFor();
    assert.equal(await load.inputValue(), "7.5");
    assert.equal(await amount.inputValue(), String(work.reps[0]));
    await p.reload();
    await p.getByRole("button", { name: "继续训练", exact: true }).click();
    assert.equal(await load.inputValue(), "7.5");
    assert.equal(await accept.count(), 0);
    assert.deepEqual((await getState(p)).sessions.at(-1).sets, previous);
    await log(box, target - 1, 5);
    await untilCount(p, 3);
    const finished = (await getState(p)).sessions.at(-1).sets;
    assert.deepEqual(finished.slice(0, 2), previous);
    assert.equal(finished[2].reps, target - 1);
    assert.equal(finished[2].load, 5);
    assert.deepEqual(errors, []);
    console.log("通过 · 逐组控制度与手动实绩、建议采纳与保留、休息风格与延时、断网恢复和跳过休息");
  } finally {
    await ctx.close();
  }
}

async function verifyHardSet(browser) {
  const { p, ctx, errors } = await prepare(browser, "strength", "chest-press", 320, {
    machineExperience: "independent",
    intensityPreference: "moderate",
  });
  try {
    const box = await begin(p);
    await bind(box);
    await log(box, 4, 5);
    await untilCount(p, 1);
    await log(box, 6, 5, "太难");
    await untilCount(p, 2);
    const before = (await getState(p)).sessions.at(-1);
    assert.equal(before.sets[1].stability, undefined);
    const restSeconds = before.plannedDay.items.find((item) => item.kind === "work").restSeconds;
    const rest = box.getByRole("region", { name: "组间休息" });
    const proposal = box.getByRole("region", { name: "NovisFit 下组微调建议" });
    const amount = box.locator("input[name=amount]");
    await proposal.getByRole("heading", { name: /休息 30 秒/ }).waitFor();
    assert.equal(await amount.count(), 0);
    assert.equal(await box.getByRole("button", { name: "结束本次训练" }).isEnabled(), true);
    await rest.getByText(countdown(restSeconds), { exact: true }).waitFor();
    await proposal.getByRole("button", { name: "采用建议" }).click();
    await rest.getByText(countdown(restSeconds + 30), { exact: true }).waitFor();
    await amount.waitFor();
    assert.deepEqual((await getState(p)).sessions.at(-1).sets, before.sets);
    await log(box, 5, 3);
    await untilCount(p, 3);
    const finalSets = (await getState(p)).sessions.at(-1).sets;
    assert.equal(finalSets[2].reps, 5);
    assert.equal(finalSets[2].load, 3);
    assert.deepEqual(errors, []);
    console.log("通过 · 正式组反馈太难时可直接收尾，主动采纳后延时 30 秒并记录下一组");
  } finally {
    await ctx.close();
  }
}

async function otherSituations(browser) {
  const { ctx, p, errors } = await prepare(
    browser,
    "strength",
    "chest-press",
    320,
    { machineExperience: "independent", intensityPreference: "moderate" },
  );
  try {
    const box = await begin(p);
    await bind(box, "A 号", "kg");
    await log(box, 4, 5);
    await untilCount(p, 1);
    await log(box, 7, 5);
    await untilCount(p, 2);
    await box.getByRole("button", { name: "改用另一台同类器械" }).click();
    await bind(box, "B 号", "lb");
    await box.getByRole("heading", { name: "记录教学试做" }).waitFor();
    await log(box, 3, 6);
    await untilCount(p, 3);
    await log(box, 6, 7);
    await untilCount(p, 4);
    await box.getByRole("button", { name: "结束本次训练" }).click();
    await box.waitFor({ state: "hidden" });
    await p.getByRole("button", { name: "查看本次记录" }).click();
    await box.locator("summary").filter({ hasText: "更正" }).first().click();
    await box.getByLabel("选择要更正的组").selectOption({ index: 1 });
    await box.locator("input[name=load]").fill("4.5");
    await box.getByRole("button", { name: "保存本组更正" }).click();
    await box.getByText(/已保存第 2 组/).waitFor();
    const done = (await getState(p)).sessions.at(-1);
    assert.deepEqual(
      done.sets.map((s) => s.station.unit),
      ["kg", "kg", "lb", "lb"],
    );
    assert.deepEqual(
      done.sets.map((s) => s.load),
      [5, 4.5, 6, 7],
    );
    assert.equal(errors.length, 0);
    console.log("通过 · 中途从公斤器械换到磅器械，新机重做试做并按原机更正");
  } finally {
    await ctx.close();
  }
  const stopped = await prepare(browser, "strength", "chest-press", 736);
  try {
    const p = stopped.p,
      box = await begin(p);
    await bind(box);
    await log(box, 3, 5);
    await untilCount(p, 1);
    await box.getByRole("region", { name: "组间休息" }).locator(".rest-companion-copy").waitFor();
    await box.getByRole("region", { name: "NovisFit 下组微调建议" }).waitFor();
    await box.getByRole("button", { name: "疼痛或不舒服" }).click();
    assert.equal(await box.getByRole("region", { name: "组间休息" }).count(), 0);
    assert.equal(await box.locator(".rest-companion-copy").count(), 0);
    assert.equal(await box.getByRole("button", { name: "采用建议" }).count(), 0);
    await box.getByRole("button", { name: "有局部疼痛，停止这次训练" }).click();
    await box.waitFor({ state: "hidden" });
    assert.equal((await getState(p)).sessions.at(-1).stoppedFor, "local");
    await p.clock.setFixedTime(now("2026-06-02"));
    await p.reload({ waitUntil: "networkidle" });
    await clickDayFollow(p, "新发刺痛或影响活动");
    await box.waitFor({ state: "hidden" });
    const conclusion = p.getByRole("region", { name: "最近回访结论" });
    await conclusion.getByText(/坐姿器械推胸已暂停/).waitFor();
    await p.goto(root + "/#history");
    await p.getByRole("button", { name: "更正回访", exact: true }).click();
    await box.getByRole("radio", { name: "和平时差不多" }).check();
    await box.getByRole("button", { name: "保存回访" }).click();
    await box.waitFor({ state: "hidden" });
    const s = (await getState(p)).sessions.at(-1);
    assert.equal(s.sets.length, 1);
    assert.equal(s.recovery.feeling, "good");
    assert.equal(s.stoppedFor, "local");
    await p.goto(root + "/#today");
    await conclusion.getByText(/和平时差不多/).waitFor();
    assert.doesNotMatch(await conclusion.innerText(), /坐姿器械推胸已暂停/);
    await p.getByRole("button", { name: "今天状态有变" }).click();
    await box.getByRole("button", { name: "临时有事/时间紧", exact: true }).click();
    assert.equal(await box.getByLabel("怎样调整").count(), 0);
    await box.getByRole("button", { name: "确认记录今日状态" }).click();
    await box.waitFor({ state: "hidden" });
    const change = (await getState(p)).changes.at(-1);
    assert.equal(change.reason, "time");
    assert.equal(change.toDay, undefined);
    console.log("通过 · 训练中疼痛停止，次日记录疼痛后更正恢复感受");
  } finally {
    await stopped.ctx.close();
  }
  const adjusted = await prepare(browser, "strength", "chest-press", 320);
  try {
    const p = adjusted.p,
      box = await begin(p);
    await bind(box);
    await log(box, 2, 3);
    await untilCount(p, 1);
    await box.getByRole("button", { name: "关闭" }).click();
    await p.getByRole("button", { name: "调整安排" }).click();
    for (const [preset, reason] of [
      ["熬夜没睡好", "昨晚没睡好"], ["感觉特别累", "今天很累"],
      ["生病/发热", "正在生病"], ["受伤/新发疼痛", "受伤或疼痛"],
      ["临时有事/时间紧", "临时有事"],
    ]) {
      await box.getByRole("button", { name: preset, exact: true }).click();
      assert.equal(await box.getByRole("button", { name: reason, exact: true }).getAttribute("aria-pressed"), "true");
    }
    await box.locator("button:focus").filter({ hasText: "确认暂停训练" }).waitFor();
    assert.equal(await box.getByRole("button", { name: "受伤或疼痛", exact: true }).getAttribute("aria-pressed"), "true");
    assert.equal(await box.getByRole("button", { name: "正在生病", exact: true }).getAttribute("aria-pressed"), "true");
    assert.equal((await getState(p)).changes.length, 0);
    await box.getByRole("button", { name: "受伤或疼痛", exact: true }).click();
    await box.getByRole("button", { name: "正在生病", exact: true }).click();
    await box.getByRole("button", { name: "今天很累" }).click();
    await box.getByRole("button", { name: "确认降低训练量" }).click();
    await box.waitFor({ state: "hidden" });
    let s = (await getState(p)).sessions.at(-1);
    assert.equal(s.mode, "light");
    assert.equal(s.budgetMinutes, 15);
    assert.equal(s.sets.length, 1);
    await p.getByRole("button", { name: "调整安排" }).click();
    await box.getByRole("button", { name: "正在生病" }).click();
    await box.getByRole("button", { name: "确认暂停训练" }).click();
    await box.waitFor({ state: "hidden" });
    s = (await getState(p)).sessions.at(-1);
    assert.equal(s.status, "stopped");
    assert.equal(s.stoppedFor, "illness");
    assert.equal(s.sets.length, 1);
    console.log("通过 · 已有组再缩短训练，叠加生病时暂停，保留实际组");
  } finally {
    await adjusted.ctx.close();
  }
  const replaced = await prepare(browser, "strength", "chest-press", 736);
  try {
    const p = replaced.p,
      box = await begin(p);
    await box
      .getByRole("button", { name: "这次不方便做，换本课其他器械或活动" })
      .click();
    await box.getByRole("radio", { name: /平地步行/ }).check();
    await box.getByRole("button", { name: "确认替换，去核对现场" }).click();
    await box.getByRole("heading", { name: "确认平坦走道" }).waitFor();
    await bind(box);
    await log(box, 4.5);
    await untilCount(p, 1);
    await box.getByRole("button", { name: "结束本次训练" }).click();
    await box.waitFor({ state: "hidden" });
    const state = await getState(p),
      s = state.sessions.at(-1);
    assert.equal(s.substitutedFrom, "chest-press");
    assert.equal(s.sets[0].minutes, 4.5);
    assert.equal(s.station.exerciseId, "walk");
    assert.ok(
      state.plan.days[0].items.some((i) => i.exerciseId === "chest-press"),
    );
    console.log("通过 · 原机不可用，只替换本课并重新核对走道");
  } finally {
    await replaced.ctx.close();
  }
  const occupied = await prepare(browser, "strength", "chest-press", 320);
  try {
    const p = occupied.p,
      box = await begin(p);
    await bind(box, "推胸 02", "kg");
    await box
      .getByRole("button", { name: "这次不方便做，换本课其他器械或活动" })
      .click();
    const fly = box.getByRole("radio", { name: /坐姿器械夹胸/ });
    assert.equal(
      await box
        .getByRole("button", { name: "确认替换，去核对现场" })
        .isDisabled(),
      true,
    );
    await fly.check();
    await box.getByRole("button", { name: "确认替换，去核对现场" }).click();
    await box.getByRole("heading", { name: "确认配重式坐姿夹胸机" }).waitFor();
    assert.equal(await box.locator("input[name=amount]").count(), 0);
    await bind(box, "夹胸 04", "lb");
    await box.getByRole("heading", { name: "记录教学试做" }).waitFor();
    await log(box, 3, 5);
    await untilCount(p, 1);
    assert.equal(
      await box
        .getByRole("button", { name: "这次不方便做，换本课其他器械或活动" })
        .count(),
      0,
    );
    await log(box, 5, 5);
    await untilCount(p, 2);
    await box.getByRole("button", { name: "结束本次训练" }).click();
    await box.waitFor({ state: "hidden" });
    const state = await getState(p),
      s = state.sessions.at(-1);
    assert.ok(
      s.sets.every(
        (row) =>
          row.station.exerciseId === "pec-fly" && row.station.unit === "lb",
      ),
    );
    assert.equal(s.substitutedFrom, "chest-press");
    assert.ok(
      state.plan.days[0].items.some((i) => i.exerciseId === "chest-press"),
    );
    console.log("通过 · 开课后推胸机被占，改选夹胸，重新核机、试做后按磅记录");
  } finally {
    await occupied.ctx.close();
  }
}
/** 先 npm run build，再 node scripts/test-training.mjs offline。 */
async function offlinePictures(browser) {
  const { ctx: context, p: page } = await prepare(
    browser,
    "endurance",
    "recumbent-bike",
    375,
  );
  try {
    await page.waitForFunction(
      () => !!navigator.serviceWorker.controller,
      null,
      { timeout: 60000 },
    );
    await context.setOffline(true);
    await page.reload();
    const filenames = [
      "walk",
      "treadmill",
      "recumbent-bike",
      "chest-press",
      "pec-fly",
      "seated-row",
      "lat-pulldown",
      "leg-press",
      "leg-extension",
      "dumbbells",
      "chair",
      "wall",
    ];
    const evidence = await page.evaluate(async (names) => {
      const dimensions = await Promise.all(
        names.map(async (name) => {
          return await Promise.all(
            [
              "/equipment/" + name + ".webp",
              "/equipment/diagrams/" + name + ".svg",
            ].map(async (src) => {
              const image = new Image();
              image.src = src;
              await image.decode();
              return [image.naturalWidth, image.naturalHeight];
            }),
          );
        }),
      );
      const notice = await (await fetch("/NOTICE.md")).text();
      return { dimensions: dimensions.flat(), notice };
    }, filenames);
    assert(evidence.dimensions.every(([w, h]) => w > 0 && h > 0));
    assert(
      evidence.notice.includes("Antonio Borrillo") &&
        evidence.notice.includes("CDC") &&
        evidence.notice.includes("Wikideas1") &&
        evidence.notice.includes("Baron Maddock") &&
        evidence.notice.includes("Aliva Sahoo") &&
        evidence.notice.includes("GeorgeStepanek"),
    );
    console.log(
      "通过 · 断网刷新后从服务工作线程取得 12 幅辨认线图、12 幅现场照片和本地署名",
    );
    const dialog = await begin(page);
    await bind(dialog, "离线场馆 01");
    await log(dialog, 5.5);
    await untilCount(page, 1);
    await dialog.getByRole("button", { name: "结束本次训练" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.clock.setFixedTime(now("2026-06-02"));
    await page.reload();
    await clickDayFollow(page, "和平时差不多");
    await dialog.waitFor({ state: "hidden" });
    const s = (await getState(page)).sessions.at(-1);
    assert.equal(s.station.exerciseId, "recumbent-bike");
    assert.equal(s.sets[0].minutes, 5.5);
    assert.equal(s.recovery.feeling, "good");
    console.log(
      "通过 · 全程断网完成单车、收尾、次日刷新与回访，5.5 分钟骑行实绩仍在。",
    );
  } finally {
    await context.close();
  }
}
const server = await preview({
  preview: { host: "127.0.0.1", port: 0, strictPort: true },
  logLevel: "error",
});
let browser;
try {
  root = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await launchTestBrowser();
  if (process.argv[2] === "offline") await offlinePictures(browser);
  else if (process.argv[2] !== "changes") await everyday(browser);
  if (!process.argv[2] || ["all", "changes"].includes(process.argv[2]))
    await otherSituations(browser);
  if (!process.argv[2] || ["all", "tuning"].includes(process.argv[2])) {
    await verifyGuidedRest(browser);
    await verifyHardSet(browser);
  }
  if (!process.argv[2] || ["all", "queue"].includes(process.argv[2])) await verifyBlockQueue(browser);
  if (!process.argv[2] || ["all", "upgrade"].includes(process.argv[2])) await verifyWeekUpgrade(browser);
} finally {
  await browser?.close();
  await server.close();
}
