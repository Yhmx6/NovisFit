import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyState } from "../src/coach.ts";
import { nextDay } from "../src/common.ts";
import { activities } from "../src/knowledge.ts";
import { growthRoadmap } from "../src/growthRoadmap.ts";

const monday = "2026-11-02";
const after = (days) => nextDay(monday, days);

function visit(day, exercise = "chest-press", overrides = {}) {
  const equipment = activities[exercise];
  const timed = equipment.kind === "time",
    weighted = equipment.loading === "selectorized";
  const station = {
    id: exercise,
    exerciseId: exercise,
    label: equipment.name,
    kind: timed ? "cardio" : weighted ? "machine" : "bodyweight",
    unit: weighted ? "kg" : "none",
    setting: weighted ? "座椅二档" : "",
    ...(weighted ? { increment: 2.5, direction: "resistance" } : {}),
  };
  return {
    id: day + exercise,
    day,
    endedDay: day,
    status: "finished",
    mode: "normal",
    stoppedFor: null,
    station,
    workGoal: 1,
    revision: "saved",
    sets: [
      {
        id: "work",
        phase: "work",
        load: weighted ? 5 : null,
        reps: timed ? 0 : 8,
        ...(timed ? { minutes: 5 } : {}),
        feel: "steady",
        pain: "none",
        at: day + "T12:00:00Z",
      },
    ],
    recovery: { day: nextDay(day), feeling: "good" },
    ...overrides,
  };
}
const stateWith = (sessions) => ({ ...emptyState(), sessions });
const roadmap = (sessions, day) => growthRoadmap(stateWith(sessions), day);

function trainingWeeks(count) {
  return Array.from({ length: count }, (_, i) => [
    visit(after(7 * i), i % 2 ? "seated-row" : "chest-press"),
    visit(after(7 * i + 2), "chair-rise"),
  ]).flat();
}

test("四阶段按实际周、去重到访、正式力量组和累计覆盖解锁，下一阶段显示差值", () => {
  const empty = roadmap([], monday);
  assert.equal(empty.stage, 1);
  assert.deepEqual(
    empty.conditions.map((c) => c.remaining),
    [2, 4, 1],
  );
  assert.equal(empty.recommendationStatus, "baseline");
  const sessions = trainingWeeks(8);
  const almost = roadmap(sessions, after(7));
  assert.equal(almost.stage, 1);
  assert.deepEqual(
    almost.conditions.map((c) => c.remaining),
    [0, 1, 0],
  );
  const second = roadmap(sessions, after(9));
  assert.equal(second.stage, 2);
  assert.deepEqual(
    second.conditions.map((c) => c.remaining),
    [2, 4, 0],
  );
  const third = roadmap(sessions, after(23));
  assert.equal(third.stage, 3);
  assert.equal(roadmap(sessions, after(50)).stage, 3);
  const fourth = roadmap(sessions, after(51));
  assert.equal(fourth.stage, 4);
  assert.equal(fourth.nextStage, null);
  assert.deepEqual(fourth.conditions, []);
  assert.equal(roadmap(sessions, after(160)).metrics.coveredAxes, 3);
  assert.equal(roadmap(sessions, after(160)).recommendationStatus, "baseline");
});

test("空白或只停止不算到访，简记、步行热身与跨年自然周分别统计", () => {
  const first = "2026-12-31",
    later = "2027-01-04";
  const bare = (day) => visit(day, "walk", { sets: [], recovery: null });
  const result = roadmap(
    [
      bare("2026-12-28"),
      {
        ...bare("2026-12-29"),
        status: "stopped",
        stoppedFor: "local",
        recovery: { day: first, feeling: "good" },
      },
      { ...bare(first), activityOnly: true },
      { ...bare(first), walkWarmupMinutes: 2 },
      visit("2027-01-02", "walk"),
      { ...bare(later), activityOnly: true },
      visit("2027-01-06"),
    ],
    later,
  );
  assert.equal(result.metrics.activeWeeks, 2);
  assert.equal(result.metrics.visitDays, 3);
  assert.equal(result.metrics.workSets, 0);
  assert.equal(result.metrics.coveredAxes, 1);
});

test("累计达到阶段门槛时遇安全停止暂缓升级，回访或未来的专业确认不能提前解除", () => {
  const sessions = trainingWeeks(4),
    final = sessions.at(-1);
  Object.assign(final, {
    status: "stopped",
    stoppedFor: "urgent",
    recovery: { day: after(25), feeling: "good" },
  });
  for (const date of [after(24), after(25)]) {
    const hold = roadmap(sessions, date);
    assert.equal(hold.stage, 2);
    assert.match(hold.holdReason, /专业恢复确认/);
    assert.deepEqual(
      hold.conditions.map((c) => c.remaining),
      [0, 0, 0],
    );
    assert.equal(hold.recommendationStatus, "hold");
    assert.deepEqual(hold.recommendations, []);
  }
  final.recovery.medicallyCleared = true;
  assert.equal(roadmap(sessions, after(24)).stage, 2);
  assert.equal(roadmap(sessions, after(25)).stage, 3);
  const planned = stateWith(sessions);
  planned.plan = { rulesVersion: 4, mode: "training", days: [], input: {} };
  final.executionVersion = 3;
  assert.equal(growthRoadmap(planned, after(25)).holdReason, null);
  final.stoppedFor = "local";
  final.recovery = null;
  assert.equal(roadmap(sessions, after(27)).stage, 2);
});

