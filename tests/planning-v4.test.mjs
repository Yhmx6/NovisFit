import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyEvent,
  emptyState,
  getNextStep,
  makeEvent,
  replay,
} from "../src/coach.ts";
import { activities } from "../src/knowledge.ts";
import {
  adaptPlannedDay,
  buildTrainingScheme,
  confirmSchemeDraft,
  createOnboardingDraft,
  generatePlan,
  isSchemeConfirmed,
  plannedCourseMix,
  plannedDayFor,
  reconcileSchemeDraft,
  resolvePendingPlanSlots,
  resolveSchemeEquipment,
  replaceSessionActivity,
  sessionEquipmentOptions,
  schemeCourseMix,
  resumeOnboardingDraft,
  withEquipmentContext,
} from "../src/planning.ts";
const first = "2026-06-01";
const base = (extra = {}) => ({
  ...createOnboardingDraft(first),
  adult: true,
  health: "ready",
  limitationsStatus: "none",
  goal: "能独立练习",
  goalStatus: "stated",
  goalFocus: "strength",
  frequency: 3,
  days: [1, 3, 5],
  minutes: 25,
  weeks: 4,
  ...extra,
});
const approve = (d) => confirmSchemeDraft(d, "s4", first);
test("目标×偏好×星期矩阵：有氧或力量为主应占真实多数，兼顾力求均衡，连续抗阻课交替上下肢", () => {
  const weekOptions = [[1], [2, 4, 6], [1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6]];
  for (const goalFocus of [
    "habit",
    "familiarize",
    "fat-loss",
    "muscle",
    "strength",
    "endurance",
    "custom",
  ]) {
    for (const trainingPreference of ["cardio", "strength", "balanced"]) {
      for (const weeks of [1, 4, 12])
        for (const days of weekOptions) {
          const scheme = buildTrainingScheme(
            base({
              goalFocus,
              trainingPreference,
              weeks,
              days,
              frequency: days.length,
            }),
          );
          const mix = schemeCourseMix(scheme.slots),
            count = scheme.slots.length;
          if (count >= 3 && trainingPreference !== "balanced")
            assert.ok(
              (trainingPreference === "cardio" ? mix.aerobic : mix.strength) >
                count / 2,
              JSON.stringify({
                goalFocus,
                trainingPreference,
                weeks,
                days,
                mix,
              }),
            );
          if (trainingPreference === "balanced")
            assert.ok(Math.abs(mix.aerobic - mix.strength) <= 1);
          assert.equal(count, mix.aerobic + mix.strength + mix.familiarity);
          for (let i = 1; i < count; i++) {
            const a = scheme.slots[i - 1],
              b = scheme.slots[i];
            if (
              [a, b].every((s) =>
                ["push", "pull", "lower", "arms"].includes(s.focus),
              ) &&
              Date.parse(b.date) - Date.parse(a.date) === 86400000
            )
              assert.notEqual(a.focus === "lower", b.focus === "lower");
          }
        }
    }
  }
  const twelve = base({ goalFocus: "muscle", days: [2, 4, 6] });
  for (const [trainingPreference, result] of [
    ["cardio", [7, 5]],
    ["balanced", [6, 6]],
    ["strength", [3, 9]],
  ]) {
    const mix = schemeCourseMix(
      buildTrainingScheme({ ...twelve, trainingPreference }).slots,
    );
    assert.deepEqual([mix.aerobic, mix.strength], result);
  }
  const one = buildTrainingScheme(
    base({ planMode: "single", trainingPreference: "balanced" }),
  );
  assert.match(one.preferenceNote, /不足两堂/);
});

