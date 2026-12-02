import assert from "node:assert/strict";
import { test } from "node:test";
import "fake-indexeddb/auto";
import {
  emptyState,
  applyEvent,
  replay,
  makeEvent,
  localDate,
  followingDay,
  dayPlan,
  stationReadiness,
  preferencesFor,
  proposals,
  getNextStep,
  WALK_WARMUP_MINUTES,
  walkWarmupTarget,
  hasSessionActivity,
} from "../src/coach.ts";
import { buildTrainingReplay } from "../scripts/replay.mjs";
import { dispatch, loadCoach } from "../src/storage.ts";

const gym = {
  id: "hall-02",
  label: "实测 02",
  exerciseId: "chest-press",
  kind: "machine",
  setting: "座 3",
  unit: "kg",
  increment: 2.5,
  direction: "resistance",
};
const walk = {
  id: "walk",
  label: "步行",
  exerciseId: "walk",
  kind: "cardio",
  setting: "",
  unit: "none",
};
const profile = {
  type: "profile",
  name: "测试者",
  goal: "熟悉器械",
  minutes: 35,
  days: [1, 4],
};
function coach() {
  let state = emptyState();
  let sequence = 0;
  const events = [];
  function send(command, day = "2026-07-01") {
    const event = makeEvent(
      command,
      "e" + ++sequence,
      new Date(day + "T12:00:00"),
    );
    state = applyEvent(state, event);
    events.push(event);
    return state;
  }
  send(profile);
  return {
    send,
    events,
    get state() {
      return state;
    },
  };
}
function log(c, id, phase, extra = {}, day = "2026-07-01") {
  return c.send(
    {
      type: "set",
      sessionId: id,
      setId: phase + "-" + c.events.length,
      phase,
      reps: phase === "work" ? 10 : 4,
      load: 10,
      feel: "steady",
      pain: "none",
      ...extra,
    },
    day,
  );
}
function begin(c, id, day, station = gym) {
  c.send({ type: "start", sessionId: id, day }, day);
  c.send({ type: "station", sessionId: id, station }, day);
}
function train(c, id, day, station = gym, overrides = {}) {
  begin(c, id, day, station);
  log(c, id, "trial", {}, day);
  log(c, id, "work", overrides, day);
  log(c, id, "work", overrides, day);
  c.send({ type: "finish", sessionId: id }, day);
}
function review(c, id, day, feeling = "good") {
  c.send({ type: "recovery", sessionId: id, day, feeling }, day);
}
function baseline(station = gym, overrides = {}) {
  const c = coach();
  train(c, "a", "2026-07-01");
  review(c, "a", "2026-07-02");
  train(c, "b", "2026-07-04", station, overrides);
  return c;
}
test("本人简记练过可进入回访，缺失的器械和重量保持未知", () => {
  const c = coach();
  c.send({ type: "start", sessionId: "brief", day: "2026-07-01" });
  c.send({ type: "finish", sessionId: "brief", activityOnly: true });
  assert.equal(hasSessionActivity(c.state.sessions[0]), true);
  assert.equal(c.state.sessions[0].station, null);
  assert.deepEqual(c.state.sessions[0].sets, []);
  review(c, "brief", "2026-07-02");
  assert.deepEqual(proposals(c.state), []);
  assert.deepEqual(replay(c.events), c.state);
});
test("有未记全的组时，即使其余实绩达标也不产生加重建议", () => {
  const c = coach();
  train(c, "first", "2026-07-01");
  review(c, "first", "2026-07-02");
  const day = "2026-07-04";
  begin(c, "partial", day);
  for (const phase of ["trial", "work", "work"])
    log(c, "partial", phase, {}, day);
  c.send({ type: "finish", sessionId: "partial", activityOnly: true }, day);
  review(c, "partial", "2026-07-05");
  assert.equal(c.state.sessions[1].sets.length, 3);
  assert.deepEqual(proposals(c.state), []);
});
test("步行热身单独保存，一次重试不会叠加，之后可练器械且试做仍需确认", () => {
  const c = coach();
  c.send({ type: "start", sessionId: "visit", day: "2026-07-01" });
  assert.equal(WALK_WARMUP_MINUTES, 15);
  assert.equal(walkWarmupTarget(c.state.sessions[0], c.state), 15);
  const warm = { type: "completeWalkWarmup", sessionId: "visit", minutes: 15 };
  for (const minutes of [0, -1, 16, Infinity, NaN])
    assert.throws(() => c.send({ ...warm, minutes }), /实际步行/);
  c.send(warm);
  const event = c.events.at(-1);
  assert.equal(applyEvent(c.state, event), c.state);
  c.send(warm);
  assert.throws(() => c.send({ ...warm, minutes: 3 }), /已记录/);
  assert.equal(c.state.sessions[0].walkWarmupMinutes, 15);
  assert.equal(hasSessionActivity(c.state.sessions[0]), true);
  assert.equal(c.state.sessions[0].station, null);
  assert.equal(c.state.sessions[0].recovery, null);
  assert.deepEqual(c.state.sessions[0].sets, []);
  c.send({ type: "station", sessionId: "visit", station: gym });
  assert.equal(getNextStep(c.state.sessions[0]).phase, "trial");
  log(c, "visit", "trial");
  log(c, "visit", "work");
  assert.equal(c.state.sessions[0].sets.length, 2);
  assert.equal(c.state.sessions[0].walkWarmupMinutes, 15);
  assert.deepEqual(proposals(c.state), []);
  assert.deepEqual(replay(c.events), c.state);
});
test("步行的短课目标、旧走道迁移和禁止重复记入既有实绩", () => {
  const c = coach();
  c.send({ ...profile, minutes: 8 });
  begin(c, "short", "2026-07-01", walk);
  assert.equal(getNextStep(c.state.sessions[0]).targetMinutes, 8);
  assert.equal(walkWarmupTarget(c.state.sessions[0], c.state), 8);
  const warm = { type: "completeWalkWarmup", sessionId: "short", minutes: 8 };
  assert.throws(() => c.send({ ...warm, minutes: 9 }), /8 分钟/);
  c.send({ ...warm, minutes: 3.5 });
  assert.equal(c.state.sessions[0].walkWarmupMinutes, 3.5);
  assert.equal(c.state.sessions[0].station, null);
  c.send({ type: "finish", sessionId: "short" });
  const d = coach();
  begin(d, "already", "2026-07-01", walk);
  log(d, "already", "work", { reps: 0, load: null, minutes: 5 });
  assert.throws(
    () => d.send({ ...warm, sessionId: "already" }),
    /已有器械或训练实绩/,
  );
  assert.equal(d.state.sessions[0].sets[0].minutes, 5);
  const e = coach();
  begin(e, "machine", "2026-07-01");
  assert.throws(
    () => e.send({ ...warm, sessionId: "machine" }),
    /已有器械或训练实绩/,
  );
});
test("只热身的一课可回访，病痛、未答或停止者不可开始第二次热身", () => {
  const c = coach();
  const day = "2026-07-01";
  const later = "2026-07-02";
  c.send({ type: "start", sessionId: "a", day });
  c.send({ type: "completeWalkWarmup", sessionId: "a", minutes: 5 });
  c.send({ type: "finish", sessionId: "a" });
  assert.equal(hasSessionActivity(c.state.sessions[0]), true);
  assert.equal(stationReadiness(c.state, "walk", later).canUse, false);
  c.send({ type: "start", sessionId: "b", day: later }, later);
  const warm = { type: "completeWalkWarmup", sessionId: "b", minutes: 3 };
  assert.throws(() => c.send(warm, later), /回访/);
  review(c, "a", later, "pain");
  assert.equal(c.state.sessions[1].status, "stopped");
  assert.throws(() => c.send(warm, later), /已结束/);
  const d = coach();
  d.send({ type: "start", sessionId: "a", day });
  d.send({ type: "reschedule", day, reason: "illness" });
  assert.equal(walkWarmupTarget(d.state.sessions[0], d.state), 0);
  assert.throws(() => d.send({ ...warm, sessionId: "a" }), /已结束/);
});
test("离线回放可重建同一份训练事实，重放同一事件不会新增记录", () => {
  const { events, state } = buildTrainingReplay();
  assert.deepEqual(replay(events), state);
  assert.equal(applyEvent(state, events[0]), state);
  assert.equal(
    state.sessions[0].sets.filter((s) => s.phase === "work").length,
    2,
  );
  assert.equal(state.sessions[2].sets[0].minutes, 5);
  assert.equal(state.sessions[3].status, "stopped");
});
test("首次必须人工确认机器后试做，热身不算试做和正式组", () => {
  const c = coach();
  c.send({ type: "start", sessionId: "a", day: "2026-07-01" });
  assert.equal(getNextStep(c.state.sessions[0]).phase, "station");
  assert.throws(() => log(c, "a", "trial"), /确认/);
  c.send({ type: "station", sessionId: "a", station: gym });
  log(c, "a", "warmup");
  assert.throws(() => log(c, "a", "work"), /试做/);
  log(c, "a", "trial");
  assert.equal(getNextStep(c.state.sessions[0]).phase, "work");
  assert.equal(c.state.sessions[0].sets.length, 2);
  assert.throws(() => log(c, "a", "work", { load: null }), /负荷/);
  log(c, "a", "work", { reps: 6, feel: "hard" });
  assert.equal(c.state.sessions[0].sets.at(-1).reps, 6);
  assert.equal(getNextStep(c.state.sessions[0]).phase, "trial");
  assert.throws(() => log(c, "a", "work"), /试做/);
});
test("徒手无公斤数，步行只保存分钟，选错机器不能把已做的组悄悄移走", () => {
  const c = coach();
  begin(c, "a", "2026-07-01", {
    ...gym,
    kind: "bodyweight",
    id: "air",
    exerciseId: "squat",
    unit: "none",
    setting: "",
  });
  log(c, "a", "trial", { load: null });
  assert.throws(() => log(c, "a", "work", { load: 10 }), /徒手/);
  log(c, "a", "work", { load: null });
  assert.throws(
    () => c.send({ type: "station", sessionId: "a", station: gym }),
    /另一台/,
  );
  c.send({ type: "finish", sessionId: "a" });
  begin(c, "walk", "2026-07-01", walk);
  assert.throws(
    () => log(c, "walk", "work", { reps: 1, load: null, minutes: 2 }),
    /步行/,
  );
  log(c, "walk", "work", { reps: 0, load: null, minutes: 2.5 });
  assert.equal(getNextStep(c.state.sessions[1]).phase, "finish");
  assert.deepEqual(proposals(c.state), []);
});
test("局部疼痛优先于轻松反馈，急症可无任何实绩直接停止", () => {
  const c = coach();
  begin(c, "a", "2026-07-01");
  log(c, "a", "trial", { feel: "easy", pain: "local", reps: 0, load: null });
  assert.equal(c.state.sessions[0].status, "stopped");
  assert.throws(() => log(c, "a", "work"), /不能写入/);
  assert.equal(dayPlan(c.state, "2026-07-01").canStart, false);
  const d = coach();
  d.send({ type: "start", sessionId: "b", day: "2026-07-01" });
  d.send({ type: "stop", sessionId: "b", pain: "urgent" });
  assert.equal(d.state.sessions[0].sets.length, 0);
  assert.match(getNextStep(d.state.sessions[0]).message, /急救/);
  assert.equal(dayPlan(d.state, "2026-07-02").canStart, false);
  review(d, "b", "2026-07-02");
  assert.equal(dayPlan(d.state, "2026-07-02").canStart, false);
  d.send(
    {
      type: "recovery",
      sessionId: "b",
      day: "2026-07-02",
      feeling: "good",
      medicallyCleared: true,
    },
    "2026-07-02",
  );
  assert.equal(dayPlan(d.state, "2026-07-02").canStart, true);
});
test("每次紧急停止都需逐一确认专业意见，撤回确认立即停止进行中的训练且保留已有事实", () => {
  const c = baseline();
  review(c, "b", "2026-07-05");
  for (const id of ["a", "b"]) {
    const row = c.state.sessions.find((s) => s.id === id).sets.at(-1);
    c.send(
      {
        type: "correctSet",
        sessionId: id,
        setId: row.id,
        phase: row.phase,
        reps: row.reps,
        load: row.load,
        feel: row.feel,
        pain: "urgent",
      },
      "2026-07-05",
    );
  }
  const clearance = (id, feeling = "good", medicallyCleared = true) =>
    c.send(
      {
        type: "recovery",
        sessionId: id,
        day: "2026-07-05",
        feeling,
        medicallyCleared,
      },
      "2026-07-05",
    );
  assert.equal(dayPlan(c.state, "2026-07-05").canStart, false);
  assert.throws(() => clearance("a", "sore"), /恢复良好/);
  clearance("a");
  assert.equal(dayPlan(c.state, "2026-07-05").canStart, false);
  assert.equal(stationReadiness(c.state, "walk", "2026-07-05").sessionId, "b");
  clearance("b");
  assert.equal(dayPlan(c.state, "2026-07-05").canStart, true);
  begin(c, "after", "2026-07-05", walk);
  log(c, "after", "work", { minutes: 3, reps: 0, load: null }, "2026-07-05");
  clearance("a", "good", false);
  const interrupted = c.state.sessions.at(-1);
  assert.deepEqual(
    [interrupted.status, interrupted.stoppedFor, interrupted.sets[0].minutes],
    ["stopped", "priorUrgent", 3],
  );
  assert.equal(dayPlan(c.state, "2026-07-06").canStart, false);
  clearance("a");
  assert.equal(dayPlan(c.state, "2026-07-06").canStart, true);
});
test("回访按本地日历次日开放，跨午夜结束按结束日计算，可晚答和更正", () => {
  const c = coach();
  begin(c, "a", "2026-07-01");
  log(c, "a", "trial");
  c.send({ type: "finish", sessionId: "a" }, "2026-07-02");
  assert.throws(() => review(c, "a", "2026-07-02"), /次日/);
  assert.equal(c.state.sessions[0].recovery, null);
  assert.equal(followingDay("2024-02-28"), "2024-02-29");
  assert.equal(followingDay("2026-12-31"), "2027-01-01");
  assert.equal(
    stationReadiness(c.state, gym.exerciseId, "2026-07-03").canUse,
    false,
  );
  c.send({ type: "start", sessionId: "b", day: "2026-07-03" }, "2026-07-03");
  assert.throws(
    () =>
      c.send({ type: "station", sessionId: "b", station: gym }, "2026-07-03"),
    /回访/,
  );
  review(c, "a", "2026-07-03");
  c.send({ type: "station", sessionId: "b", station: gym }, "2026-07-03");
  assert.equal(c.state.sessions[1].station.id, gym.id);
});
test("两次实绩与两次恢复均达标才产生待确认建议，采纳或撤回均不写入实际组数", () => {
  const c = baseline();
  assert.deepEqual(proposals(c.state), []);
  review(c, "b", "2026-07-05");
  const [p] = proposals(c.state);
  assert.deepEqual([p.from, p.to, p.status], [10, 12.5, "pending"]);
  assert.deepEqual(p.sessionIds, ["a", "b"]);
  c.send(
    { type: "decision", proposalId: p.id, decision: "accept" },
    "2026-07-05",
  );
  assert.equal(proposals(c.state)[0].status, "accepted");
  c.send(
    { type: "decision", proposalId: p.id, decision: "undo" },
    "2026-07-05",
  );
  assert.equal(proposals(c.state)[0].status, "withdrawn");
  assert.equal(c.state.sessions.at(-1).sets.at(-1).load, 10);
  c.send(
    { type: "start", sessionId: "third", day: "2026-07-06" },
    "2026-07-06",
  );
  assert.deepEqual(c.state.sessions.at(-1).sets, []);
  assert.equal(c.state.sessions.at(-1).station, null);
});
test("正式组之间可隔一次舒适的纯试做课；含不适或缺少正式组的训练依然中断进阶", () => {
  const { events, checkpoints } = buildTrainingReplay({
    withPreparationVisit: true,
  });
  assert.ok(checkpoints.some((p) => p.title === "中间仅熟悉机器"));
  const secondReview = events.findIndex(
    (e) => e.command.type === "recovery" && e.command.sessionId === "second",
  );
  const relevant = events.slice(0, secondReview + 1);
  const before = replay(relevant);
  assert.deepEqual(proposals(before)[0].sessionIds, ["first", "second"]);
  const adverse = relevant.map((e) =>
    e.command.type === "set" &&
    e.command.sessionId === "practice" &&
    e.command.phase === "trial"
      ? { ...e, command: { ...e.command, feel: "unstable" } }
      : e,
  );
  assert.deepEqual(proposals(replay(adverse)), []);
  for (const feedback of [
    { feel: "unsure" },
    { stability: "shaky" },
    { stability: "unsure" },
  ]) {
    for (const sessionId of ["practice", "second"]) {
      const uncertain = relevant.map((event) =>
        event.command.type === "set" && event.command.sessionId === sessionId
          ? { ...event, command: { ...event.command, ...feedback } }
          : event,
      );
      assert.deepEqual(proposals(replay(uncertain)), []);
    }
  }
  const painful = relevant.map((e) =>
    e.command.type === "set" &&
    e.command.sessionId === "practice" &&
    e.command.phase === "trial"
      ? { ...e, command: { ...e.command, pain: "local" } }
      : e,
  );
  assert.deepEqual(proposals(replay(painful)), []);
  const partial = [...relevant];
  const end = partial.findIndex(
    (e) => e.command.type === "finish" && e.command.sessionId === "practice",
  );
  partial.splice(
    end,
    0,
    makeEvent(
      {
        type: "set",
        sessionId: "practice",
        setId: "partial",
        phase: "work",
        load: 10,
        reps: 10,
        feel: "steady",
        pain: "none",
      },
      "partial-set",
      new Date("2026-06-02T14:00:00"),
    ),
  );
  assert.deepEqual(proposals(replay(partial)), []);
});
test("换机、单位、设置、过大努力、档位方向不清或助力模式均不能加重", () => {
  for (const [station, actual] of [
    [{ ...gym, id: "nearby" }, {}],
    [{ ...gym, unit: "lb" }, {}],
    [{ ...gym, setting: "座 4" }, {}],
    [{ ...gym, increment: 10 }, {}],
    [{ ...gym, direction: "unknown" }, {}],
    [{ ...gym, direction: "assistance" }, {}],
    [{ ...gym, direction: undefined }, {}],
    [gym, { reps: 9 }],
    [gym, { load: 12.5 }],
  ]) {
    const c = baseline(station, actual);
    review(c, "b", "2026-07-05");
    assert.deepEqual(proposals(c.state), []);
  }
  const d = baseline();
  const old = d.state.sessions[1].sets.at(-1);
  d.send(
    {
      type: "correctSet",
      sessionId: "b",
      setId: old.id,
      phase: "work",
      reps: 10,
      load: 10,
      feel: "hard",
      pain: "none",
    },
    "2026-07-05",
  );
  review(d, "b", "2026-07-05");
  assert.deepEqual(proposals(d.state), []);
});
test("更正恢复后旧建议失效，疾病/疼痛暂缓可解除，酸胀在当天降量", () => {
  const c = baseline();
  review(c, "b", "2026-07-05");
  const original = proposals(c.state)[0].id;
  review(c, "b", "2026-07-05", "pain");
  assert.deepEqual(proposals(c.state), []);
  assert.equal(dayPlan(c.state, "2026-07-05").mode, "rest");
  assert.equal(
    stationReadiness(c.state, gym.exerciseId, "2026-07-06").canUse,
    false,
  );
  assert.throws(
    () =>
      c.send(
        { type: "decision", proposalId: original, decision: "accept" },
        "2026-07-05",
      ),
    /已变化/,
  );
  review(c, "b", "2026-07-06", "unwell");
  assert.equal(dayPlan(c.state, "2026-07-07").canStart, false);
  review(c, "b", "2026-07-07", "sore");
  assert.equal(dayPlan(c.state, "2026-07-07").mode, "light");
  review(c, "b", "2026-07-07");
  assert.equal(dayPlan(c.state, "2026-07-07").mode, "normal");
  assert.notEqual(proposals(c.state)[0].id, original);
  assert.equal(proposals(c.state)[0].status, "pending");
});
test("开课后将同日回访更正为酸胀会缩减未做目标，改回良好不自动加量，改报疼痛立即停止", () => {
  const c = baseline();
  review(c, "b", "2026-07-05");
  begin(c, "third", "2026-07-05");
  log(c, "third", "trial", {}, "2026-07-05");
  log(c, "third", "work", { reps: 8 }, "2026-07-05");
  review(c, "b", "2026-07-05", "sore");
  let active = c.state.sessions.at(-1);
  assert.deepEqual(
    [active.status, active.mode, active.workGoal, active.sets.length],
    ["active", "light", 1, 2],
  );
  assert.equal(getNextStep(active).phase, "finish");
  review(c, "b", "2026-07-05");
  assert.equal(c.state.sessions.at(-1).workGoal, 1);
  review(c, "b", "2026-07-05", "pain");
  active = c.state.sessions.at(-1);
  assert.deepEqual(
    [active.status, active.stoppedFor, active.sets.length],
    ["stopped", "local", 2],
  );
});
test("睡少/疲劳缩量；时间可缩短或改期；病伤时优先暂停且保留实绩", () => {
  for (const [reason, mode, minutes] of [
    ["sleep", "light", 20],
    ["fatigue", "light", 20],
    ["time", "short", 15],
  ]) {
    const c = coach();
    c.send({ type: "reschedule", day: "2026-07-01", reason });
    assert.deepEqual(
      [
        dayPlan(c.state, "2026-07-01").mode,
        dayPlan(c.state, "2026-07-01").minutes,
      ],
      [mode, minutes],
    );
    begin(c, "a", "2026-07-01");
    assert.equal(c.state.sessions[0].workGoal, 1);
  }
  const c = coach();
  begin(c, "a", "2026-07-01");
  log(c, "a", "trial");
  c.send({
    type: "reschedule",
    day: "2026-07-01",
    reason: "time",
    toDay: "2026-07-03",
  });
  assert.equal(dayPlan(c.state, "2026-07-01").mode, "moved");
  assert.equal(c.state.sessions[0].sets.length, 1);
  c.send({ type: "reschedule", day: "2026-07-01", reason: "illness" });
  assert.equal(dayPlan(c.state, "2026-07-01").mode, "rest");
  assert.throws(
    () => c.send({ type: "start", sessionId: "b", day: "2026-07-01" }),
    /暂停/,
  );
});
test("动作偏好支持当天、跨天和清除", () => {
  const c = coach();
  for (const choice of ["learn", "today"])
    c.send({
      type: "preference",
      day: "2026-07-01",
      exerciseId: "walk",
      choice,
    });
  assert.deepEqual(
    preferencesFor(c.state, "2026-07-01").map((x) => x.choice),
    ["learn", "today"],
  );
  assert.deepEqual(
    preferencesFor(c.state, "2026-07-02").map((x) => x.choice),
    ["learn"],
  );
  c.send(
    {
      type: "preference",
      day: "2026-07-02",
      exerciseId: "walk",
      choice: "less",
    },
    "2026-07-02",
  );
  assert.deepEqual(
    preferencesFor(c.state, "2026-07-02").map((x) => x.choice),
    ["less"],
  );
  c.send(
    {
      type: "preference",
      day: "2026-07-02",
      exerciseId: "walk",
      choice: "reset",
    },
    "2026-07-02",
  );
  assert.deepEqual(preferencesFor(c.state, "2026-07-02"), []);
});
test("两个独立 IndexedDB 连接并发操作不覆盖，重试幂等，失败不入库，重载可恢复原组", async () => {
  const secondTab = await import("../src/storage.ts?second-tab");
  const day = localDate();
  await dispatch(profile, "profile");
  await dispatch({ type: "start", day, sessionId: "active" }, "start");
  await dispatch(
    { type: "station", sessionId: "active", station: gym },
    "station",
  );
  const trial = {
    type: "set",
    sessionId: "active",
    setId: "trial",
    phase: "trial",
    reps: 4,
    load: 5,
    feel: "steady",
    pain: "none",
    expectedStationId: gym.id,
  };
  await Promise.all([
    dispatch(trial, "retry"),
    secondTab.dispatch(trial, "retry"),
  ]);
  const base = { ...trial, phase: "work", reps: 8, load: 10 };
  await Promise.all([
    dispatch({ ...base, setId: "one" }, "work-1"),
    secondTab.dispatch({ ...base, setId: "two" }, "work-2"),
  ]);
  await assert.rejects(
    () =>
      secondTab.dispatch(
        { ...base, setId: "wrong", expectedStationId: "other" },
        "invalid",
      ),
    /另一个页面/,
  );
  await assert.rejects(
    () => secondTab.dispatch({ ...base, setId: "different" }, "work-1"),
    /编号/,
  );
  await assert.rejects(
    () => secondTab.dispatch({ ...base, setId: "one", load: 30 }, "stale-set"),
    /更正/,
  );
  const saved = await loadCoach();
  assert.deepEqual(saved.sessions[0].sets.map((s) => s.id).sort(), [
    "one",
    "trial",
    "two",
  ]);
  assert.equal(saved.seen.includes("invalid"), false);
  assert.equal(saved.sessions[0].status, "active");
  const reload = await import("../src/storage.ts?fresh-load");
  assert.deepEqual(await reload.loadCoach(), saved);
});
