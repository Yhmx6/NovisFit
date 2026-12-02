import assert from "node:assert/strict";
import { test } from "node:test";
import "fake-indexeddb/auto";
import {
  applyEvent,
  dayPlan,
  effectivePlannedDay,
  emptyState,
  getNextStep,
  localDate,
  makeEvent,
  replay,
  walkWarmupTarget,
} from "../src/coach.ts";
import {
  checkOnboardingStep,
  createOnboardingDraft,
  cycleDraftOverview,
  draftForEditing,
  resumeOnboardingDraft,
  resolveSchemeEquipment,
  generatePlan as generateVersionedPlan,
  plannedDayFor,
} from "../src/planning.ts";
import { dispatch, loadCoach } from "../src/storage.ts";

const monday = "2026-06-01";
// 本文件的周期与剂量断言来自已发布的第二版。新版端到端及第三版规则单独验证。
const generatePlan = (draft, id = "preview", version = 2) =>
  generateVersionedPlan(draft, id, version);
const gym = {
  id: "press-02",
  label: "本馆 02",
  exerciseId: "chest-press",
  kind: "machine",
  setting: "座椅 3",
  unit: "kg",
  increment: 2.5,
  direction: "resistance",
};
function draft(extra = {}) {
  const baseline = createOnboardingDraft(monday);
  delete baseline.planMode;
  delete baseline.intensityPreference;
  return {
    ...baseline,
    wizardVersion: 2,
    step: 4,
    adult: true,
    health: "ready",
    limitationsStatus: "none",
    goalStatus: "stated",
    experience: "new",
    machineReadiness: "ready",
    visitStage: "equipment",
    minutes: 30,
    days: [1, 4],
    goalFocus: "strength",
    goal: "熟悉推胸机",
    equipment: ["walk", "chest-press"],
    ...extra,
  };
}
function timeline() {
  let state = emptyState();
  const events = [];
  function put(command, date = monday) {
    const event = makeEvent(
      command,
      "plan-event-" + (events.length + 1),
      new Date(date + "T12:00:00"),
    );
    if (command.type === "confirmPlan") event.planRulesVersion = 2;
    state = applyEvent(state, event);
    events.push(event);
    return state;
  }
  return {
    put,
    events,
    get state() {
      return state;
    },
  };
}
test("各步可单独验证，草稿允许未完成；缺少现场情况与日程冲突阻止确认", () => {
  const state = timeline();
  const incomplete = createOnboardingDraft(monday);
  state.put({ type: "saveOnboarding", draft: incomplete });
  assert.deepEqual(state.state.onboarding, incomplete);
  assert.equal(state.state.profile, null);
  assert.equal(state.state.plan, null);
  assert.equal(checkOnboardingStep(incomplete, 1), null);
  assert.match(
    cycleDraftOverview(draft({ frequency: 3 })).pending.join(" "),
    /星期/,
  );
  assert.match(
    checkOnboardingStep(draft({ equipment: [] }), 2),
    /确认现场器械/,
  );
  assert.match(
    checkOnboardingStep(draft({ equipment: ["none", "walk"] }), 2),
    /单独/,
  );
  assert.throws(
    () => state.put({ type: "confirmPlan", draft: incomplete }),
    /成年/,
  );
  assert.equal(checkOnboardingStep(draft({ adult: null, age: 20 }), 4), null);
  assert.equal(
    checkOnboardingStep(draft({ startDate: "2026-02-30" }), 3)?.includes(
      "开始日期",
    ),
    true,
  );
});
test("第二步先明确设备或到馆状态，未知、无设备与自填非支持器械允许保留草案", () => {
  const empty = draft({
    equipment: [],
    customEquipment: [" ", ""],
    visitStage: "equipment",
  });
  assert.match(checkOnboardingStep(empty, 2), /确认现场器械/);
  for (const choice of [["none"], ["unknown"]]) {
    const current = { ...empty, equipment: choice };
    assert.equal(checkOnboardingStep(current, 2), null);
    assert.equal(cycleDraftOverview(current).canConfirm, false);
    assert.throws(() => generatePlan(current), /现场|到场|走道|推胸机/);
  }
  const custom = { ...empty, customEquipment: ["哑铃"] };
  assert.equal(checkOnboardingStep(custom, 2), null);
  assert.equal(cycleDraftOverview(custom).canConfirm, false);
  const machine = {
    ...empty,
    equipment: ["chest-press"],
    customEquipment: [],
    machineReadiness: "needs-help",
  };
  assert.equal(checkOnboardingStep(machine, 2), null);
  assert.equal(cycleDraftOverview(machine).canConfirm, false);
  assert.equal(
    checkOnboardingStep({ ...empty, equipment: ["walk"], health: "unwell" }, 2),
    null,
  );
  assert.equal(
    cycleDraftOverview({ ...empty, equipment: ["walk"], health: "unwell" })
      .canConfirm,
    false,
  );
});
test("旧版草稿按原来所在页面恢复，保留已填目标和器械，历史快照保持原样", () => {
  const archived = draft({
    equipment: ["walk"],
    customEquipment: ["哑铃"],
    goal: "熟悉场馆",
  });
  delete archived.wizardVersion;
  for (const [step, visitStage, equipment, expected] of [
    [1, "outline", [], 1],
    [2, "outline", [], 2],
    [2, "equipment", ["walk"], 2],
    [3, "outline", [], 3],
    [3, "equipment", ["chest-press"], 3],
    [4, "equipment", ["walk"], 3],
    [4, "equipment", [], 3],
  ]) {
    const old = {
      ...archived,
      step,
      visitStage,
      equipment,
      customEquipment: [],
    };
    const original = structuredClone(old);
    const updated = resumeOnboardingDraft(old);
    assert.equal(updated.step, expected);
    assert.equal(updated.wizardVersion, 4);
    assert.equal(updated.goal, "熟悉场馆");
    assert.deepEqual(updated.equipment, equipment);
    assert.deepEqual(resumeOnboardingDraft(updated), updated);
    assert.deepEqual(old, original);
  }
  const historicalPlan = generatePlan(archived, "prior", 1);
  const state = { ...emptyState(), plan: historicalPlan };
  assert.equal(draftForEditing(state, monday).step, 1);
  assert.equal(draftForEditing(state, monday).wizardVersion, 4);
  assert.equal(historicalPlan.input.wizardVersion, undefined);
  assert.equal(historicalPlan.input.step, archived.step);
  assert.equal(
    resumeOnboardingDraft({ ...archived, wizardVersion: 2, step: 3 }).step,
    2,
  );
});
test("未成年、当前不适、限制不明确与自由文本限制均只出导览，空昵称可确认", () => {
  for (const info of [
    { adult: false },
    { adult: null, age: 16 },
    { health: "unwell" },
    { health: "unsure" },
    { health: "limited" },
    { limitations: "医生要求暂时避免负重" },
  ]) {
    const ctx = timeline();
    const input = draft(info);
    ctx.put({ type: "saveOnboarding", draft: input });
    assert.equal(cycleDraftOverview(input).canConfirm, false);
    assert.throws(() => ctx.put({ type: "confirmPlan", draft: input }));
    assert.equal(ctx.state.plan, null);
    assert.throws(() =>
      ctx.put({ type: "start", sessionId: "wrong", day: monday }),
    );
  }
  const ready = timeline();
  ready.put({ type: "confirmPlan", draft: draft() });
  assert.equal(ready.state.profile.name, "练习者");
  for (const limitations of ["", "无", "没有", "暂无", " 无活动限制。 "]) {
    assert.equal(
      generatePlan(draft({ limitations, age: 75, weightKg: 95 })).mode,
      "training",
    );
  }
  for (const contradictory of [
    { age: 16, adult: true },
    { age: 35, adult: false },
  ]) {
    assert.throws(() => generatePlan(draft(contradictory)), /不一致/);
  }
});
test("确认事件绑定排课 V1，旧日志保留原处方，未知版本及外部处方不能改动课堂", () => {
  const command = {
    type: "confirmPlan",
    draft: draft(),
    rulesVersion: 1,
    items: [{ exerciseId: "unknown", sets: 100 }],
  };
  assert.throws(() => makeEvent(command), /规则已更新/);
  const event = {
    id: "v1-confirm",
    at: monday + "T12:00:00Z",
    localDay: monday,
    planRulesVersion: 1,
    command,
  };
  const plan = replay([event]).plan;
  assert.deepEqual(
    [plan.rulesVersion, plan.startDate, plan.endDate, plan.days.length],
    [1, monday, "2026-06-28", 8],
  );
  assert.deepEqual(
    plan.days[0].items.map((i) => [
      i.exerciseId,
      i.kind,
      i.minutes,
      i.sets,
      i.reps,
      i.restSeconds,
    ]),
    [
      ["walk", "warmup", 15, 1, null, 0],
      ["chest-press", "trial", 3, 1, [1, 5], 60],
      ["chest-press", "work", 6, 2, [8, 10], 90],
    ],
  );
  const original = structuredClone(event);
  delete original.planRulesVersion;
  delete original.command.rulesVersion;
  assert.deepEqual(replay([original]).plan, plan);
  assert.throws(() => replay([{ ...event, planRulesVersion: 99 }]), /不支持/);
});
test("两页并行编辑时过期的保存和确认不能覆盖，在原确认之后迟到的写入同样拒绝", () => {
  const ctx = timeline();
  assert.equal(ctx.state.onboardingRevision, null);
  ctx.put({
    type: "saveOnboarding",
    draft: draft({ name: "甲" }),
    expectedDraftRevision: null,
  });
  const first = ctx.state.onboardingRevision;
  assert.equal(first, ctx.events[0].id);
  for (const type of ["saveOnboarding", "confirmPlan"]) {
    assert.throws(
      () =>
        ctx.put({
          type,
          draft: draft({ name: "乙" }),
          expectedDraftRevision: null,
        }),
      /其他页面/,
    );
  }
  ctx.put({
    type: "saveOnboarding",
    draft: draft({ name: "更新" }),
    expectedDraftRevision: first,
  });
  const second = ctx.state.onboardingRevision;
  assert.notEqual(first, second);
  assert.throws(
    () =>
      ctx.put({
        type: "confirmPlan",
        draft: draft({ name: "乙" }),
        expectedDraftRevision: first,
      }),
    /其他页面/,
  );
  ctx.put({
    type: "confirmPlan",
    draft: ctx.state.onboarding,
    expectedDraftRevision: second,
  });
  assert.equal(ctx.state.onboardingRevision, null);
  assert.equal(ctx.state.plan.input.name, "更新");
  assert.throws(
    () =>
      ctx.put({
        type: "saveOnboarding",
        draft: draft({ name: "乙" }),
        expectedDraftRevision: second,
      }),
    /其他页面/,
  );
  assert.deepEqual(replay(ctx.events), ctx.state);
});
test("计划按真实场地出课。只走路用一句热身，只机器直接试做，不确认就留待补充", () => {
  for (const equipment of [["none"], ["unknown"], []]) {
    const p = cycleDraftOverview(
      draft({
        equipment,
        customEquipment: equipment.length ? [] : ["未审核的划船机"],
      }),
    );
    assert.equal(p.canConfirm, false);
    assert.match(p.pending.join(" "), /走道/);
  }
  const walk = generatePlan(draft({ equipment: ["walk"], minutes: 9 })).days[0];
  assert.deepEqual(
    walk.items.map((i) => [i.kind, i.exerciseId, i.minutes, i.note]),
    [["warmup", "walk", 9, "轻松走 9 分钟热身。"]],
  );
  const longWalk = generatePlan(draft({ equipment: ["walk"], minutes: 60 }))
    .days[0];
  assert.equal(longWalk.minutes, 15);
  const press = generatePlan(draft({ equipment: ["chest-press"], minutes: 10 }))
    .days[0];
  assert.deepEqual(
    press.items.map((i) => i.kind),
    ["trial", "work"],
  );
  assert.ok(press.items.every((i) => i.exerciseId === "chest-press"));
  assert.throws(
    () => generatePlan(draft({ equipment: ["chest-press"], minutes: 4 })),
    /6 分钟/,
  );
});
test("周期、频次与星期驱动日历，目标与运动偏好影响课程组合，不指定重量", () => {
  const opts = {
    startDate: "2028-02-28",
    weeks: 2,
    frequency: 3,
    days: [5, 1, 3],
  };
  const strength = generatePlan(draft(opts));
  const cardio = generatePlan(
    draft({ ...opts, trainingPreference: "cardio", timeSlot: "evening" }),
  );
  assert.deepEqual(
    strength.days.map((s) => s.date),
    [
      "2028-02-28",
      "2028-03-01",
      "2028-03-03",
      "2028-03-06",
      "2028-03-08",
      "2028-03-10",
    ],
  );
  assert.equal(strength.endDate, "2028-03-12");
  assert.equal(
    strength.days.filter((s) => s.items.some((i) => i.kind === "work")).length,
    4,
  );
  assert.equal(
    cardio.days.filter((s) => s.items.some((i) => i.kind === "work")).length,
    2,
  );
  assert.equal(cardio.input.timeSlot, "evening");
  for (const lesson of [...strength.days, ...cardio.days]) {
    assert.ok(lesson.minutes <= lesson.budgetMinutes);
    assert.equal(
      lesson.minutes,
      lesson.items.reduce((sum, i) => sum + i.minutes, 0),
    );
    assert.ok(lesson.items.every((i) => !("load" in i)));
  }
  const noWalk = generatePlan(
    draft({
      equipment: ["chest-press"],
      frequency: 3,
      days: [1, 2, 3],
      weeks: 1,
    }),
  );
  assert.deepEqual(
    noWalk.days.map((i) => i.date),
    ["2026-06-01", "2026-06-03"],
  );
});
test("开课读取当次快照，只允许计划日与已确认动作，纯热身可以直接结束", () => {
  const ctx = timeline();
  ctx.put({
    type: "confirmPlan",
    draft: draft({ equipment: ["walk"], minutes: 9 }),
  });
  const mondayPlan = ctx.state.plan.id;
  assert.throws(
    () =>
      ctx.put({
        type: "start",
        sessionId: "old-view",
        day: monday,
        expectedPlanId: "old",
      }),
    /已经更新/,
  );
  assert.throws(
    () =>
      ctx.put(
        { type: "start", sessionId: "wrong", day: "2026-06-02" },
        "2026-06-02",
      ),
    /没有可开始/,
  );
  ctx.put({ type: "start", sessionId: "lesson", day: monday });
  const s = ctx.state.sessions[0];
  assert.equal(s.planId, mondayPlan);
  assert.equal(s.workGoal, 0);
  assert.equal(getNextStep(s).targetMinutes, 9);
  assert.throws(
    () => ctx.put({ type: "station", sessionId: "lesson", station: gym }),
    /没有安排/,
  );
  ctx.put({ type: "completeWalkWarmup", sessionId: "lesson", minutes: 7 });
  assert.equal(getNextStep(ctx.state.sessions[0]).phase, "finish");
  ctx.put({ type: "finish", sessionId: "lesson" });
  assert.throws(
    () =>
      ctx.put({
        type: "start",
        sessionId: "again",
        day: monday,
        expectedPlanId: mondayPlan,
      }),
    /已经结束/,
  );
  assert.deepEqual(ctx.state.sessions[0].sets, []);
  const changes = draftForEditing(ctx.state, monday);
  ctx.put({
    type: "confirmPlan",
    draft: { ...changes, equipment: ["chest-press"] },
  });
  assert.equal(ctx.state.planHistory[0].id, mondayPlan);
  assert.equal(ctx.state.sessions[0].plannedDay.items[0].kind, "warmup");
});
test("缩时和降量同步调整逐项时长与会话，改期可串联并跨周，目标冲突不覆盖", () => {
  const ctx = timeline();
  ctx.put({
    type: "confirmPlan",
    draft: draft({ weeks: 1, days: [1, 4], frequency: 2 }),
  });
  assert.throws(
    () =>
      ctx.put({
        type: "reschedule",
        day: monday,
        reason: "time",
        toDay: "2026-06-04",
      }),
    /已有/,
  );
  ctx.put({
    type: "reschedule",
    day: monday,
    reason: "time",
    toDay: "2026-06-06",
  });
  ctx.put({
    type: "reschedule",
    day: "2026-06-06",
    reason: "time",
    toDay: "2026-06-09",
  });
  assert.equal(plannedDayFor(ctx.state, monday), null);
  assert.equal(plannedDayFor(ctx.state, "2026-06-06"), null);
  assert.equal(plannedDayFor(ctx.state, "2026-06-09").originalDate, monday);
  ctx.put(
    { type: "reschedule", day: "2026-06-09", reason: "time" },
    "2026-06-09",
  );
  const adjusted = effectivePlannedDay(ctx.state, "2026-06-09");
  assert.equal(adjusted.budgetMinutes, 15);
  assert.equal(adjusted.items.find((i) => i.kind === "work").sets, 1);
  assert.ok(adjusted.minutes <= 15);
  ctx.put(
    { type: "start", sessionId: "moved", day: "2026-06-09" },
    "2026-06-09",
  );
  assert.deepEqual(ctx.state.sessions[0].plannedDay, adjusted);
  assert.equal(
    walkWarmupTarget(ctx.state.sessions[0], ctx.state),
    adjusted.items[0].minutes,
  );
  const swapped = timeline();
  swapped.put({ type: "confirmPlan", draft: draft({ weeks: 1 }) });
  swapped.put({ type: "start", sessionId: "unstarted", day: monday });
  swapped.put({
    type: "reschedule",
    day: "2026-06-04",
    reason: "time",
    toDay: "2026-06-05",
  });
  swapped.put({
    type: "reschedule",
    day: monday,
    reason: "time",
    toDay: "2026-06-04",
  });
  assert.equal(
    effectivePlannedDay(swapped.state, "2026-06-04").originalDate,
    monday,
  );
  assert.equal(
    effectivePlannedDay(swapped.state, "2026-06-04").budgetMinutes,
    30,
  );
  swapped.put(
    { type: "start", sessionId: "on-new-date", day: "2026-06-04" },
    "2026-06-04",
  );
  swapped.put(
    { type: "completeWalkWarmup", sessionId: "on-new-date", minutes: 5 },
    "2026-06-04",
  );
  assert.throws(
    () =>
      swapped.put({
        type: "reschedule",
        day: "2026-06-04",
        reason: "time",
        toDay: "2026-06-07",
      }),
    /已有实绩/,
  );
});
test("草稿与确认版本分离，续订、并发页面及原有本地历史均可恢复", () => {
  const ctx = timeline();
  ctx.put({
    type: "profile",
    name: "旧称呼",
    goal: "散步",
    days: [1],
    minutes: 25,
  });
  ctx.put({ type: "start", sessionId: "legacy", day: monday });
  ctx.put({ type: "finish", sessionId: "legacy" });
  assert.equal(ctx.state.sessions[0].plannedDay, undefined);
  assert.equal(draftForEditing(ctx.state, monday).name, "旧称呼");
  const d = draft({ weeks: 1, name: "小林" });
  ctx.put({ type: "confirmPlan", draft: d });
  const confirmed = ctx.state.plan;
  const edit = draftForEditing(ctx.state, monday);
  ctx.put({
    type: "saveOnboarding",
    draft: { ...edit, step: 3, name: "进行中" },
  });
  assert.equal(ctx.state.profile.name, "小林");
  assert.equal(ctx.state.plan, confirmed);
  assert.equal(draftForEditing(ctx.state, monday).step, 3);
  ctx.put({ type: "confirmPlan", draft: { ...edit, weeks: 2 } });
  assert.throws(
    () => ctx.put({ type: "saveOnboarding", draft: edit }),
    /其他页面/,
  );
  assert.deepEqual(replay(ctx.events), ctx.state);
  const renewed = draftForEditing(ctx.state, "2026-09-01");
  assert.equal(renewed.startDate, "2026-09-01");
  assert.equal(renewed.basedOnPlanId, ctx.state.plan.id);
});
test("关闭后从 IndexedDB 继续原步骤，最终确认时档案与具体计划一次落盘", async () => {
  const day = localDate();
  const newDraft = { ...draft(), wizardVersion: 4, step: 2, startDate: day };
  await dispatch({ type: "saveOnboarding", draft: newDraft }, "planning-draft");
  let read = await loadCoach();
  assert.equal(read.onboarding.step, 2);
  assert.equal(read.plan, null);
  await dispatch(
    {
      type: "confirmScheme",
      draft: { ...newDraft, step: 3 },
      expectedDraftRevision: read.onboardingRevision,
    },
    "planning-scheme",
  );
  read = await loadCoach();
  assert.equal(read.onboarding.schemeConfirmation.revision, "planning-scheme");
  assert.equal(read.plan, null);
  const rows = resolveSchemeEquipment(read.onboarding, day).days;
  await dispatch(
    {
      type: "confirmPlan",
      draft: {
        ...read.onboarding,
        sessionChoices: Object.fromEntries(
          rows.map((s) => [s.date, s.machineOptions[0]]),
        ),
        sessionReadiness: Object.fromEntries(
          rows.map((s) => [
            s.date,
            { equipmentId: s.machineOptions[0], status: "ready" },
          ]),
        ),
      },
      expectedDraftRevision: read.onboardingRevision,
    },
    "planning-final",
  );
  read = await loadCoach();
  assert.equal(read.plan.id, "planning-final");
  assert.equal(read.onboarding, null);
  assert.equal(read.plan.days.length, 8);
  assert.equal(read.profile.goal, newDraft.goal);
});

