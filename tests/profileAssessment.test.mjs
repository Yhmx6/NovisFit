import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyState } from "../src/coach.ts";
import { createOnboardingDraft, generatePlan } from "../src/planning.ts";
import { assessProfile } from "../src/profileAssessment.ts";

const day = "2026-06-15";
const form = (extra = {}) => ({
  ...createOnboardingDraft("2026-06-01"),
  ...extra,
});
function items(state, draft) {
  return Object.fromEntries(
    assessProfile(state, day, draft).sections.flatMap((group) =>
      group.items.map((item) => [item.id, item]),
    ),
  );
}
const measurement = (id, date, fields) => ({
  id,
  revision: id,
  day: date,
  weightKg: null,
  waistCm: null,
  bodyFatPct: null,
  device: "",
  ...fields,
});

test("只有真实录入才形成档案，没有记录不推定健康、已恢复或能够加量", () => {
  const state = emptyState();
  const profile = items(state);
  for (const key of [
    "name",
    "age",
    "sex",
    "heightCm",
    "weightKg",
    "bmi",
    "waistCm",
    "bodyFatPct",
    "sleepHours",
    "health",
    "limitations",
    "schedule",
    "recovery",
    "progression",
  ])
    assert.equal(profile[key].status, "missing", key);
  assert.match(profile.progression.value, /暂无加量/);
  assert.deepEqual(
    assessProfile(state, day).sections.map((s) => s.id),
    ["profile", "body", "training"],
  );
  state.profile = {
    name: "老档案",
    days: [1, 2],
    minutes: 20,
    goal: "自己去锻炼",
  };
  const legacy = items(state);
  assert.equal(legacy.goal.value, "自己去锻炼");
  assert.match(legacy.goal.source, /以往/);
  assert.equal(legacy.health.status, "missing");
  assert.equal(legacy.schedule.status, "pending");
});

test("现行计划与未确认修订分别显示；实时草案覆盖已保存草案，但不改变原计划", () => {
  const state = emptyState();
  const confirmed = form({
    step: 4,
    adult: true,
    health: "ready",
    limitationsStatus: "none",
    goalStatus: "stated",
    goal: "学会自己去健身房",
    visitStage: "equipment",
    equipment: ["walk"],
    minutes: 20,
    frequency: 1,
    days: [1],
    heightCm: 170,
    weightKg: 70,
    waistCm: 80,
  });
  state.plan = generatePlan({ ...confirmed, wizardVersion: 2 }, "first", 2);
  state.onboarding = {
    ...confirmed,
    name: "新称呼",
    goal: "想更多练腿",
    minutes: 45,
  };
  const savedDraft = items(state);
  assert.equal(savedDraft.goal.value, confirmed.goal);
  assert.equal(savedDraft.goal.confirmedValue, confirmed.goal);
  assert.equal(savedDraft.goal.draftValue, "想更多练腿");
  const inEditor = items(state, {
    ...state.onboarding,
    minutes: 15,
    health: "unwell",
  });
  assert.match(inEditor.schedule.value, /20 分钟/);
  assert.match(inEditor.schedule.draftValue, /15 分钟/);
  assert.match(inEditor.health.draftValue, /有不适/);
  assert.equal(inEditor.health.status, "recorded");
  assert.equal(state.plan.minutes, 20);
  state.plan = null;
  assert.equal(items(state).goal.value, "想更多练腿");
  assert.match(items(state).goal.source, /未确认草案/);
});

test("旧版训练形式、首课先走、原定目标日期和器械是否会用都按本人填写的值展示", () => {
  const state = emptyState();
  const draft = form({
    wizardVersion: 2,
    goalStatus: "stated",
    goal: "规律训练",
    goalDate: "2026-08-01",
    trainingPreference: "cardio",
    walkFirstVisit: true,
    equipment: ["chest-press"],
    machineReadiness: "needs-help",
  });
  const p = items(state, draft);
  assert.match(p.goal.value, /规律训练.*2026-08-01/);
  assert.match(p.trainingPreference.value, /有氧.*首课想先走/);
  assert.match(p.trainingPreference.meaning, /平地走道/);
  assert.equal(p.equipment.status, "pending");
  assert.match(p.equipment.value, /已认出推胸机，仍需现场演示/);
  assert.equal(
    items(state, {
      ...draft,
      walkFirstVisit: undefined,
      trainingPreference: "unspecified",
    }).trainingPreference.status,
    "missing",
  );
});

