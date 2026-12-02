import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEvent, emptyState, makeEvent, replay } from "../src/coach.ts";
import { activities, equipmentCatalog } from "../src/knowledge.ts";
import { releasePlannedProgression } from "../src/trainingScheme.ts";
import {
  adaptPlannedDay,
  buildTrainingScheme,
  schemeCourseMix,
  plannedCourseMix,
  courseMixText,
  checkOnboardingStep,
  confirmSchemeDraft,
  createOnboardingDraft,
  draftForEditing,
  generatePlan as generateVersionedPlan,
  isSchemeConfirmed,
  lessonForStation,
  lessonForActualLoad,
  plannedDayFor,
  reconcileSchemeDraft,
  resolvePendingPlanSlots,
  resolveSchemeEquipment,
  resumeOnboardingDraft,
} from "../src/planning.ts";

const monday = "2026-06-01";
const generatePlan = (draft, id = "preview", version = 3, asOf) =>
  generateVersionedPlan(draft, id, version, asOf);
const ready = Object.fromEntries(
  Object.keys(equipmentCatalog).map((key) => [key, "ready"]),
);
function input(extra = {}) {
  return {
    ...createOnboardingDraft(monday),
    wizardVersion: 3,
    name: "小言",
    adult: true,
    health: "ready",
    limitationsStatus: "none",
    goalFocus: "strength",
    goal: "想自己学会力量练习",
    goalStatus: "stated",
    minutes: 25,
    days: [1, 3, 5],
    weeks: 4,
    frequency: 3,
    siteReadiness: ready,
    ...extra,
  };
}
// 模拟先第三步确认，再在第四步手动填写本方案现场答案。
const confirm = (d) => ({
  ...confirmSchemeDraft(d, "approval", monday),
  siteReadiness: d.siteReadiness,
  sessionAlternatives: d.sessionAlternatives,
});
const planFor = (d) => generatePlan(confirm(d), "plan-3", 3);
const work = (day) => day.items.find((i) => i.kind === "work");
const timed = (day) => day.items.find((i) => i.kind === "walk");

test("课型按一堂主练计一次；有氧与力量偏好能改变各目标的真实周期构成，场地暂缺与热身不重复计课", () => {
  for (const goalFocus of [
    "familiarize",
    "habit",
    "fat-loss",
    "muscle",
    "strength",
    "endurance",
    "custom",
  ]) {
    const mix = (pref) =>
      schemeCourseMix(
        buildTrainingScheme(
          input({ goalFocus, trainingPreference: pref, weeks: 12 }),
        ).slots,
      );
    const cardio = mix("cardio"),
      balanced = mix("balanced"),
      strength = mix("strength");
    assert.ok(cardio.aerobic >= balanced.aerobic, goalFocus);
    assert.ok(cardio.aerobic > strength.aerobic, goalFocus);
    assert.ok(strength.strength >= balanced.strength, goalFocus);
    assert.equal(cardio.aerobic + cardio.strength + cardio.familiarity, 36);
  }
  const solution = planFor(
    input({ siteReadiness: { walk: "ready", "chest-press": "ready" } }),
  );
  assert.ok(solution.pendingSlots.length > 0);
  assert.ok(solution.days[0].items.some((i) => i.kind === "warmup"));
  assert.deepEqual(plannedCourseMix(solution.days), {
    aerobic: 0,
    strength: 4,
    familiarity: 0,
  });
  const walk = planFor(
    input({
      goalFocus: "strength",
      siteReadiness: { walk: "ready" },
      sessionAlternatives: { [monday]: "walk" },
    }),
  );
  assert.deepEqual(plannedCourseMix(walk.days), {
    aerobic: 0,
    strength: 0,
    familiarity: 1,
  });
  assert.match(courseMixText(plannedCourseMix(walk.days)), /熟悉场地 1 堂/);
});