test("V2 草案只列可用时段，成年、限制、星期或分钟未确定时可以离场保存再补", () => {
  const ctx = timeline();
  const d = draft({
    step: 4,
    visitStage: "equipment",
    weeks: 2,
    frequency: 2,
    days: [1],
    minutes: null,
    goalStatus: "undecided",
    goal: "先熟悉环境",
    goalStatement: "希望能坚持去",
    adult: null,
    health: "",
    limitationsStatus: "unsure",
    equipment: ["unknown"],
    timeSlot: "evening",
    concerns: "怕不会调座椅",
    movementDifficulty: "上下楼很慢",
    waistCm: 84,
    machineExperience: "new",
    experience: "regular",
    goalDate: "2026-07-01",
  });
  ctx.put({ type: "saveOnboarding", draft: d });
  assert.deepEqual(
    draftForEditing(replay(ctx.events), monday),
    resumeOnboardingDraft(d),
  );
  assert.equal(dayPlan(ctx.state, monday).canStart, false);
  assert.throws(() =>
    ctx.put({ type: "start", sessionId: "early", day: monday }),
  );
  const outline = cycleDraftOverview(d);
  assert.equal(outline.canConfirm, false);
  assert.deepEqual(outline.slots, [
    { date: "2026-06-01", week: 1 },
    { date: "2026-06-08", week: 2 },
  ]);
  assert.ok(outline.slots.every((slot) => !("items" in slot)));
  assert.equal(outline.minutes, null);
  assert.equal(outline.timeSlot, "evening");
  assert.equal(outline.goal, d.goalStatement);
  assert.match(outline.pending.join(" "), /成年/);
  assert.match(outline.pending.join(" "), /临时目标/);
  assert.match(outline.pending.join(" "), /活动限制/);
  assert.deepEqual(cycleDraftOverview({ ...d, startDate: "" }).slots, []);
  assert.equal(checkOnboardingStep({ ...d, startDate: "", days: [] }, 4), null);
  assert.match(checkOnboardingStep({ ...d, waistCm: 0 }, 1), /腰围/);
  assert.throws(() => ctx.put({ type: "confirmPlan", draft: d }));
  assert.equal(ctx.state.profile, null);
  assert.equal(ctx.state.plan, null);
});

