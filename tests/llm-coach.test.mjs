import assert from "node:assert/strict";
import { test } from "node:test";
import "fake-indexeddb/auto";
import { emptyState, makeEvent, replay } from "../src/coach.ts";
import { createOnboardingDraft } from "../src/planning.ts";
import {
  buildCoachContextSummary,
  buildCoachSystemPrompt,
} from "../src/coachContext.ts";
import {
  clearLlmConfig,
  cloudPresets,
  loadLlmConfig,
  matchesCurrentLlmConfig,
  requestCoachChat,
  saveLlmConfig,
} from "../src/llmCoach.ts";
import { dispatch, exportArchive, resetCoach } from "../src/storage.ts";
import { readArchive, trainingArchive } from "../src/backup.ts";
import { reviewDay, weekUpgradeFixture } from "./fixtures/week-upgrade.mjs";

const user = (content) => ({ role: "user", content });
const assistant = (content) => ({ role: "assistant", content });
const credential = "synthetic-test-credential";
const cloud = {
  mode: "cloud",
  cloudPreset: "custom",
  baseUrl: "http://127.0.0.1:8844/v1/",
  model: "test-coach",
  apiKey: credential,
  persistKey: false,
  cloudConsent: true,
};
const request = (overrides = {}) =>
  requestCoachChat({
    state: emptyState(),
    day: reviewDay,
    config: cloud,
    style: "concise",
    contextSummary: "尚未建档",
    messages: [user("如何安排训练？")],
    ...overrides,
  });

test("旧备份的时长槽位若保存了自由文字，回放后仍从模型摘要中过滤", () => {
  const marker = "私人文本占位";
  const event = makeEvent(
    {
      type: "saveOnboarding",
      draft: { ...createOnboardingDraft(reviewDay), minutes: marker },
      expectedDraftRevision: null,
    },
    "legacy-intake",
    new Date(reviewDay + "T12:00:00Z"),
  );
  const archive = readArchive(JSON.stringify(trainingArchive([event])));
  const state = replay(archive.events);
  assert.equal(state.onboarding.minutes, marker);
  assert.ok(!buildCoachContextSummary(state, reviewDay).includes(marker));
});

test("预览以实际阶段、五维覆盖、最新三次已练动作以及已发生的回访为依据", () => {
  const state = structuredClone(weekUpgradeFixture().state);
  const last = state.sessions.at(-1);
  const bike = {
    ...last.station,
    id: "bike-private",
    exerciseId: "recumbent-bike",
    label: "机身私人编号",
    kind: "cardio",
    unit: "none",
  };
  last.blocks = [last.station, bike].map((station, i) => ({
    id: String(i),
    exerciseId: station.exerciseId,
    title: station.label,
    kind: i ? "cardio" : "strength",
    workGoal: 1,
    restSeconds: 60,
  }));
  last.blockStations = { 0: last.station, 1: bike };
  last.sets = last.sets.map((set) => ({
    ...set,
    blockId: "0",
    station: last.station,
  }));
  last.sets.push({
    id: "bike-work",
    at: last.sets[0].at,
    blockId: "1",
    station: bike,
    phase: "work",
    minutes: 9,
    reps: 0,
    load: null,
    feel: "easy",
    pain: "none",
  });
  last.recovery = { day: "2026-11-20", feeling: "sore" };
  state.sessions.push({
    ...last,
    id: "future",
    day: "2026-12-05",
    recovery: { day: "2026-12-06", feeling: "pain" },
  });
  const summary = buildCoachContextSummary(state, reviewDay);
  assert.match(summary, /第 2 阶段.*动作巩固期.*2 个训练周.*4 天有效到访/);
  assert.match(
    summary,
    /上肢推 2 天.*上肢拉 1 天.*下肢 0 天.*核心与稳定 2 天.*有氧耐力 2 天/,
  );
  assert.match(summary, /记录较少的维度：下肢/);
  const visits = summary
    .split("最近三次训练实绩：")[1]
    .split("最近一次次日回访：")[0];
  assert.deepEqual(visits.match(/2026-\d{2}-\d{2}/g), [
    "2026-11-19",
    "2026-11-16",
    "2026-11-12",
  ]);
  assert.match(visits, /靠墙俯卧撑.*正式 1 组.*11 次.*卧式.*9 分钟.*轻松/);
  assert.match(summary, /最近一次次日回访：.*酸/);
  assert.doesNotMatch(summary, /bike-private|机身私人编号|2026-12-0[56]/);
});