test("周中才到馆核对最近尚可训练的课，过去的日期不追补课程；待核日不能接收另一堂改期", () => {
  const raw = input({ siteReadiness: { "leg-press": "ready" } });
  const draft = confirm(raw);
  const asOf = "2026-06-03";
  const details = resolveSchemeEquipment(draft, asOf);
  assert.equal(details.firstDate, asOf);
  assert.equal(details.canFinalize, true);
  const plan = generatePlan(draft, "midweek", 3, asOf);
  assert.equal(plan.days[0].date, asOf);
  assert.equal(plan.pendingSlots.find((s) => s.date === monday).closed, true);
  assert.match(plan.summary, /已过/);
  assert.throws(
    () => resolvePendingPlanSlots(plan, draft, asOf, "too-late", false, monday),
    /范围|已经处理/,
  );
  assert.throws(
    () => confirmSchemeDraft({ ...raw, planMode: "single" }, "late", asOf),
    /已结束/,
  );
  const ctx = fixtureEvents();
  ctx.put({ type: "confirmScheme", draft: raw }, monday);
  ctx.put(
    {
      type: "confirmPlan",
      draft: { ...ctx.state.onboarding, siteReadiness: raw.siteReadiness },
    },
    asOf,
  );
  assert.deepEqual(ctx.state.plan.days, plan.days);
  assert.deepEqual(replay(ctx.events).plan, ctx.state.plan);
  assert.throws(
    () =>
      ctx.put(
        { type: "reschedule", day: asOf, reason: "time", toDay: "2026-06-05" },
        asOf,
      ),
    /已有|待核/,
  );
});

test("纯有氧以两次真实计时与恢复解锁最多两分钟；换跑步机、实际少走或回访尚未来到均不放量", () => {
  const plan = planFor(
    input({
      goalFocus: "endurance",
      intensityPreference: "moderate",
      frequency: 2,
      days: [1, 4],
      weeks: 4,
    }),
  );
  const lesson = plan.days.find((s) => s.progression?.extraMinutes);
  const baseline = timed(lesson).minutes;
  const station = {
    id: "gentle-route",
    exerciseId: "walk",
    kind: "cardio",
    unit: "none",
    setting: "平地走道",
    label: "东侧走道",
  };
  const record = (day, recovered) => ({
    id: day,
    day,
    station,
    status: "finished",
    mode: "normal",
    recovery: { day: recovered, feeling: "good" },
    sets: [
      {
        phase: "work",
        minutes: baseline,
        load: null,
        reps: 0,
        feel: "steady",
        pain: "none",
      },
    ],
  });
  const one = record(monday, "2026-06-02"),
    two = record("2026-06-04", "2026-06-05");
  const validate = (b) =>
    releasePlannedProgression(
      lesson,
      { ...emptyState(), sessions: [one, b] },
      lesson.date,
    );
  const increased = validate(two);
  assert.equal(timed(increased).minutes, baseline + 2);
  assert.equal(
    timed(lessonForStation(increased, { ...station, id: "different-route" }))
      .minutes,
    baseline,
  );
  assert.equal(
    timed(
      validate({ ...two, sets: [{ ...two.sets[0], minutes: baseline - 1 }] }),
    ).minutes,
    baseline,
  );
  assert.equal(
    timed(
      validate({ ...two, recovery: { day: "2027-01-01", feeling: "good" } }),
    ).minutes,
    baseline,
  );
});
test("只按本人完成的周期回顾提出改频次，保留原话和旧课；自报停练后取新基线，未记录不会被当作停练", () => {
  const old = planFor(
    input({
      machineExperience: "independent",
      intensityPreference: "challenging",
      experience: "regular",
    }),
  );
  const review = {
    planId: old.id,
    revision: "review",
    day: old.endDate,
    frequency: "too-often",
    progress: "same",
    adjustment: "希望周末改到工作日",
  };
  const state = {
    ...emptyState(),
    plan: old,
    cycleReviews: { [old.id]: review },
  };
  const before = structuredClone(old);
  const next = draftForEditing(state, "2026-07-01");
  assert.equal(next.renewal.review.adjustment, review.adjustment);
  assert.equal(next.renewal.suggestedFrequency, 2);
  assert.equal(next.renewal.lastActivityDay, null);
  assert.equal(next.experience, "regular");
  assert.equal(next.frequency, 3);
  assert.equal(next.siteReadiness, undefined);
  const fewer = { ...next, frequency: 2, days: [1, 3] };
  assert.equal(buildTrainingScheme(fewer).slots.length, 8);
  const again = { ...fewer, wizardVersion: 3, experience: "returning" };
  const onsite = {
    ...confirmSchemeDraft(again, "renewed", "2026-07-01"),
    siteReadiness: ready,
  };
  const refreshed = generatePlan(onsite, "new", 3);
  assert.equal(work(refreshed.days[0]).sets, 1);
  assert.deepEqual(work(refreshed.days[0]).reps, [6, 8]);
  assert.equal(
    refreshed.days.find((s) => s.progression?.extraReps).progression.sinceDay,
    again.startDate,
  );
  assert.equal(
    timed(
      planFor(
        input({
          goalFocus: "endurance",
          experience: "returning",
          intensityPreference: "challenging",
        }),
      ).days[0],
    ).minutes,
    8,
  );
  assert.deepEqual(old, before);
  assert.equal(
    draftForEditing({ ...emptyState(), plan: old }, "2026-07-01").renewal
      .suggestedFrequency,
    null,
  );
  assert.equal(draftForEditing(state, "2026-06-03").renewal, undefined);
});
function fixtureEvents() {
  let state = emptyState();
  const events = [];
  const put = (command, day = monday) => {
    const event = makeEvent(
      command,
      "e" + (events.length + 1),
      new Date(day + "T12:00:00"),
    );
    if (command.type === "confirmPlan") event.planRulesVersion = 3;
    state = applyEvent(state, event);
    events.push(event);
    return state;
  };
  return {
    put,
    events,
    get state() {
      return state;
    },
  };
}

