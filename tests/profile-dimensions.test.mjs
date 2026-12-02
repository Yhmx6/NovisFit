import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyState } from "../src/coach.ts";
import { createOnboardingDraft, generatePlan } from "../src/planning.ts";
import {
  capabilityEvidence,
  profileDimensions,
} from "../src/profileDimensions.ts";

const day = "2026-06-28";
const row = (exerciseId, phase = "work", reps = 5) => ({
  station: { exerciseId },
  phase,
  reps,
});
const visit = (date, sets, extras = {}) => ({
  day: date,
  station: null,
  sets,
  ...extras,
});

test("五维空基线只取已确认实绩，未开练、仅报到馆、未知动作和未来记录均不推定覆盖", () => {
  const evidence = capabilityEvidence(
    [
      visit(day, [], { plannedDay: { items: [{ exerciseId: "leg-press" }] } }),
      visit(day, [], {
        activityOnly: true,
        station: { exerciseId: "seated-row" },
      }),
      visit(day, [row("chest-press", "trial", 0), row("未知器材")]),
      visit("2026-06-29", [row("chair-rise")]),
    ],
    day,
  );
  assert.deepEqual(
    evidence.axes.map((axis) => axis.id),
    ["push", "pull", "lower", "core", "cardio"],
  );
  assert.ok(evidence.axes.every((axis) => !axis.latest && axis.days === 0));
  assert.equal(evidence.recordedDays, 0);
  assert.deepEqual(evidence.gaps, []);
});

test("覆盖天数按日去重，分开正式组、试做、热身及分钟，保留逐组换机和旧组来源", () => {
  const sessions = [
    visit(
      "2026-06-01",
      [
        row("chest-press", "trial"),
        row("wall-pushup"),
        row("seated-row", "warmup"),
      ],
      {
        station: { exerciseId: "leg-press" },
        walkWarmupMinutes: 3.5,
      },
    ),
    visit("2026-06-01", [{ phase: "work", reps: 6 }], {
      station: { exerciseId: "chest-press" },
    }),
    visit(day, [{ ...row("recumbent-bike", "work", 0), minutes: 7.5 }], {
      status: "stopped",
    }),
  ];
  const result = capabilityEvidence(sessions, day);
  const axes = Object.fromEntries(result.axes.map((axis) => [axis.id, axis]));
  assert.equal(result.recordedDays, 2);
  assert.equal(axes.push.days, 1);
  assert.equal(axes.push.trial, 1);
  assert.equal(axes.push.work, 2);
  assert.equal(axes.pull.warmup, 1);
  assert.equal(axes.pull.work, 0);
  assert.equal(axes.core.work, 1);
  assert.equal(axes.cardio.days, 2);
  assert.equal(axes.cardio.minutes, 11);
  assert.deepEqual(result.gaps, ["lower"]);
  assert.deepEqual(capabilityEvidence([...sessions].reverse(), day), result);
});

test("旧基线不随近期窗口清空，睡眠和姿势自评不构成核心练习实绩", () => {
  const state = emptyState();
  state.onboarding = {
    ...createOnboardingDraft(day),
    postureConcerns: ["anterior-pelvic-tilt"],
    sleepQuality: "poor",
  };
  state.sessions = [visit("2026-05-31", [row("wall-pushup")])].map((s) => ({
    ...s,
    id: "earlier",
    endedDay: s.day,
    status: "finished",
    mode: "normal",
    workGoal: 1,
    revision: "one",
    stoppedFor: null,
    recovery: null,
  }));
  const core = capabilityEvidence(state.sessions, day).axes.find(
    (axis) => axis.id === "core",
  );
  assert.equal(core.days, 0);
  assert.equal(core.priorDays, 1);
  assert.equal(core.latest, "2026-05-31");
  state.sessions = [];
  const dimensions = profileDimensions(state, day);
  assert.ok(dimensions.cues.length > 0);
  assert.ok(dimensions.capability.axes.every((axis) => !axis.latest));
});

test("身体与节律摘要沿用测量日期和已确认档案优先级，保留未确认的修订值", () => {
  const state = emptyState();
  const input = {
    ...createOnboardingDraft(day),
    wizardVersion: 2,
    step: 4,
    adult: true,
    health: "ready",
    limitationsStatus: "none",
    goalStatus: "stated",
    goal: "熟悉运动",
    visitStage: "equipment",
    equipment: ["walk"],
    age: 28,
    heightCm: 170,
    weightKg: 60,
    minutes: 20,
    frequency: 1,
    days: [0],
    timeSlot: "evening",
    trainingPreference: "strength",
    sleepHours: 7,
    sleepQuality: "fair",
    bodyStatus: "underweight",
    postureConcerns: ["knee-valgus"],
  };
  state.plan = generatePlan(input, "confirmed", 2);
  state.onboarding = {
    ...input,
    bodyStatus: "normal",
    postureConcerns: ["none"],
    sleepQuality: "good",
  };
  const weight = (date, weightKg) => ({
    day: date,
    id: date,
    revision: date,
    weightKg,
    bodyFatPct: 21,
    waistCm: null,
    device: "家中体重秤",
  });
  state.measurements = [weight("2026-06-25", 65), weight("2026-07-01", 75)];
  const { body, rhythm, cues } = profileDimensions(state, day);
  const fields = Object.fromEntries(
    [...body, ...rhythm].map((item) => [item.id, item]),
  );
  assert.match(fields.weightKg.value, /65 kg/);
  assert.match(fields.bmi.value, /22\.5/);
  assert.equal(fields.bodyStatus.value, "偏瘦");
  assert.equal(fields.bodyStatus.draftValue, "适中");
  assert.match(fields.postureConcerns.value, /膝盖/);
  assert.ok(cues.some((hint) => hint.includes("膝")));
  assert.match(fields.preferenceMix.value, /有氧 30%.*力量 70%/);
  assert.match(fields.schedule.value, /每周 1.*晚上.*每次 20/);
  assert.match(fields.sleepQuality.value, /一般/);
});

test("旧档案可缺少三项自评，有直接保存在 Profile 的值时也能显示", () => {
  const state = emptyState();
  state.profile = { name: "旧档案", minutes: 20, days: [1], goal: "自主活动" };
  const before = profileDimensions(state, day);
  const allFields = (data) =>
    Object.fromEntries(
      [...data.body, ...data.rhythm].map((field) => [field.id, field]),
    );
  for (const id of ["bodyStatus", "postureConcerns", "sleepQuality"])
    assert.equal(allFields(before)[id].status, "missing");
  state.profile = {
    ...state.profile,
    postureConcerns: ["none"],
    bodyStatus: "normal",
    sleepQuality: "poor",
  };
  const after = profileDimensions(state, day);
  assert.equal(allFields(after).postureConcerns.value, "暂无关注点");
  assert.ok(allFields(after).sleepQuality.value.includes("较差"));
  assert.deepEqual(after.cues, []);
});