test("开课后被占只换原课目标的另一项，保留原改期、独立热身和实际剩余预算，已记试做不能串动作", () => {
  const ctx = history();
  ctx.put({
    type: "confirmScheme",
    draft: base({
      intensityPreference: "challenging",
      machineExperience: "independent",
    }),
  });
  ctx.put({
    type: "confirmPlan",
    draft: select(ctx.state.onboarding, first, "chest-press"),
  });
  const frozen = structuredClone(ctx.state.plan);
  ctx.put({ type: "start", day: first, sessionId: "busy" });
  const started = ctx.state.sessions.at(-1);
  assert.deepEqual(
    sessionEquipmentOptions(ctx.state, started).map((c) => c.id),
    ["pec-fly", "wall-pushup", "walk"],
  );
  const moved = {
    ...started,
    day: "2026-06-02",
    budgetMinutes: 13,
    mode: "light",
    walkWarmupMinutes: 4,
    plannedDay: { ...started.plannedDay, date: "2026-06-02" },
  };
  const next = replaceSessionActivity(ctx.state, moved, "pec-fly");
  assert.equal(next.originalDate, first);
  assert.equal(next.date, "2026-06-02");
  assert.equal(next.budgetMinutes, 9);
  assert.equal(next.items.find((i) => i.kind === "work").sets, 1);
  assert.equal(next.progression, undefined);
  assert.ok(next.items.every((i) => i.exerciseId === "pec-fly"));
  assert.deepEqual(ctx.state.plan, frozen);
  const walk = replaceSessionActivity(ctx.state, moved, "walk");
  assert.equal(walk.items[0].kind, "walk");
  assert.ok(walk.minutes + 4 <= 13);
  assert.throws(
    () => replaceSessionActivity(ctx.state, moved, "lat-pulldown"),
    /原课目标/,
  );
  assert.throws(
    () =>
      replaceSessionActivity(
        ctx.state,
        { ...moved, budgetMinutes: 8 },
        "pec-fly",
      ),
    /剩余时间/,
  );
  const recorded = { ...moved, sets: [{ phase: "trial", reps: 3, load: 7 }] };
  assert.deepEqual(sessionEquipmentOptions(ctx.state, recorded), []);
  assert.throws(
    () => replaceSessionActivity(ctx.state, recorded, "pec-fly"),
    /已有|已记录/,
  );
  assert.deepEqual(
    sessionEquipmentOptions(ctx.state, {
      ...started,
      planRulesVersion: undefined,
    }),
    [],
  );
});

test("两次实际骑行与次日恢复只给同车同设置加时；换阻力或没有设置保留原基线", () => {
  const ctx = history(),
    d = base({
      goalFocus: "endurance",
      intensityPreference: "moderate",
      frequency: 2,
      days: [1, 4],
      weeks: 3,
    });
  ctx.put({ type: "confirmScheme", draft: d });
  let selected = ctx.state.onboarding;
  const dates = ["2026-06-01", "2026-06-04", "2026-06-11"];
  for (const day of dates) selected = select(selected, day, "recumbent-bike");
  ctx.put({ type: "confirmPlan", draft: selected });
  const station = {
    id: "bike-7",
    label: "馆A 7号",
    kind: "cardio",
    exerciseId: "recumbent-bike",
    setting: "座位3 / 阻力2",
    unit: "none",
  };
  for (const [day, tomorrow] of [
    [dates[0], "2026-06-02"],
    [dates[1], "2026-06-05"],
  ]) {
    ctx.put({ type: "start", day, sessionId: day }, day);
    let s = ctx.state.sessions.at(-1);
    ctx.put(
      {
        type: "confirmExerciseStation",
        sessionId: day,
        station,
        confirmed: true,
        expectedRevision: s.revision,
      },
      day,
    );
    s = ctx.state.sessions.at(-1);
    const step = getNextStep(s);
    assert.match(step.title, /骑行/);
    ctx.put(
      {
        type: "set",
        sessionId: day,
        setId: "actual-" + day,
        phase: "work",
        minutes: step.targetMinutes,
        load: null,
        reps: 0,
        pain: "none",
        feel: "steady",
        expectedStationId: station.id,
        expectedRevision: s.revision,
      },
      day,
    );
    ctx.put({ type: "finish", sessionId: day }, day);
    ctx.put(
      { type: "recovery", sessionId: day, day: tomorrow, feeling: "good" },
      tomorrow,
    );
  }
  const original = ctx.state.plan.days.find((s) => s.date === dates[2]),
    baseline = original.items[0].minutes;
  const active = plannedDayFor(ctx.state, dates[2]);
  assert.equal(active.items[0].kind, "cardio");
  assert.equal(active.items[0].minutes, baseline + 2);
  assert.match(active.progression.note, /多骑/);
  assert.doesNotMatch(active.progression.note, /多走|步行/);
  const unknown = ctx.state.sessions.map((s) => ({
    ...s,
    station: { ...station, setting: "" },
    sets: s.sets.map((r) => ({ ...r, station: { ...station, setting: "" } })),
  }));
  assert.equal(
    plannedDayFor({ ...ctx.state, sessions: unknown }, dates[2]).items[0]
      .minutes,
    baseline,
  );
  ctx.put({ type: "start", day: dates[2], sessionId: "changed" }, dates[2]);
  let current = ctx.state.sessions.at(-1);
  ctx.put(
    {
      type: "confirmExerciseStation",
      sessionId: "changed",
      station: { ...station, setting: "座位3 / 阻力4" },
      confirmed: true,
      expectedRevision: current.revision,
    },
    dates[2],
  );
  current = ctx.state.sessions.at(-1);
  assert.equal(getNextStep(current).targetMinutes, baseline);
  assert.equal(current.plannedDay.progression.applied, undefined);
  assert.deepEqual(replay(ctx.events), ctx.state);
});
const choices = (d) => resolveSchemeEquipment(d).days;
function select(d, date, id, status = "ready") {
  return {
    ...d,
    sessionChoices: { ...d.sessionChoices, [date]: id },
    sessionReadiness: {
      ...d.sessionReadiness,
      [date]: { equipmentId: activities[id].equipmentId, status },
    },
  };
}
function history() {
  let state = emptyState();
  const events = [];
  return {
    get state() {
      return state;
    },
    events,
    put(command, day = first) {
      const event = makeEvent(
        command,
        "v4-" + (events.length + 1),
        new Date(day + "T12:00:00"),
      );
      state = applyEvent(state, event);
      events.push(event);
      return state;
    },
  };
}