test("方案先于现场：地点未知或器材完全不同时，第三步产生完全一致的日程及训练意图", () => {
  const a = input({
    siteReadiness: undefined,
    equipment: [],
    machineReadiness: "unknown",
    sessionAlternatives: undefined,
  });
  const b = {
    ...a,
    siteReadiness: ready,
    equipment: ["none"],
    machineReadiness: "needs-help",
    sessionAlternatives: { [monday]: "walk" },
  };
  assert.deepEqual(buildTrainingScheme(a), buildTrainingScheme(b));
  assert.equal(buildTrainingScheme(a).slots.length, 12);
  assert.equal(buildTrainingScheme(a).canConfirm, true);
  assert.ok(
    buildTrainingScheme(a).slots.every((s) => !Object.hasOwn(s, "items")),
  );
  assert.throws(() => generatePlan(b), /先确认/);
  const waiting = confirm(a);
  assert.equal(isSchemeConfirmed(waiting), true);
  assert.equal(resolveSchemeEquipment(waiting).canFinalize, false);
  assert.throws(() => generatePlan(waiting), /第一堂/);
  const due = resolveSchemeEquipment(waiting).days[0];
  assert.equal(due.primary, "chest-press");
  assert.ok(due.alternatives.includes("wall-pushup"));
  assert.equal(due.chosen, null);
  assert.equal(
    resolveSchemeEquipment({
      ...waiting,
      siteReadiness: { "chest-press": "found" },
    }).days[0].reason,
    "已找到，操作待本人确认。",
  );
});

test("方案同意绑定输入与实际确认事件：修改方案撤销同意，现场回答可保留，离线重放不生成虚假同意", () => {
  const ctx = fixtureEvents(),
    raw = input();
  const counterfeit = confirm(raw);
  ctx.put({ type: "saveOnboarding", draft: counterfeit });
  assert.equal(ctx.state.onboarding.schemeConfirmation, undefined);
  assert.throws(
    () => ctx.put({ type: "confirmPlan", draft: counterfeit }),
    /先确认/,
  );
  ctx.put({
    type: "confirmScheme",
    draft: raw,
    expectedDraftRevision: ctx.state.onboardingRevision,
  });
  const stamped = ctx.state.onboarding;
  assert.equal(stamped.step, 4);
  assert.equal(stamped.siteReadiness, undefined);
  assert.equal(stamped.sessionAlternatives, undefined);
  assert.deepEqual(replay(ctx.events).onboarding, stamped);
  const firstDate = buildTrainingScheme(stamped).slots[0].date;
  const found = reconcileSchemeDraft(stamped, {
    ...stamped,
    siteReadiness: { wall: "ready" },
    sessionAlternatives: { [firstDate]: "wall-pushup" },
  });
  assert.equal(isSchemeConfirmed(found), true);
  for (const diff of [
    { goalStatement: "还想和家人爬楼" },
    { goalDate: "2027-01-01" },
    { minutes: 35 },
    { adult: false },
    { intensityPreference: "moderate" },
    { days: [2, 3, 4] },
  ]) {
    const edited = reconcileSchemeDraft(found, { ...found, ...diff });
    assert.equal(edited.schemeConfirmation, undefined);
    assert.equal(edited.sessionAlternatives, undefined);
    assert.equal(edited.step, 3);
  }
  const confirmed = ctx.put({
    type: "confirmPlan",
    draft: found,
    expectedDraftRevision: ctx.state.onboardingRevision,
  }).plan;
  assert.equal(confirmed.rulesVersion, 3);
  assert.equal(
    confirmed.input.schemeConfirmation.revision,
    stamped.schemeConfirmation.revision,
  );
  assert.deepEqual(replay(ctx.events).plan, confirmed);
});