test("只把本人确认会用的机器安排进课，训练习惯和体测不能替代具体机器的操作确认", () => {
  for (const machineReadiness of ["unknown", "needs-help"]) {
    const info = draft({
      machineReadiness,
      machineExperience: "independent",
      experience: "regular",
      waistCm: 80,
    });
    const p = generatePlan(info);
    assert.equal(p.rulesVersion, 2);
    assert.equal(p.input.machineReadiness, machineReadiness);
    assert.ok(
      p.days.every((day) => day.items.every((i) => i.exerciseId === "walk")),
    );
    assert.throws(
      () => generatePlan({ ...info, equipment: ["chest-press"] }),
      /演示/,
    );
  }
  const full = draft({
    goal: "",
    goalStatement: "希望可以轻松走到家",
    goalStatus: "temporary-confirmed",
    goalDate: "",
    machineReadiness: "ready",
    concerns: "担心调座椅",
  });
  assert.equal(generatePlan(full).goal, full.goalStatement);
  assert.throws(
    () => generatePlan({ ...full, goalStatus: "undecided" }),
    /临时目标/,
  );
  for (const experience of ["unspecified", "new", "regular"]) {
    assert.deepEqual(
      generatePlan({ ...full, experience }).days,
      generatePlan(full).days,
    );
  }
  const ctx = timeline();
  ctx.put({ type: "confirmPlan", draft: full });
  assert.equal(ctx.events[0].planRulesVersion, 2);
  assert.deepEqual(replay(ctx.events).plan, ctx.state.plan);
});