test("每类给至少两种与当堂目标相关的固定器械，按现场逐日单选；自重和哑铃在备用区域", () => {
  const groups = {
    familiarity: ["recumbent-bike", "treadmill-walk"],
    aerobic: ["recumbent-bike", "treadmill-walk"],
    push: ["chest-press", "pec-fly"],
    pull: ["seated-row", "lat-pulldown"],
    arms: ["seated-row", "lat-pulldown"],
    lower: ["leg-press", "leg-extension"],
  };
  const observed = new Set();
  for (const goalFocus of [
    "habit",
    "familiarize",
    "endurance",
    "strength",
    "muscle",
    "fat-loss",
  ]) {
    const d = approve(base({ goalFocus }));
    for (const s of choices(d)) {
      observed.add(s.focus);
      assert.deepEqual(s.machineOptions, groups[s.focus]);
      assert.ok(s.choiceRequired);
      assert.equal(s.selected, null);
      assert.equal(s.chosen, null);
      assert.ok(s.candidates.every((x) => x.reason && x.timeFits));
      assert.deepEqual(
        s.candidates.slice(0, 2).map((c) => c.group),
        ["machine", "machine"],
      );
      assert.ok(
        !s.machineOptions.some((id) =>
          ["dumbbell-curl", "wall-pushup", "chair-rise", "walk"].includes(id),
        ),
      );
    }
  }
  assert.deepEqual([...observed].sort(), Object.keys(groups).sort());
  const raw = base(),
    approved = approve(raw);
  assert.equal(approved.wizardVersion, 4);
  assert.equal(approved.schemeConfirmation.version, 2);
  const asIfFound = {
    ...approved,
    siteReadiness: { "chest-press": "ready" },
    sessionReadiness: {
      [first]: { equipmentId: "chest-press", status: "ready" },
    },
  };
  assert.equal(choices(asIfFound)[0].chosen, null);
  assert.throws(() => generatePlan(asIfFound), /第一堂/);
  for (const status of ["found", "needs-help", "unknown", "unavailable"])
    assert.equal(
      choices(select(approved, first, "chest-press", status))[0].status,
      "pending",
    );
  const selected = select(approved, first, "pec-fly");
  const plan = generatePlan(selected, "v4");
  assert.equal(plan.rulesVersion, 4);
  assert.equal(plan.days.length, 1);
  assert.ok(plan.days[0].items.every((i) => i.exerciseId === "pec-fly"));
  assert.equal(plan.pendingSlots.length, 11);
  const wrong = {
    ...selected,
    sessionReadiness: {
      [first]: { equipmentId: "chest-press", status: "ready" },
    },
  };
  assert.equal(choices(wrong)[0].status, "pending");
  assert.throws(
    () => generatePlan(select(approved, first, "leg-extension")),
    /本堂可选/,
  );
});