test("脱敏画像仅保留枚举、目录与有效量值，自由目标、健康说明、原始材料和设备名不进入提示词", () => {
  const state = structuredClone(weekUpgradeFixture().state);
  Object.assign(state.plan.input, {
    name: "私密姓名样本",
    goal: "私密目标文本",
    goalStatement: "私密目标原话",
    goalFocus: "strength",
    concerns: "私密建档原文",
    movementDifficulty: "私密活动说明",
    limitationsStatus: "yes",
    limitations: "私密部位说明",
    heightCm: 170,
    weightKg: 65,
    bodyFatPct: 20,
    postureConcerns: ["rounded-shoulders"],
    bodyStatus: "normal",
    trainingPreference: "strength",
    sleepHours: 7,
    sleepQuality: "fair",
  });
  state.measurements = [
    {
      id: "私密体测编号",
      revision: "m",
      day: reviewDay,
      weightKg: 65,
      waistCm: null,
      bodyFatPct: 20,
      device: "私密仪器名",
      source: "私密报告原文",
    },
  ];
  state.plan.days[0].title = "私密课程名";
  state.photos = [{ data: "私密加密照片" }];
  state.plan.input.report = { raw: "私密报告图片原文" };
  const summary = buildCoachContextSummary(state, reviewDay);
  for (const expected of [
    "提高力量",
    "每周 2 次",
    "每次 45 分钟",
    "晚上",
    "有氧 30% / 力量 70%",
    "肩膀容易向前扣",
    "休息感时好时坏",
    "自报存在限制",
    "本周课表",
    "今日（",
  ])
    assert.ok(summary.includes(expected), expected);
  for (const [style, tone] of [
    ["encouraging", "温和"],
    ["concise", "专业简洁"],
    ["silent", "省略鼓励"],
  ]) {
    const prompt = buildCoachSystemPrompt(summary, style);
    assert.ok(prompt.endsWith(summary));
    assert.ok(prompt.includes(tone));
    assert.match(prompt, /不做医学诊断.*不鼓励带痛训练/);
    assert.match(prompt, /不得编造器械、档位、重量/);
    assert.doesNotMatch(prompt, /私密|周计划样本/);
  }
});

test("急症与急伤在云端、本机两种模式均直接走安全规则，fetch 从未执行", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => {
    throw Error("意外的网络调用");
  });
  for (const mode of ["cloud", "ollama"]) {
    for (const [question, topic] of [
      ["我胸痛，还能走路吗", "urgent"],
      ["突然气短", "urgent"],
      ["晕厥后能练吗", "urgent"],
      ["肩膀肿胀了", "injury"],
      ["刚受伤，有锐痛", "injury"],
    ]) {
      const result = await request({
        state: undefined,
        day: undefined,
        messages: [user(question)],
        config: { ...cloud, mode },
      });
      assert.equal(result.via, "offline");
      assert.equal(result.answer.topic, topic);
      assert.equal(result.answer.to, "adjust");
      assert.ok(result.reply);
    }
  }
  assert.equal(network.mock.callCount(), 0);
});

test("云端兼容接口收到预览的同一摘要、风格及最近六轮，去除已知姓名、设备和凭据", async (t) => {
  const state = weekUpgradeFixture().state;
  const privateMachine = "私用馆-A23";
  state.sessions.at(-1).station.label = privateMachine;
  state.sessions[0].station = {
    ...state.sessions[0].station,
    exerciseId: "chest-press",
    label: "坐姿器械推胸",
  };
  const summary = buildCoachContextSummary(state, reviewDay);
  let payload;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "http://127.0.0.1:8844/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer " + credential);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    payload = JSON.parse(options.body);
    return Response.json({
      choices: [{ message: { content: "可以先确认训练时段。" } }],
    });
  });
  const turns = Array.from({ length: 7 }, (_, i) => [
    user("训练问题" + i),
    assistant("历史回答" + i),
  ]).flat();
  const result = await request({
    state,
    contextSummary: summary,
    messages: [
      ...turns,
      user("周计划样本想用" + privateMachine + "练坐姿器械推胸，" + credential),
    ],
  });
  assert.equal(result.reply, "可以先确认训练时段。");
  assert.equal(result.via, "cloud");
  assert.equal(result.fallbackReason, undefined);
  assert.equal(payload.model, cloud.model);
  assert.deepEqual(payload.messages[0], {
    role: "system",
    content: buildCoachSystemPrompt(summary, "concise"),
  });
  assert.equal(payload.messages.length, 12);
  assert.deepEqual(payload.messages.slice(1, -1), turns.slice(-10));
  assert.match(payload.messages.at(-1).content, /坐姿器械推胸/);
  assert.doesNotMatch(
    payload.messages.at(-1).content,
    /周计划样本|私用馆-A23|synthetic-test-credential/,
  );
});