test("单次直接用体验日；周期才要求星期；草案允许待补，未成年、健康状态或限制没确认均不生成训练", () => {
  const single = input({
    planMode: "single",
    weeks: 0,
    frequency: 0,
    days: [],
    goal: "",
    goalStatement: "体验一下腿部训练",
  });
  assert.equal(buildTrainingScheme(single).canConfirm, true);
  const plan = planFor(single);
  assert.equal(plan.startDate, plan.endDate);
  assert.deepEqual(
    plan.days.map((s) => s.date),
    [monday],
  );
  assert.equal(plan.goal, "体验一下腿部训练");
  assert.equal(isSchemeConfirmed(plan.input), true);
  for (const diff of [
    { adult: null, age: null },
    { adult: false, age: 15 },
    { health: "unwell" },
    { health: "unsure" },
    { limitationsStatus: "unsure" },
    { limitations: "医生让我暂时避免抗阻训练" },
  ]) {
    const d = confirm({ ...single, ...diff });
    assert.equal(resolveSchemeEquipment(d).canFinalize, false);
    assert.ok(resolveSchemeEquipment(d).safetyPending.length > 0);
    assert.throws(() => generatePlan(d));
  }
  const unfinished = input({
    startDate: "",
    minutes: null,
    goalStatus: "undecided",
    days: [],
  });
  assert.equal(checkOnboardingStep(unfinished, 2), null);
  assert.ok(buildTrainingScheme(unfinished).pending.length >= 3);
  assert.throws(() => confirm(unfinished));
  assert.notEqual(checkOnboardingStep({ ...single, minutes: 0 }, 2), null);
  assert.equal(resumeOnboardingDraft({ ...single, step: 4 }).step, 3);
});

test("目标改变有氧比重、动作轮换、次数和休息；偏好、可用时间和操作经验对起步剂量可解释", () => {
  const strength = planFor(
    input({
      intensityPreference: "moderate",
      machineExperience: "independent",
    }),
  );
  const muscle = planFor(
    input({
      goalFocus: "muscle",
      intensityPreference: "moderate",
      machineExperience: "independent",
    }),
  );
  assert.equal(work(strength.days[0]).exerciseId, "chest-press");
  assert.equal(work(muscle.days[0]).exerciseId, "leg-press");
  assert.deepEqual(work(strength.days[0]).reps, [6, 8]);
  assert.deepEqual(work(muscle.days[0]).reps, [8, 12]);
  assert.equal(work(strength.days[0]).restSeconds, 120);
  assert.ok(muscle.days.some((d) => work(d)?.exerciseId === "dumbbell-curl"));
  assert.equal(work(strength.days[0]).sets, 2);
  for (const diff of [
    { machineExperience: "new" },
    { intensityPreference: "gentle" },
    { minutes: 8 },
  ]) {
    const day = planFor(
      input({
        machineExperience: "independent",
        intensityPreference: "moderate",
        ...diff,
      }),
    ).days[0];
    assert.equal(work(day).sets, 1);
    assert.ok(day.minutes <= day.budgetMinutes);
  }
  const starting = planFor(input({ goalFocus: "endurance" })).days[0];
  const established = planFor(
    input({
      goalFocus: "endurance",
      experience: "regular",
      intensityPreference: "challenging",
    }),
  ).days[0];
  assert.ok(timed(starting).minutes < timed(established).minutes);
  assert.ok(
    buildTrainingScheme(input({ goalFocus: "fat-loss" })).slots.filter(
      (s) => s.focus === "aerobic",
    ).length >
      buildTrainingScheme(input()).slots.filter((s) => s.focus === "aerobic")
        .length,
  );
  const first = planFor(input({ goalFocus: "familiarize", minutes: 45 }))
    .days[0];
  assert.deepEqual(
    first.items.map((i) => [i.kind, i.minutes]),
    [["warmup", 15]],
  );
  assert.deepEqual(
    planFor(input({ walkFirstVisit: true, minutes: 9 })).days[0].items.map(
      (i) => [i.kind, i.minutes],
    ),
    [["warmup", 9]],
  );
  assert.equal(
    buildTrainingScheme(
      input({ goalFocus: "custom", trainingPreference: "strength" }),
    ).slots[0].focus,
    "push",
  );
  assert.deepEqual(
    planFor(input({ age: 62, sex: "female", waistCm: 90, weightKg: 90 })).days,
    planFor(input({ age: 26, sex: "male", weightKg: 69 })).days,
  );
});