test("已注明偏好与现场熟悉度优先于缺省排序；少推荐和今天换影响候选顺序，我想学仍需核对", () => {
  const d = approve(base());
  const p = (exerciseId, choice, day = first) => ({ exerciseId, choice, day });
  const familiar = { ...d, equipmentExperience: { "pec-fly": "ready" } };
  assert.equal(choices(familiar)[0].machineOptions[0], "pec-fly");
  assert.equal(
    choices({ ...familiar, activityPreferences: [p("pec-fly", "less")] })[0]
      .machineOptions[0],
    "chest-press",
  );
  const oneDay = {
    ...d,
    activityPreferences: [p("chest-press", "today"), p("pec-fly", "learn")],
  };
  const rows = choices(oneDay).filter((s) => s.focus === "push");
  assert.equal(rows[0].machineOptions[0], "pec-fly");
  assert.equal(rows[1].machineOptions[0], "chest-press");
  assert.match(
    rows[0].candidates.find((c) => c.id === "pec-fly").reason,
    /想学/,
  );
  assert.equal(rows[0].chosen, null);
  assert.equal(
    choices({ ...oneDay, equipmentExperience: { "pec-fly": "needs-help" } })[0]
      .machineOptions[0],
    "chest-press",
  );
  assert.equal(
    choices(select(oneDay, first, "chest-press"))[0].chosen,
    "chest-press",
  );
  const ctx = history();
  ctx.put({ type: "preference", ...p("chest-press", "less") });
  ctx.put({ type: "confirmScheme", draft: base() });
  assert.equal(choices(ctx.state.onboarding)[0].machineOptions[0], "pec-fly");
  assert.equal(
    isSchemeConfirmed(
      withEquipmentContext(ctx.state.onboarding, {
        ...ctx.state,
        preferences: [],
      }),
    ),
    true,
  );
  assert.deepEqual(replay(ctx.events).onboarding, ctx.state.onboarding);
});

test("熟悉健身房和建立习惯保有两个机器选择；只有本人明确首访先走可单选走道，且仅覆盖一次", () => {
  for (const goalFocus of ["habit", "familiarize"]) {
    const ordinary = approve(base({ goalFocus }));
    assert.equal(choices(ordinary)[0].choiceRequired, true);
    assert.equal(choices(ordinary)[0].machineOptions.length, 2);
    const onBike = generatePlan(select(ordinary, first, "recumbent-bike"));
    assert.equal(onBike.days[0].courseType, "familiarity");
    assert.equal(onBike.days[0].items[0].kind, "cardio");
    assert.match(onBike.days[0].items[0].note, /踩踏/);
    assert.ok(onBike.days[0].minutes <= 10);
  }
  const d = approve(base({ walkFirstVisit: true }));
  const slot = choices(d)[0];
  assert.equal(slot.choiceRequired, false);
  assert.equal(slot.selected, "walk");
  assert.equal(slot.chosen, null);
  assert.deepEqual(slot.machineOptions, []);
  const plan = generatePlan({
    ...d,
    sessionReadiness: { [first]: { equipmentId: "walk", status: "ready" } },
  });
  assert.deepEqual(
    plan.days[0].items.map((i) => [i.kind, i.minutes]),
    [["warmup", 15]],
  );
  assert.ok(
    choices(plan.input)
      .slice(1)
      .every((s) => s.choiceRequired),
  );
  const later = resolveSchemeEquipment(plan.input, "2026-06-03").days.find(
    (s) => s.date === "2026-06-03",
  );
  assert.equal(later.choiceRequired, true);
});