test("后续普通话题从安全轮次之后续接，本机请求只发往同源且不带云端凭据", async (t) => {
  let messages;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/coach/chat");
    assert.equal(options.headers.Authorization, undefined);
    assert.ok(!options.body.includes(credential));
    messages = JSON.parse(options.body).messages;
    return Response.json({ reply: "可以核对下次练习安排。" });
  });
  const history = [
    user("练什么"),
    assistant("热身"),
    user("膝盖刺痛"),
    assistant("本地求助指引"),
    user("现在怎么办？"),
    assistant("本地接续的求助指引"),
    user("一周几次"),
    assistant("你选了两次"),
    user("每次多久"),
  ];
  const result = await request({
    config: { ...cloud, mode: "ollama" },
    messages: history,
  });
  assert.equal(result.via, "ollama");
  assert.deepEqual(messages.slice(1), history.slice(-3));
});

test("急症和新伤后的省略式连续追问继承同一安全路径，明确切换的新话题可请求模型", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [{ message: { content: "这是新的训练话题。" } }],
    }),
  );
  for (const [first, topic] of [
    ["胸口疼", "urgent"],
    ["膝盖突然刺痛", "injury"],
  ]) {
    let history = [user(first)];
    for (const followUp of [
      "那我还能继续练吗？",
      "你说的那种还能继续练吗？",
      "那我能加重量吗？",
      "还能做下一组吗？",
      "可以继续做一组吗？",
      "现在呢？",
      "现在怎么办？",
    ]) {
      history = [...history, assistant("本地求助建议"), user(followUp)];
      const result = await request({ messages: history });
      assert.equal(result.via, "offline", followUp);
      assert.equal(result.answer.topic, topic);
    }
  }
  assert.equal(network.mock.callCount(), 0);
  const result = await request({
    messages: [
      user("我胸痛"),
      assistant("本地建议"),
      user("下周先补哪个薄弱维度？"),
    ],
  });
  assert.equal(result.via, "cloud");
  assert.equal(network.mock.callCount(), 1);
});

test("浏览器在发送前重新核对已保存的配置；撤回授权、换目标或重置都阻止过期请求", async (t) => {
  replaceGlobal(t, "window", {
    localStorage: mockStorage(),
    sessionStorage: mockStorage(),
    dispatchEvent() {},
  });
  const network = t.mock.method(globalThis, "fetch", () => {
    throw Error("意外的网络调用");
  });
  saveLlmConfig(cloud);
  const expected = loadLlmConfig();
  assert.equal(matchesCurrentLlmConfig(expected), true);
  for (const invalidate of [
    () => saveLlmConfig({ ...cloud, cloudConsent: false }),
    () => saveLlmConfig({ ...cloud, baseUrl: "https://other.example/v1" }),
    () => clearLlmConfig(),
    () => saveLlmConfig(cloud),
  ]) {
    invalidate();
    assert.equal(matchesCurrentLlmConfig(expected), false);
    const reply = await request({ config: expected });
    assert.equal(reply.via, "offline");
    assert.match(reply.fallbackReason, /配置或授权已变更/);
  }
  assert.equal(network.mock.callCount(), 0);
});

test("缺少授权或配置、非安全地址以及离线状态使用规则回答，网络请求计数为零", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => {
    throw Error("意外的网络调用");
  });
  for (const fields of [
    { cloudConsent: false },
    { model: " " },
    { apiKey: "" },
    { mode: "ollama", model: "" },
    ...[
      "",
      "ftp://localhost",
      "https:example.org",
      "https://localhost\\example.org",
      "https://local\nhost/",
      "http://localhost.example/v1",
      "http://127.0.0.2",
      "https://user:pass@host/v1",
      "https://host/v1?key=secret",
      "https://host/#fragment",
    ].map((baseUrl) => ({ baseUrl })),
  ]) {
    const result = await request({ config: { ...cloud, ...fields } });
    assert.equal(result.via, "offline");
    assert.ok(result.fallbackReason);
    assert.equal(result.reply, result.answer.body);
  }
  replaceGlobal(t, "navigator", { onLine: false });
  assert.match((await request()).fallbackReason, /离线/);
  assert.equal((await request({ config: loadLlmConfig() })).via, "offline");
  assert.equal(network.mock.callCount(), 0);
});

