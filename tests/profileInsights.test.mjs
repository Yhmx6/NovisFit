import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEvent, emptyState, makeEvent, replay } from "../src/coach.ts";
import { createOnboardingDraft } from "../src/planning.ts";
import { reviewPlans } from "../src/cycleReview.ts";
import { profileInsights } from "../src/trainingEvidence.ts";

const machine = {
  id: "press-3",
  label: "本馆推胸 3",
  exerciseId: "chest-press",
  kind: "machine",
  setting: "座椅 2",
  unit: "kg",
  direction: "resistance",
  increment: 2.5,
};
const row = (phase = "work", reps = 10) => ({
  id: "r-" + phase,
  phase,
  reps,
  load: 5,
  feel: "steady",
  pain: "none",
  at: "2026-06-01T09:00:00Z",
});
const lesson = (id, day, props = {}) => ({
  id,
  day,
  endedDay: day,
  status: "finished",
  station: null,
  sets: [],
  mode: "normal",
  stoppedFor: null,
  workGoal: 1,
  revision: id,
  recovery: null,
  ...props,
});
const event = (id, day, command) => ({
  ...makeEvent(command, id, new Date(day + "T12:00:00")),
  ...(command.type === "confirmPlan" ? { planRulesVersion: 2 } : {}),
});

test("只有本人确认的活动计入画像，预定课、空收尾和未练便停止都不会变成动作实绩", () => {
  const state = emptyState();
  state.sessions = [
    lesson("empty", "2026-06-01"),
    lesson("blank", "2026-06-02", { activityOnly: true, station: machine }),
    lesson("walk", "2026-06-03", { walkWarmupMinutes: 7.5 }),
    lesson("stop", "2026-06-04", { status: "stopped", stoppedFor: "local" }),
  ];
  const result = profileInsights(state, "2026-06-06");
  assert.deepEqual(
    result.recorded.map((s) => s.sessionId),
    ["walk", "blank"],
  );
  assert.equal(result.walk[0].minutes, 7.5);
  assert.deepEqual(
    result.unspecified.map((s) => s.sessionId),
    ["blank"],
  );
  assert.deepEqual(result.machines, []);
  assert.deepEqual(result.earned, []);
  assert.deepEqual(
    result.pendingRecovery.map((s) => s.sessionId),
    ["stop", "walk", "blank"],
  );
});

test("不同设置或单位分别记录，只用正式组描述表现，恢复日期可回到原课", () => {
  const state = emptyState();
  state.sessions = [
    lesson("one", "2026-06-01", {
      station: machine,
      sets: [row("trial"), row()],
      recovery: { day: "2026-06-02", feeling: "good" },
    }),
    lesson("trial", "2026-06-03", { station: machine, sets: [row("trial")] }),
    lesson("different-seat", "2026-06-04", {
      station: { ...machine, setting: "座椅 4" },
      sets: [row()],
    }),
    lesson("different-unit", "2026-06-06", {
      station: { ...machine, unit: "lb" },
      sets: [row()],
    }),
    lesson("missing-setting", "2026-06-07", {
      station: { ...machine, setting: "" },
      sets: [row()],
    }),
  ];
  const result = profileInsights(state, "2026-06-08");
  assert.equal(result.machines.length, 3);
  const shared = result.machines.find(
    (g) => g.station.setting === "座椅 2" && g.station.unit === "kg",
  );
  assert.equal(shared.visits.length, 2);
  assert.deepEqual(
    shared.visits.flatMap((s) => s.work).map((r) => r.phase),
    ["work"],
  );
  assert.deepEqual(
    result.unidentified.map((s) => s.sessionId),
    ["missing-setting"],
  );
  assert.deepEqual(result.recovery[0], {
    sessionId: "one",
    day: "2026-06-01",
    recoveryDay: "2026-06-02",
    feeling: "good",
  });
  assert.equal(result.earned.length, 0);
});

test("进阶依据复用教练规则，更正原组后会撤掉已经不成立的依据", () => {
  const state = emptyState();
  state.sessions = ["01", "04"].map((n, i) =>
    lesson("s" + i, "2026-06-" + n, {
      station: machine,
      sets: [row("trial"), row()],
      recovery: { day: i ? "2026-06-05" : "2026-06-02", feeling: "good" },
    }),
  );
  assert.deepEqual(profileInsights(state, "2026-06-08").earned[0].sessionIds, [
    "s0",
    "s1",
  ]);
  state.sessions[1].sets[1] = row("work", 5);
  assert.equal(profileInsights(state, "2026-06-08").earned.length, 0);
});

test("周期回顾固定原目标并支持部分填写、并发保护和事件重放", () => {
  const day = "2026-06-01";
  const draft = {
    ...createOnboardingDraft(day),
    wizardVersion: 2,
    step: 4,
    adult: true,
    health: "ready",
    limitationsStatus: "none",
    visitStage: "equipment",
    experience: "new",
    name: "测试",
    goalStatus: "stated",
    goal: "自己熟悉一台机器",
    minutes: 25,
    weeks: 1,
    frequency: 1,
    days: [1],
    equipment: ["walk"],
  };
  const confirm = event("original", day, { type: "confirmPlan", draft });
  const state = applyEvent(emptyState(), confirm);
  const cmd = {
    type: "saveCycleReview",
    planId: "original",
    review: { progress: "closer", frequency: null, adjustment: "" },
    expectedRevision: null,
  };
  assert.throws(
    () => applyEvent(state, event("early", "2026-06-06", cmd)),
    /最后一天/,
  );
  assert.throws(
    () =>
      applyEvent(
        state,
        event("wrong", "2026-06-08", { ...cmd, planId: "missing" }),
      ),
    /找不到/,
  );
  assert.throws(
    () =>
      applyEvent(
        state,
        event("empty", "2026-06-08", {
          ...cmd,
          review: { progress: null, frequency: null, adjustment: " " },
        }),
      ),
    /至少/,
  );
  const write = event("review1", "2026-06-07", cmd);
  const saved = applyEvent(state, write);
  assert.equal(saved.cycleReviews.original.frequency, null);
  assert.equal(saved.cycleReviews.original.adjustment, "");
  assert.throws(
    () => applyEvent(saved, event("stale", "2026-06-08", cmd)),
    /其他窗口/,
  );
  const next = event("new", "2026-06-09", {
    type: "confirmPlan",
    draft: {
      ...draft,
      basedOnPlanId: "original",
      startDate: "2026-06-09",
      goal: "另一个目标",
    },
  });
  const later = event("review2", "2026-06-10", {
    ...cmd,
    expectedRevision: "review1",
    review: {
      progress: null,
      frequency: "right",
      adjustment: "下次想晚一小时到馆",
    },
  });
  const final = replay([confirm, write, next, later]);
  assert.equal(final.plan.goal, "另一个目标");
  assert.equal(
    reviewPlans(final).find((p) => p.id === "original").goal,
    "自己熟悉一台机器",
  );
  assert.deepEqual(final.cycleReviews.original, {
    planId: "original",
    day: "2026-06-10",
    revision: "review2",
    progress: null,
    frequency: "right",
    adjustment: "下次想晚一小时到馆",
  });
});