test("每课现场确认选择和实绩冻结；他日同一设备也不能自动生效，同目标可选不同机，清楚区分单车与步行", () => {
  const ctx = history();
  ctx.put({ type: "confirmScheme", draft: base({ goalFocus: "endurance" }) });
  const d = ctx.state.onboarding;
  ctx.put({
    type: "confirmPlan",
    draft: select(d, first, "recumbent-bike"),
    expectedDraftRevision: ctx.state.onboardingRevision,
  });
  const firstPlan = ctx.state.plan;
  const firstSnapshot = structuredClone(firstPlan.days[0]);
  assert.deepEqual(plannedCourseMix(firstPlan.days), {
    aerobic: 1,
    strength: 0,
    familiarity: 0,
  });
  assert.equal(
    adaptPlannedDay(firstSnapshot, 5, false).items[0].kind,
    "cardio",
  );
  const second = firstPlan.pendingSlots[0].date,
    c = select(firstPlan.input, second, "treadmill-walk");
  const write = (id, saveOnly) => ({
    type: "resolvePlanEquipment",
    planId: firstPlan.id,
    date: second,
    draft: c,
    saveOnly,
    expectedSiteRevision: id,
  });
  ctx.put(write(firstPlan.id, true));
  assert.deepEqual(ctx.state.plan.days, firstPlan.days);
  assert.throws(() => ctx.put(write(firstPlan.id, false)), /其他页面/);
  ctx.put(write(ctx.state.plan.siteRevision, false));
  const latest = ctx.state.plan;
  assert.equal(latest.days.length, 2);
  assert.deepEqual(latest.days[0], firstSnapshot);
  assert.equal(latest.days[1].items[0].exerciseId, "treadmill-walk");
  assert.equal(latest.days[1].items[0].kind, "walk");
  assert.deepEqual(replay(ctx.events), ctx.state);
  assert.throws(
    () => resolvePendingPlanSlots(latest, c, first, "late", false, second),
    /待核/,
  );
});

test("时间与健康边界独立于器械数量，改目标清除现场确认；V3 已确认的单首选仍按原版本重放", () => {
  const short = approve(base({ minutes: 4 }));
  assert.ok(
    choices(short)[0]
      .candidates.filter((c) => c.group === "machine")
      .every((c) => !c.timeFits),
  );
  assert.throws(() => generatePlan(select(short, first, "pec-fly")), /分钟/);
  assert.equal(generatePlan(select(short, first, "walk")).days[0].minutes, 4);
  const unwell = approve(base({ health: "unwell" })),
    unsafe = select(unwell, first, "chest-press");
  assert.equal(resolveSchemeEquipment(unsafe).canFinalize, false);
  assert.throws(() => generatePlan(unsafe), /不适/);
  const chosen = select(approve(base()), first, "pec-fly");
  const edited = reconcileSchemeDraft(chosen, { ...chosen, minutes: 18 });
  assert.equal(edited.schemeConfirmation, undefined);
  assert.equal(edited.sessionChoices, undefined);
  assert.equal(edited.sessionReadiness, undefined);
  const early = confirmSchemeDraft({ ...chosen, step: 3 }, "new-choice", first);
  assert.equal(early.sessionChoices, undefined);
  assert.equal(early.sessionReadiness, undefined);
  const legacy = base({ wizardVersion: 3 });
  const legacyEvent = (id, command, extra = {}) => ({
    id,
    at: first + "T12:00:00Z",
    localDay: first,
    command,
    ...extra,
  });
  const e = legacyEvent("old-scheme", { type: "confirmScheme", draft: legacy });
  const old = replay([e]).onboarding;
  assert.equal(old.schemeConfirmation.version, 1);
  const p = legacyEvent(
    "old-plan",
    {
      type: "confirmPlan",
      draft: { ...old, siteReadiness: { "chest-press": "ready" } },
    },
    { planRulesVersion: 3 },
  );
  const historical = replay([e, p]).plan;
  assert.equal(historical.rulesVersion, 3);
  assert.ok(historical.days.length > 1);
  assert.ok(
    historical.days.every((day) =>
      day.items.every((i) => i.exerciseId === "chest-press"),
    ),
  );
  const clone = structuredClone(historical);
  const opened = resumeOnboardingDraft(old);
  assert.equal(opened.wizardVersion, 4);
  assert.equal(opened.step, 3);
  assert.equal(opened.schemeConfirmation, undefined);
  assert.deepEqual(historical, clone);
  assert.deepEqual(
    buildTrainingScheme(base()),
    buildTrainingScheme({
      ...base(),
      sessionReadiness: chosen.sessionReadiness,
      equipmentExperience: { "chest-press": "ready" },
    }),
  );
});