test("每课明确选择现场替代；更改下一课只补该日，暂存、未来与历史的时间界限独立", () => {
  const raw = input({
    siteReadiness: {
      wall: "ready",
      "chest-press": "unavailable",
      "seated-row": "ready",
    },
  });
  const first = buildTrainingScheme(raw).slots[0];
  const approved = confirm(raw);
  assert.throws(() => generatePlan(approved), /第一堂/);
  approved.sessionAlternatives = { [first.date]: "wall-pushup" };
  const plan = generatePlan(approved, "p");
  assert.equal(work(plan.days[0]).exerciseId, "wall-pushup");
  assert.ok(plan.pendingSlots.some((s) => s.focus === "push"));
  const lower = plan.pendingSlots.find((s) => s.focus === "lower");
  const changed = {
    ...plan.input,
    siteReadiness: { chair: "ready" },
    sessionAlternatives: {
      ...plan.input.sessionAlternatives,
      [lower.date]: "chair-rise",
    },
  };
  const saved = resolvePendingPlanSlots(
    plan,
    changed,
    monday,
    "new-site",
    true,
    lower.date,
  );
  assert.equal(saved.siteRevision, "new-site");
  assert.deepEqual(saved.days, plan.days);
  assert.deepEqual(saved.pendingSlots, plan.pendingSlots);
  const attached = resolvePendingPlanSlots(
    saved,
    saved.input,
    monday,
    "attached",
    false,
    lower.date,
  );
  assert.equal(attached.id, plan.id);
  assert.equal(
    work(attached.days.find((d) => d.date === lower.date)).exerciseId,
    "chair-rise",
  );
  assert.equal(attached.pendingSlots.length, plan.pendingSlots.length - 1);
  assert.deepEqual(
    attached.days.filter((d) => d.date !== lower.date),
    plan.days,
  );
  assert.throws(
    () =>
      resolvePendingPlanSlots(
        attached,
        saved.input,
        monday,
        "duplicate",
        false,
        lower.date,
      ),
    /已经处理/,
  );
  assert.throws(
    () =>
      resolvePendingPlanSlots(
        saved,
        saved.input,
        "2026-06-30",
        "late",
        false,
        lower.date,
      ),
    /范围|没有/,
  );
  assert.throws(
    () =>
      resolvePendingPlanSlots(
        plan,
        confirm({ ...raw, minutes: 42 }),
        monday,
        "wrong",
      ),
    /版本/,
  );
});

test("八种动作覆盖、每课一个主练；无走道不补热身，计时替代缩时后仍保留现场与主练类型", () => {
  const observed = new Set();
  for (const goalFocus of [
    "strength",
    "muscle",
    "endurance",
    "familiarize",
    "fat-loss",
    "habit",
    "custom",
  ]) {
    const raw = input({ goalFocus });
    const base = confirm(raw);
    for (const slot of resolveSchemeEquipment(base).days) {
      for (const id of [slot.primary, ...slot.alternatives]) {
        const override = { ...base, sessionAlternatives: { [slot.date]: id } };
        const lesson = generatePlan(override).days.find(
          (d) => d.date === slot.date,
        );
        observed.add(id);
        assert.ok(lesson.minutes <= lesson.budgetMinutes);
        assert.equal(
          new Set(
            lesson.items
              .filter((i) => i.kind !== "warmup")
              .map((i) => i.exerciseId),
          ).size <= 1,
          true,
        );
        assert.ok(lesson.items.some((i) => i.exerciseId === id));
      }
    }
  }
  assert.deepEqual(
    [...observed].sort(),
    [
      "walk",
      "treadmill-walk",
      "chest-press",
      "leg-press",
      "seated-row",
      "wall-pushup",
      "chair-rise",
      "dumbbell-curl",
    ].sort(),
  );
  const onlyMachine = planFor(
    input({ siteReadiness: { "chest-press": "ready" } }),
  );
  assert.ok(
    onlyMachine.days.every((d) => !d.items.some((i) => i.kind === "warmup")),
  );
  const onTreadmill = planFor(
    input({
      goalFocus: "endurance",
      siteReadiness: { treadmill: "ready" },
      sessionAlternatives: { [monday]: "treadmill-walk" },
    }),
  ).days[0];
  const short = adaptPlannedDay(onTreadmill, 3, false);
  assert.deepEqual(
    short.items.map((i) => [i.exerciseId, i.kind, i.minutes]),
    [["treadmill-walk", "walk", 3]],
  );
  assert.ok(
    adaptPlannedDay(onTreadmill, 25, true).minutes < onTreadmill.minutes,
  );
});