test("用户明确首访想先步行时只改第一课，没走道就等到馆核对，顾虑原话会保留", () => {
  const regular = draft({ concerns: "怕调椅子，会耽误别人" });
  const usual = generatePlan(regular);
  assert.ok(usual.days[0].items.some((i) => i.exerciseId === "chest-press"));
  const first = generatePlan({ ...regular, walkFirstVisit: true });
  assert.equal(first.input.concerns, regular.concerns);
  assert.deepEqual(
    first.days[0].items.map((i) => [i.exerciseId, i.kind, i.minutes]),
    [["walk", "warmup", 15]],
  );
  assert.deepEqual(first.days.slice(1), usual.days.slice(1));
  assert.equal(
    generatePlan({ ...regular, walkFirstVisit: true, minutes: 9 }).days[0]
      .minutes,
    9,
  );
  const missing = {
    ...regular,
    walkFirstVisit: true,
    equipment: ["chest-press"],
  };
  assert.match(cycleDraftOverview(missing).pending.join(" "), /首课偏好/);
  assert.throws(() => generatePlan(missing));
});

test("旧 V1 已确认的课程按原样重放；编辑旧档保留历史，重新询问机型操作能力", () => {
  const old = draft();
  for (const field of [
    "waistCm",
    "concerns",
    "walkFirstVisit",
    "goalStatement",
    "goalDate",
    "goalStatus",
    "limitationsStatus",
    "machineReadiness",
    "machineExperience",
    "movementDifficulty",
    "visitStage",
  ])
    delete old[field];
  const oldEvent = {
    id: "old-confirm",
    at: monday + "T12:00:00Z",
    localDay: monday,
    command: { type: "confirmPlan", draft: old },
  };
  const state = replay([oldEvent]);
  assert.equal(state.plan.rulesVersion, 1);
  assert.ok(
    state.plan.days[0].items.some((i) => i.exerciseId === "chest-press"),
  );
  assert.equal(state.plan.input.machineReadiness, undefined);
  const editable = draftForEditing(state, monday);
  assert.equal(editable.machineReadiness, "unknown");
  assert.equal(editable.goalStatus, "stated");
  assert.equal(editable.waistCm, null);
  assert.equal(editable.visitStage, "equipment");
  assert.equal(editable.limitationsStatus, "");
  assert.equal(state.plan.input.machineReadiness, undefined);
  const partial = { ...old, step: 3, goalFocus: "habit", equipment: [] };
  const saved = replay([
    { ...oldEvent, command: { type: "saveOnboarding", draft: partial } },
  ]);
  const resumed = draftForEditing(saved, monday);
  assert.equal(resumed.visitStage, "outline");
  assert.equal(resumed.goalStatus, "undecided");
  assert.throws(() => generatePlan({ ...old, minutes: null }, "v1", 1), /分钟/);
});