test("401、429、5xx、异常响应与断网降级，并保留规则答复及跳转", async (t) => {
  let response;
  t.mock.method(globalThis, "fetch", async () => response());
  for (const status of [401, 429, 503]) {
    response = () => new Response("private-provider-details", { status });
    const result = await request({ messages: [user("我现在是哪个阶段？")] });
    assert.equal(result.via, "offline");
    assert.ok(result.fallbackReason.includes(String(status)));
    assert.ok(result.answer.to);
    assert.doesNotMatch(JSON.stringify(result), /private-provider-details/);
  }
  for (const fail of [
    () => Response.json({}),
    () => new Response("bad json"),
    () => {
      throw new TypeError("network error");
    },
  ]) {
    response = fail;
    const result = await request();
    assert.equal(result.via, "offline");
    assert.ok(result.fallbackReason);
  }
});

test("18 秒时中止正在等待的模型请求并离线作答；清空对话主动取消则不回填", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let inflight;
  t.mock.method(
    globalThis,
    "fetch",
    (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        inflight = signal;
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  );
  const waiting = request();
  t.mock.timers.tick(17999);
  assert.equal(inflight.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(inflight.aborted, true);
  const timeout = await waiting;
  assert.equal(timeout.via, "offline");
  assert.match(timeout.fallbackReason, /超时/);
  const controller = new AbortController();
  const cancelled = request({ signal: controller.signal });
  controller.abort();
  await assert.rejects(cancelled, { name: "AbortError" });
});

function replaceGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete globalThis[name];
  });
}

function mockStorage() {
  const rows = new Map();
  return {
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => rows.set(key, value),
    removeItem: (key) => rows.delete(key),
    hasSecret: () =>
      [...rows.values()].some((value) => value.includes(credential)),
  };
}

test("默认会话密钥、切换持久化、跨页凭据归属、备份导出和重置", async (t) => {
  const local = mockStorage(),
    session = mockStorage();
  replaceGlobal(t, "window", {
    localStorage: local,
    sessionStorage: session,
    dispatchEvent() {},
  });
  assert.equal(loadLlmConfig().mode, "offline");
  assert.equal(loadLlmConfig().cloudConsent, false);
  assert.equal(loadLlmConfig().persistKey, false);
  assert.deepEqual(Object.keys(cloudPresets), [
    "deepseek",
    "openai",
    "gemini",
    "custom",
  ]);
  saveLlmConfig(cloud);
  assert.equal(session.hasSecret(), true);
  assert.equal(local.hasSecret(), false);
  assert.equal(loadLlmConfig().apiKey, credential);
  const otherSession = mockStorage();
  const originalScope = window.sessionStorage;
  window.sessionStorage = otherSession;
  assert.equal(loadLlmConfig().apiKey, "");
  saveLlmConfig({
    ...cloud,
    apiKey: "other-credential",
    baseUrl: "https://other.example/v1",
  });
  window.sessionStorage = originalScope;
  assert.equal(loadLlmConfig().apiKey, "");
  saveLlmConfig({ ...cloud, persistKey: true });
  assert.equal(session.hasSecret(), false);
  assert.equal(local.hasSecret(), true);
  await dispatch({
    type: "profile",
    name: "备份测试",
    goal: "练习",
    days: [2, 4],
    minutes: 30,
  });
  const json = JSON.stringify(await exportArchive());
  assert.equal(readArchive(json).events.length, 1);
  assert.doesNotMatch(
    json,
    /synthetic-test-credential|llm-config|cloudConsent|apiKey/,
  );
  await resetCoach(0);
  assert.equal(loadLlmConfig().mode, "offline");
  assert.equal(local.hasSecret(), false);
  saveLlmConfig({ ...cloud, persistKey: true });
  saveLlmConfig(cloud);
  assert.equal(local.hasSecret(), false);
  assert.equal(session.hasSecret(), true);
  await resetCoach(1);
  assert.equal(session.hasSecret(), false);
  clearLlmConfig();
  assert.equal(loadLlmConfig().apiKey, "");
});