test("实绩与次日恢复才能释放条件进阶；缺重量、换机、过紧、疼痛或没有反馈均保持基线", () => {
  const d = input({
    goalFocus: "strength",
    intensityPreference: "moderate",
    frequency: 1,
    days: [1],
    weeks: 9,
    siteReadiness: {
      "chest-press": "ready",
      "leg-press": "ready",
      "seated-row": "ready",
    },
  });
  const plan = planFor(d),
    lesson = plan.days
      .filter((s) => work(s)?.exerciseId === "chest-press")
      .at(-1);
  const target = work(lesson).reps[1];
  const station = {
    exerciseId: "chest-press",
    id: "a",
    kind: "machine",
    unit: "kg",
    label: "A",
    setting: "座椅3",
    direction: "resistance",
    increment: 2.5,
  };
  const set = (phase) => ({
    phase,
    reps: target,
    load: 10,
    feel: "steady",
    pain: "none",
  });
  const record = (id, day) => ({
    id,
    revision: id,
    day,
    station,
    status: "finished",
    mode: "normal",
    workGoal: 1,
    recovery: {
      day: day.slice(0, -1) + (Number(day.at(-1)) + 1),
      feeling: "good",
    },
    sets: [set("trial"), set("work")],
  });
  const a = record("a", "2026-06-01"),
    b = record("b", "2026-06-22");
  const state = { ...emptyState(), plan, sessions: [a, b] };
  const progressed = plannedDayFor(state, lesson.date);
  assert.equal(progressed.progression.applied, true);
  assert.equal(work(progressed).reps[1], target + 1);
  assert.equal(
    work(lessonForStation(progressed, { ...station, id: "b" })).reps[1],
    target,
  );
  assert.equal(work(lessonForStation(progressed, station)).reps[1], target + 1);
  assert.equal(work(lessonForActualLoad(progressed, 10)).reps[1], target + 1);
  assert.equal(work(lessonForActualLoad(progressed, 12.5)).reps[1], target);
  assert.equal(work(lessonForActualLoad(progressed, null)).reps[1], target);
  assert.equal(work(adaptPlannedDay(progressed, 8, true)).reps[1], target);
  for (const changed of [
    { ...b, station: { ...station, setting: "座椅5" } },
    {
      ...b,
      sets: [
        { ...set("trial"), station: { ...station, id: "other" } },
        { ...set("work"), station },
      ],
    },
    { ...b, recovery: undefined },
    { ...b, activityOnly: true, sets: [] },
    { ...b, recovery: { ...b.recovery, feeling: "sore" } },
    { ...b, sets: [set("trial"), { ...set("work"), pain: "sharp" }] },
    {
      ...b,
      sets: [set("trial"), { ...set("work"), load: null, loadUnknown: true }],
    },
    { ...b, sets: [set("trial"), { ...set("work"), feel: "hard" }] },
  ])
    assert.equal(
      work(plannedDayFor({ ...state, sessions: [a, changed] }, lesson.date))
        .reps[1],
      target,
    );
  const decision = JSON.stringify([
    "chest-press",
    a.id,
    a.revision,
    b.id,
    b.revision,
  ]);
  assert.equal(
    work(
      plannedDayFor(
        { ...state, decisions: { [decision]: "accept" } },
        lesson.date,
      ),
    ).reps[1],
    target,
  );
  assert.equal(
    work(plan.days.find((s) => s.date === lesson.date)).reps[1],
    target,
  );
});