test("体重、腰围、体脂各自选最新非空读数，忽略未来数据；跨日同描述才计算真实差值", () => {
  const state = emptyState();
  state.onboarding = form({
    heightCm: 180,
    weightKg: 80,
    waistCm: 88,
    bodyFatPct: 25,
    adult: true,
  });
  state.measurements = [
    measurement("a", "2026-06-01", {
      weightKg: 77.2,
      bodyFatPct: 24,
      device: "家里 A 秤，晨起",
    }),
    measurement("b", "2026-06-04", { waistCm: 85 }),
    measurement("c", "2026-06-08", { bodyFatPct: 22.6, device: "健身房 B 秤" }),
    measurement("d", "2026-06-10", {
      weightKg: 76.8,
      device: "家里 A 秤，晨起",
    }),
    measurement("e", "2026-06-10", { waistCm: 84 }),
    measurement("f", "2026-06-16", {
      weightKg: 70,
      bodyFatPct: 20,
      waistCm: 80,
    }),
  ];
  const p = items(state);
  assert.equal(p.weightKg.value, "76.8 kg");
  assert.match(p.weightKg.change, /2026-06-01.*减少 0.4 kg/);
  assert.equal(p.waistCm.value, "84 cm");
  assert.equal(p.waistCm.change, undefined);
  assert.equal(p.bodyFatPct.value, "22.6%");
  assert.equal(p.bodyFatPct.change, undefined);
  assert.match(p.bmi.source, /2026-06-10/);
  state.measurements.push(
    measurement("g", "2026-06-14", {
      bodyFatPct: 23,
      device: "家里 A 秤，晨起",
    }),
  );
  assert.match(items(state).bodyFatPct.change, /减少 1 个百分点/);
  state.measurements = state.measurements.map((s) =>
    s.id === "a" ? { ...s, bodyFatPct: 22.3 } : s,
  );
  assert.match(items(state).bodyFatPct.change, /增加 0.7 个百分点/);
});

test("WHO 成人 BMI 保留未成年、资料不全与冲突状态，临界值与显示数值一致", () => {
  const state = emptyState();
  const at = (weightKg, extra = {}) =>
    items(state, form({ heightCm: 200, weightKg, adult: true, ...extra })).bmi;
  assert.match(at(73.96).value, /18.49 kg.*偏低/);
  assert.match(at(74).value, /18.5 kg.*常规/);
  assert.match(at(99.96).value, /24.99 kg.*常规/);
  assert.match(at(100).value, /25.0 kg.*超重/);
  assert.match(at(120).value, /30.0 kg.*肥胖/);
  assert.match(at(59.94, { heightCm: 180 }).value, /18.5 kg.*常规/);
  assert.equal(at(100, { age: 17, adult: false }).status, "pending");
  assert.equal(at(100, { age: 17, adult: true }).status, "pending");
  assert.equal(at(100, { adult: null, age: null }).status, "pending");
  assert.equal(at(100, { heightCm: null }).status, "pending");
  assert.match(at(100).reference.url, /who\.int/);
});

test("睡眠在 CDC 成人年龄段边界使用对应参考，未知年龄保留时长且不作比较", () => {
  const state = emptyState();
  const sleep = (age, sleepHours, adult = true) =>
    items(state, form({ age, sleepHours, adult })).sleepHours;
  assert.match(sleep(18, 6).value, /低于参考/);
  assert.match(sleep(60, 10).value, /达到时长参考/);
  assert.match(sleep(61, 9).value, /达到时长参考/);
  assert.match(sleep(64, 10).value, /高于参考/);
  assert.match(sleep(65, 9).value, /高于参考/);
  assert.match(sleep(65, 8).value, /达到时长参考/);
  assert.equal(sleep(null, 8).value, "8 小时/天");
  assert.equal(sleep(17, 8, false).value, "8 小时/天");
  assert.equal(sleep(30, null).status, "missing");
  assert.match(sleep(30, 7).reference.url, /cdc\.gov/);
});

test("仅自报练过不构成正式组，次日尚未回访与已有疼痛反馈各有真实来源", () => {
  const state = emptyState();
  state.sessions = [
    {
      id: "earlier",
      day: "2026-06-04",
      endedDay: "2026-06-04",
      status: "finished",
      sets: [],
      station: null,
      activityOnly: true,
      stoppedFor: null,
      recovery: { day: "2026-06-05", feeling: "pain" },
      mode: "normal",
      workGoal: 1,
      revision: "a",
    },
    {
      id: "later",
      day: "2026-06-08",
      endedDay: "2026-06-08",
      status: "finished",
      sets: [],
      station: null,
      activityOnly: true,
      stoppedFor: null,
      recovery: null,
      mode: "normal",
      workGoal: 1,
      revision: "b",
    },
  ];
  const p = items(state);
  assert.equal(p.recovery.status, "pending");
  assert.match(p.recovery.value, /疼痛.*1 次训练待回访/);
  assert.match(p.recovery.source, /06-05.*06-04/);
  assert.equal(p.progression.status, "pending");
  assert.equal(p.progression.value, "暂无加量依据");
});