test("最近两次偏差回访暂缓升级，新的良好回访或过期反馈按查询日重新判断", () => {
  const sessions = trainingWeeks(3);
  sessions[0].recovery.feeling = "sore";
  sessions[1].recovery.feeling = "sore";
  assert.match(roadmap(sessions, after(7)).holdReason, /最近两次回访/);
  assert.equal(roadmap(sessions, after(8)).holdReason, null);
  const latest = sessions[2];
  latest.recovery.feeling = "pain";
  assert.match(roadmap(sessions, after(8)).holdReason, /疼痛/);
  assert.equal(roadmap(sessions.slice(0, 2), after(30)).holdReason, null);
  const paused = {
    ...stateWith(sessions),
    changes: [{ day: after(33), reason: "illness" }],
  };
  latest.recovery.feeling = "good";
  assert.equal(growthRoadmap(paused, after(33)).recommendationStatus, "hold");
  assert.equal(growthRoadmap(paused, after(32)).holdReason, null);
  sessions[1].recovery.day = sessions[0].recovery.day;
  assert.equal(roadmap(sessions.slice(0, 2), after(6)).holdReason, null);
});

test("可比进阶按不同日期的实际正式组统计一次，同机同设和单位一致，忽略试做与建议", () => {
  const sessions = trainingWeeks(2).map((s, i) => visit(after(i)));
  sessions[1].sets[0].reps = 9;
  sessions[2].sets[0].reps = 9;
  sessions[2].sets[0].load = 7.5;
  sessions[2].sets.push({ ...sessions[2].sets[0], id: "second" });
  sessions[3].sets[0].load = 10;
  sessions[3].sets[0].stability = "shaky";
  const swapped = visit(after(5));
  swapped.station.unit = "lb";
  swapped.sets[0].load = 15;
  const trial = visit(after(6));
  trial.sets[0].phase = "trial";
  trial.sets[0].load = 10;
  assert.equal(
    roadmap([...sessions, swapped, trial], after(7)).metrics
      .comparableProgressions,
    2,
  );
});

test("短板来自近28天真实覆盖，先选一级，三级阶段可选已核过的二级；没有器材条件时保留空建议", () => {
  const recent = [...trainingWeeks(4), visit(after(24), "walk")];
  const core = roadmap(recent, after(26));
  assert.equal(core.recommendationStatus, "available");
  assert.deepEqual(
    core.recommendations.map((r) => [r.axis, r.equipmentId, r.days]),
    [["core", "wall", 0]],
  );
  const weakPull = trainingWeeks(4).map((s) => visit(s.day, "wall-pushup"));
  weakPull.push(visit(after(24), "walk"), visit(after(24), "chair-rise"));
  const state = stateWith(weakPull);
  state.plan = {
    mode: "training",
    days: [],
    input: { siteReadiness: { "lat-pulldown": "ready" } },
  };
  const alternatives = growthRoadmap(state, after(26)).recommendations;
  assert.equal(alternatives[0].axis, "pull");
  assert.equal(alternatives[0].difficulty, 2);
  state.plan.input.sessionReadiness = {
    [after(29)]: { equipmentId: "lat-pulldown", status: "unavailable" },
  };
  assert.equal(
    growthRoadmap(state, after(26)).recommendations[0].equipmentId,
    "seated-row",
  );
  state.plan.input.siteReadiness = {
    "seated-row": "unavailable",
    "lat-pulldown": "needs-help",
  };
  assert.equal(
    growthRoadmap(state, after(26)).recommendationStatus,
    "unavailable",
  );
  const balanced = ["wall-pushup", "seated-row", "chair-rise", "walk"].map(
    (id, i) => visit(after(i), id),
  );
  assert.equal(roadmap(balanced, after(5)).recommendationStatus, "balanced");
  const start = roadmap([visit(monday)], after(2));
  assert.equal(start.recommendations.length, 2);
  assert.ok(
    start.recommendations.every((r) => r.difficulty === 1 && r.days === 0),
  );
  const onlyWall = stateWith(
    ["seated-row", "chair-rise", "walk"].map((id) => visit(monday, id)),
  );
  onlyWall.plan = {
    mode: "training",
    days: [],
    input: { siteReadiness: { "chest-press": "unavailable" } },
  };
  assert.deepEqual(
    growthRoadmap(onlyWall, after(2)).recommendations.map((r) => r.activityId),
    ["wall-pushup"],
  );
});
