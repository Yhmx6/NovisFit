import {
  activities,
  equipmentCatalog,
  type ActivityId,
  type EquipmentId,
} from "./knowledge.ts";
import { compareEquipmentDifficulty } from "./equipmentCatalog.ts";
import type { CoachState, Preference, Session } from "./coach.ts";
import type {
  OnboardingDraft,
  PlannedDay,
  SiteReadiness,
  TrainingPlan,
} from "./planning.ts";
import * as prior from "./trainingScheme.ts";
import type {
  ResolvedSlot,
  SchemeFocus,
  SchemeSlot,
  TrainingScheme,
} from "./trainingScheme.ts";

interface ChoiceList {
  machines: ActivityId[];
  fallback: ActivityId[];
  title: string;
  purpose: string;
}
const cardio: ActivityId[] = ["recumbent-bike", "treadmill-walk"];
const pulling: ActivityId[] = ["seated-row", "lat-pulldown"];
const choices: Record<SchemeFocus, ChoiceList> = {
  familiarity: {
    machines: cardio,
    fallback: ["walk"],
    title: "熟悉场地与器械",
    purpose: "认一台器械的启动、调节和停止方式，短时间体验后记录感受。",
  },
  aerobic: {
    machines: cardio,
    fallback: ["walk"],
    title: "有氧耐力体验",
    purpose: "从能轻松交谈的节奏开始，按实际活动分钟记录。",
  },
  push: {
    machines: ["chest-press", "pec-fly"],
    fallback: ["wall-pushup", "walk"],
    title: "胸部力量练习",
    purpose: "选择一种胸部练习，先熟悉固定器械的推或夹合路径，再记录实际次数。",
  },
  pull: {
    machines: pulling,
    fallback: ["dumbbell-curl", "walk"],
    title: "背部拉力练习",
    purpose: "水平向后拉或从上方向下拉，先选一种自己能控制的路径。",
  },
  lower: {
    machines: ["leg-press", "leg-extension"],
    fallback: ["chair-rise", "walk"],
    title: "腿部力量练习",
    purpose: "可从多关节蹬伸或坐姿伸膝中选一项，记录可控的实际次数。",
  },
  arms: {
    machines: pulling,
    fallback: ["dumbbell-curl", "walk"],
    title: "上肢拉与屈肘",
    purpose: "先选坐姿拉力器械练习背部和手臂，也可以只做单独屈肘作为辅助。",
  },
};
const descriptions: Record<ActivityId, string> = {
  "recumbent-bike": "有靠背支撑，适合想坐着熟悉有氧节奏的人。",
  "treadmill-walk": "适合希望从平日熟悉的步行开始练耐力的人。",
  "chest-press": "背部有支撑，试做时可以专心控制回位。",
  "pec-fly": "适合想单独熟悉胸部夹合动作的人。",
  "seated-row": "坐稳后可以从容易够到的握把开始练习。",
  "lat-pulldown": "适合能安全够到拉杆、想练垂直拉力的人。",
  "leg-press": "有靠背和踏板支撑，适合练习双腿协同发力。",
  "leg-extension": "适合想在坐姿下单独练大腿前侧的人。",
  "wall-pushup": "备选。靠墙推起，用站位调节难度，需要自己稳定身体。",
  "chair-rise": "备选。用稳固无轮椅练习坐下和起身，使用自身体重。",
  "dumbbell-curl": "备选。轻哑铃屈肘练手臂；本次单独记录为辅助练习。",
  walk: "备选。选择安全平地。力量课改走时，本次记为轻松活动。",
};
export interface CourseCandidate {
  id: ActivityId;
  group: "machine" | "fallback";
  reason: string;
  personalReason?: string;
  timeFits: boolean;
}
export interface EquipmentSlot extends ResolvedSlot {
  machineOptions: ActivityId[];
  fallbackOptions: ActivityId[];
  candidates: CourseCandidate[];
  selected: ActivityId | null;
  choiceRequired: boolean;
}
function v4(d: OnboardingDraft) {
  return d.wizardVersion === 4;
}
const signature = (d: OnboardingDraft) =>
  JSON.stringify([4, prior.signature(d)]);
export function withEquipmentContext(
  d: OnboardingDraft,
  state: CoachState,
): OnboardingDraft {
  if (!v4(d)) return d;
  const next = { ...d };
  const experience: NonNullable<OnboardingDraft["equipmentExperience"]> = {};
  const remember = (id: EquipmentId, status: SiteReadiness | undefined) => {
    if (status === "ready" || status === "needs-help") experience[id] = status;
  };
  for (const plan of [
    ...(state.planHistory ?? []),
    ...(state.plan ? [state.plan] : []),
  ]) {
    const input = plan.input;
    if (
      input.machineReadiness === "ready" &&
      input.equipment?.includes("chest-press")
    )
      remember("chest-press", "ready");
    for (const [id, status] of Object.entries(input.siteReadiness ?? {}))
      remember(id as EquipmentId, status);
    for (const [, entry] of Object.entries(input.sessionReadiness ?? {}).sort(
      ([a], [b]) => a.localeCompare(b),
    ))
      remember(entry.equipmentId, entry.status);
  }
  if (Object.keys(experience).length) next.equipmentExperience = experience;
  else delete next.equipmentExperience;
  if (state.preferences?.length)
    next.activityPreferences = state.preferences.map((p) => ({ ...p }));
  else delete next.activityPreferences;
  return next;
}
const strengthPatterns: Record<OnboardingDraft["goalFocus"], SchemeFocus[]> = {
  strength: ["push", "lower", "pull"],
  muscle: ["lower", "push", "pull", "arms"],
  "fat-loss": ["lower", "push", "pull"],
  endurance: ["lower", "pull", "push"],
  familiarize: ["push", "lower", "pull"],
  habit: ["lower", "push", "pull"],
  custom: ["push", "lower", "pull"],
};
function allocatePreference(
  d: OnboardingDraft,
  slots: SchemeSlot[],
): SchemeSlot[] {
  const preference = d.trainingPreference;
  if (preference === "unspecified" || !slots.length) return slots;
  const introductory =
    d.walkFirstVisit ||
    d.goalFocus === "familiarize" ||
    d.goalFocus === "habit";
  const prep = introductory ? 1 : 0;
  const count = slots.length - prep;
  if (count === 0) return slots.map((s) => ({ ...s, focus: "familiarity" }));
  const liftingGoal = d.goalFocus === "strength" || d.goalFocus === "muscle";
  const aerobicGoal = d.goalFocus === "endurance" || d.goalFocus === "fat-loss";
  let aerobic: number;
  if (preference === "balanced")
    aerobic = liftingGoal ? Math.floor(count / 2) : Math.ceil(count / 2);
  else {
    const aligned = preference === "strength" ? liftingGoal : aerobicGoal;
    const opposite = preference === "strength" ? aerobicGoal : liftingGoal;
    const preferred = Math.min(
      count,
      Math.max(
        Math.floor(slots.length / 2) + 1,
        Math.round(count * (aligned ? 0.75 : opposite ? 0.6 : 2 / 3)),
      ),
    );
    aerobic = preference === "cardio" ? preferred : count - preferred;
  }
  const strength = count - aerobic;
  const lifts = Object.hasOwn(strengthPatterns, d.goalFocus)
    ? strengthPatterns[d.goalFocus]
    : strengthPatterns.custom;
  const used = new Map<SchemeFocus, number>();
  let usedAerobic = 0,
    usedStrength = 0;
  let lastLift: SchemeFocus | null = null,
    lastLiftDate = "";
  return slots.map((s, i) => {
    if (i < prep) return { ...s, focus: "familiarity" };
    // 把已确定的总课次数均匀分布在实际日期上，单堂仍只有一个主要目标。
    const nextAerobic = (2 * usedAerobic + 1) * strength,
      nextStrength = (2 * usedStrength + 1) * aerobic;
    const prefersAerobic =
      usedStrength >= strength ||
      (usedAerobic < aerobic &&
        (nextAerobic < nextStrength ||
          (nextAerobic === nextStrength && !liftingGoal)));
    if (prefersAerobic) {
      usedAerobic++;
      return { ...s, focus: "aerobic" };
    }
    const adjacent =
      lastLift !== null &&
      Date.parse(s.date + "T12:00:00Z") -
        Date.parse(lastLiftDate + "T12:00:00Z") ===
        86400000;
    const possible = lifts.filter(
      (f) => !adjacent || (lastLift === "lower") !== (f === "lower"),
    );
    const focus = possible.reduce((a, b) =>
      (used.get(a) ?? 0) <= (used.get(b) ?? 0) ? a : b,
    );
    used.set(focus, (used.get(focus) ?? 0) + 1);
    usedStrength++;
    lastLift = focus;
    lastLiftDate = s.date;
    return { ...s, focus };
  });
}
function shortPreferenceNote(
  d: OnboardingDraft,
  slots: SchemeSlot[],
): string | undefined {
  if (!slots.length || d.trainingPreference === "unspecified") return;
  const mix = prior.schemeCourseMix(slots);
  if (slots.length === 1 && mix.familiarity)
    return d.walkFirstVisit
      ? "仅有一次体验，这堂按你的选择只轻松走。"
      : "仅有一次体验，本堂用来熟悉选定的场地或器械。";
  if (d.trainingPreference === "balanced" && mix.aerobic + mix.strength < 2)
    return "分给有氧和力量的时段不足两堂，当前只能先体验一种主练。";
  if (
    mix.familiarity &&
    (d.trainingPreference === "cardio" ? mix.aerobic : mix.strength) <=
      slots.length / 2 &&
    d.trainingPreference !== "balanced"
  )
    return "首访用于熟悉场地，其余有限时段优先安排你偏好的训练形式。";
}
export function buildTrainingScheme(d: OnboardingDraft): TrainingScheme {
  const scheme = prior.buildTrainingScheme(d);
  if (!v4(d)) return scheme;
  const slots = allocatePreference(d, scheme.slots).map((s, i) =>
    d.walkFirstVisit && !i
      ? {
          ...s,
          title: "首访轻松走",
          purpose: "先熟悉安全走道，用舒适的节奏活动。",
        }
      : {
          ...s,
          title: choices[s.focus].title,
          purpose: choices[s.focus].purpose,
        },
  );
  const requirements: TrainingScheme["requirements"] = [];
  for (const [index, s] of slots.entries()) {
    const machines =
      d.walkFirstVisit && index === 0
        ? ["walk" as ActivityId]
        : choices[s.focus].machines;
    for (const activity of machines) {
      const id = activities[activity].equipmentId;
      if (!requirements.some((r) => r.id === id))
        requirements.push({
          id,
          label: equipmentCatalog[id].name,
          reason: s.title,
        });
    }
  }
  return {
    ...scheme,
    slots,
    requirements,
    preferenceNote: shortPreferenceNote(d, slots),
  };
}
export function isSchemeConfirmed(d: OnboardingDraft) {
  if (!v4(d)) return prior.isSchemeConfirmed(d);
  const stamp = d.schemeConfirmation;
  return (
    !!stamp &&
    stamp.version === 2 &&
    !!stamp.revision.trim() &&
    prior.validDate(stamp.day) &&
    stamp.signature === signature(d)
  );
}
export function confirmSchemeDraft(
  d: OnboardingDraft,
  revision: string,
  day: string,
): OnboardingDraft {
  const checked = prior.confirmSchemeDraft(d, revision, day);
  if (!v4(d)) return checked;
  checked.wizardVersion = 4;
  delete checked.sessionChoices;
  delete checked.sessionReadiness;
  delete checked.firstVisitDate;
  checked.schemeConfirmation = {
    version: 2,
    revision,
    day,
    signature: signature(checked),
  };
  return checked;
}
export function reconcileSchemeDraft(
  previous: OnboardingDraft | null,
  d: OnboardingDraft,
): OnboardingDraft {
  if (!v4(d)) return prior.reconcileSchemeDraft(previous, d);
  const next = structuredClone(d);
  delete next.schemeConfirmation;
  delete next.firstVisitDate;
  if (
    previous &&
    v4(previous) &&
    isSchemeConfirmed(previous) &&
    signature(previous) === signature(next)
  ) {
    next.schemeConfirmation = { ...previous.schemeConfirmation! };
    // 改选时不能复用上一台器械的核对结果。
    for (const [date, answer] of Object.entries(next.sessionReadiness ?? {})) {
      const chosen = next.sessionChoices?.[date];
      if (chosen && activities[chosen]?.equipmentId !== answer.equipmentId)
        delete next.sessionReadiness![date];
    }
  } else {
    if (next.step === 4) next.step = 3;
    delete next.siteReadiness;
    delete next.sessionAlternatives;
    delete next.sessionChoices;
    delete next.sessionReadiness;
  }
  return next;
}
function applicablePref(p: Preference, id: ActivityId, date: string) {
  return p.exerciseId === id && (p.choice !== "today" || p.day === date);
}
function learnedSetup(
  d: OnboardingDraft,
): Partial<Record<EquipmentId, SiteReadiness>> {
  const known: Partial<Record<EquipmentId, SiteReadiness>> = {
    ...d.equipmentExperience,
  };
  for (const [id, status] of Object.entries(d.siteReadiness ?? {})) {
    if (status === "ready" || status === "needs-help")
      known[id as EquipmentId] = status;
  }
  return known;
}
function options(
  d: OnboardingDraft,
  slot: SchemeSlot,
  onlyWalk: boolean,
  history: Partial<Record<EquipmentId, SiteReadiness>>,
): CourseCandidate[] {
  const spec = choices[slot.focus];
  const ranked = (ids: ActivityId[], group: CourseCandidate["group"]) =>
    ids
      .map((id, index) => {
        const equipment = activities[id].equipmentId;
        const encountered = d.sessionReadiness?.[slot.date];
        const familiarity =
          encountered?.equipmentId === equipment
            ? encountered.status
            : history[equipment];
        const prefs =
          d.activityPreferences?.filter((p) =>
            applicablePref(p, id, slot.date),
          ) ?? [];
        const less = prefs.some((p) => p.choice === "less"),
          today = prefs.some((p) => p.choice === "today"),
          learn = prefs.some((p) => p.choice === "learn");
        const skill =
          encountered?.equipmentId === equipment &&
          encountered.status === "ready"
            ? "你已核对本堂使用条件。"
            : familiarity === "ready"
              ? "以前已确认会用，今天仍需现场核对。"
              : familiarity === "needs-help"
                ? "你记录过需要现场演示。"
                : "";
        const preference = today
          ? "你希望这天先换一种。"
          : less
            ? "你标记过以后少推荐。"
            : learn
              ? "你标记过想学，可以请现场人员演示。"
              : "";
        const unavailable =
          familiarity === "unavailable" || familiarity === "needs-help";
        const note = onlyWalk
          ? "你选择了首访只轻松走。"
          : id === "walk" && slot.focus === "aerobic"
            ? "备选。沿安全平地步行，按实际活动分钟记录。"
            : id === "walk" && slot.focus === "familiarity"
              ? "备选。沿安全走道熟悉场地。"
              : descriptions[id];
        const personalReason =
          familiarity === "needs-help" ? skill : preference || skill;
        return {
          unavailable,
          equipment,
          preferenceOrder: today ? 2 : less ? 1 : 0,
          familiar: familiarity === "ready",
          index,
          candidate: {
            id,
            group,
            timeFits: activities[id].kind === "time" || (d.minutes ?? 0) >= 6,
            reason: note + skill + preference,
            ...(personalReason ? { personalReason } : {}),
          },
        };
      })
      .sort(
        (a, b) =>
          Number(a.unavailable) - Number(b.unavailable) ||
          a.preferenceOrder - b.preferenceOrder ||
          Number(b.familiar) - Number(a.familiar) ||
          compareEquipmentDifficulty(a.equipment, b.equipment) ||
          a.index - b.index,
      )
      .map((v) => v.candidate);
  return onlyWalk
    ? ranked(["walk"], "fallback")
    : [
        ...ranked(spec.machines, "machine"),
        ...ranked(spec.fallback, "fallback"),
      ];
}
const readinessMessages: Record<SiteReadiness, string> = {
  unavailable: "本次在现场没有找到这台器械或场地。",
  "needs-help": "本项仍需现场人员演示。",
  found: "已找到，操作待本人确认。",
  unknown: "请核对今天选用的场地或这台器械。",
  ready: "本人已选定并核对本课的现场条件。",
};
function choiceReason(
  closed: boolean,
  selected: ActivityId | null,
  candidate: CourseCandidate | undefined,
  readiness: SiteReadiness | undefined,
) {
  if (closed) return "该时段已过，当时尚未落实课程。";
  if (!selected) return "先从本课的器械和备选动作中选一项。";
  if (!candidate) return "请从本堂可选的动作中重新选择。";
  if (!candidate.timeFits) return "可用分钟不足以完成本项的现场核对和试做。";
  return readinessMessages[readiness ?? "unknown"] ?? readinessMessages.unknown;
}
function resolveSlot(
  d: OnboardingDraft,
  slot: SchemeSlot,
  asOf: string,
  firstDate: string | null,
  history: Partial<Record<EquipmentId, SiteReadiness>>,
): EquipmentSlot {
  const onlyWalk =
    !!d.walkFirstVisit && slot.date === (d.firstVisitDate ?? firstDate);
  if (onlyWalk)
    slot = {
      ...slot,
      focus: "familiarity",
      title: "首访轻松走",
      purpose: "先熟悉安全走道，用舒适的节奏活动。",
    };
  const candidates = options(d, slot, onlyWalk, history);
  const primary = candidates[0].id;
  const selected = d.sessionChoices?.[slot.date] ?? (onlyWalk ? "walk" : null);
  const candidate = candidates.find((c) => c.id === selected);
  const answer = d.sessionReadiness?.[slot.date];
  const readiness =
    candidate && answer?.equipmentId === activities[candidate.id].equipmentId
      ? answer.status
      : undefined;
  const closed = slot.date < asOf;
  const reason = choiceReason(closed, selected, candidate, readiness);
  const ready = !closed && !!candidate?.timeFits && readiness === "ready";
  return {
    ...slot,
    primary,
    chosen: ready ? selected : null,
    selected,
    reason,
    status: ready ? "ready" : "pending",
    ...(closed ? { closed: true } : {}),
    timeFits: candidate?.timeFits ?? candidates[0].timeFits,
    machineOptions: candidates
      .filter((c) => c.group === "machine")
      .map((c) => c.id),
    fallbackOptions: candidates
      .filter((c) => c.group === "fallback")
      .map((c) => c.id),
    alternatives: candidates.filter((c) => c.id !== primary).map((c) => c.id),
    candidates,
    choiceRequired: !onlyWalk,
  };
}
function legacySlot(d: OnboardingDraft, s: ResolvedSlot): EquipmentSlot {
  return {
    ...s,
    machineOptions: [s.primary],
    fallbackOptions: s.alternatives,
    candidates: [],
    selected: d.sessionAlternatives?.[s.date] ?? s.primary,
    choiceRequired: false,
  };
}
export function resolveSchemeEquipment(
  d: OnboardingDraft,
  asOf = d.schemeConfirmation?.day ?? d.startDate,
) {
  if (!v4(d)) {
    const result = prior.resolveSchemeEquipment(d, asOf);
    return { ...result, days: result.days.map((s) => legacySlot(d, s)) };
  }
  const scheme = buildTrainingScheme(d);
  const firstDate = scheme.slots.find((s) => s.date >= asOf)?.date ?? null;
  const history = learnedSetup(d);
  const days = scheme.slots.map((s) => {
    const resolved = resolveSlot(d, s, asOf, firstDate, history);
    const answer = d.sessionReadiness?.[s.date];
    if (answer && (answer.status === "ready" || answer.status === "needs-help"))
      history[answer.equipmentId] = answer.status;
    return resolved;
  });
  const safetyPending = prior.safetyPending(d);
  const pending = [...scheme.pending, ...safetyPending];
  if (!isSchemeConfirmed(d)) pending.push("请先确认目标、日期和训练方案。");
  const first = days.find((s) => s.date === firstDate);
  if (!first && days.length) pending.push("可用时段已经结束，请重新选择日期。");
  else if (first?.status === "pending")
    pending.push("第一堂的现场选择待确认。" + first.reason);
  return {
    days,
    firstDate,
    canFinalize: !!first && pending.length === 0,
    pending,
    safetyPending,
  };
}
function lessonForChoice(d: OnboardingDraft, slot: EquipmentSlot): PlannedDay {
  // V4 的操作确认只属于所选的一项，不能凭另一日的走道回答加排热身。
  const lesson = prior.createLesson({ ...d, siteReadiness: {} }, slot);
  const id = slot.chosen!;
  const fallback =
    slot.candidates.find((c) => c.id === id)?.group === "fallback";
  lesson.title =
    activities[id].name +
    (fallback && slot.choiceRequired ? " · 本课备选" : "");
  lesson.courseType =
    slot.focus === "familiarity" || (id === "walk" && slot.focus !== "aerobic")
      ? "familiarity"
      : activities[id].kind === "time"
        ? "aerobic"
        : "strength";
  if (id === "recumbent-bike") {
    for (const item of lesson.items)
      if (item.kind === "walk") {
        item.kind = "cardio";
        item.note =
          "调整座位并确认停止方法，用能交谈的节奏踩踏，记录实际分钟。";
      }
    if (lesson.progression)
      lesson.progression.note =
        "同一台单车最近两次在相同设置达到参考时长，且两次均自报恢复良好，才建议最多多骑 2 分钟。";
  }
  if (slot.focus === "familiarity" && id !== "walk") {
    const item = lesson.items[0];
    item.minutes = Math.min(item.minutes, 10);
    lesson.minutes = item.minutes;
    delete lesson.progression;
  }
  return lesson;
}

/** 预览只读取已选动作；是否能开课仍由现场核对和确认事件决定。 */
export function previewEquipmentLesson(d: OnboardingDraft, slot: EquipmentSlot) {
  if (!slot.selected || slot.closed || !slot.timeFits || !d.minutes)
    return null;
  if (v4(d) && !slot.candidates.some((candidate) => candidate.id === slot.selected))
    return null;
  const selection = { ...slot, chosen: slot.selected };
  return v4(d) ? lessonForChoice(d, selection) : prior.createLesson(d, selection);
}
function activeChoiceContext(state: CoachState, session: Session) {
  const original = session.plannedDay;
  if (
    session.planRulesVersion !== 4 ||
    session.status !== "active" ||
    !original ||
    // 升级周的动作和剂量来自该周预览，原周期同日的器材候选属于另一份处方。
    original.upgradeStrategy ||
    session.activityOnly ||
    session.mode === "rest" ||
    session.mode === "moved" ||
    session.sets.some((r) => r.phase === "trial" || r.phase === "work")
  )
    return null;
  const plan = [state.plan, ...[...(state.planHistory ?? [])].reverse()].find(
    (p) => p?.id === session.planId &&
      p?.days.some((s) => s.originalDate === original.originalDate),
  );
  if (!plan || plan.rulesVersion !== 4) return null;
  const slot = buildTrainingScheme(plan.input).slots.find(
    (s) => s.date === original.originalDate,
  );
  if (!slot) return null;
  const warmup = session.walkWarmupMinutes ?? 0;
  const remaining = (session.budgetMinutes ?? original.budgetMinutes) - warmup;
  if (
    remaining < 1 ||
    (plan.input.walkFirstVisit && plan.input.firstVisitDate === slot.date)
  )
    return null;
  const draft = withEquipmentContext(
    { ...plan.input, minutes: remaining },
    state,
  );
  const originalSlot = { ...slot, date: session.day };
  const current =
    original.items.find((i) => i.kind !== "warmup")?.exerciseId ??
    original.items[0]?.exerciseId;
  const candidates = options(draft, originalSlot, false, learnedSetup(draft))
    .filter((c) => c.id !== current)
    .map((c) =>
      c.id === "walk" && slot.focus !== "aerobic" && warmup >= 15
        ? { ...c, timeFits: false }
        : c,
    );
  return {
    draft,
    slot: originalSlot,
    candidates,
    current,
    originalDate: original.originalDate,
    warmup,
  };
}
export function sessionEquipmentOptions(
  state: CoachState,
  session: Session,
): CourseCandidate[] {
  return activeChoiceContext(state, session)?.candidates ?? [];
}
export function replacementTemplate(
  state: CoachState,
  session: Session,
  id: ActivityId,
): PlannedDay {
  const ctx = activeChoiceContext(state, session);
  if (!ctx) throw new Error("本堂暂无可重选的课前动作。已记录的练习会保留。");
  const chosen = ctx.candidates.find((c) => c.id === id);
  if (!chosen) throw new Error("请从原课目标的其余候选中选一项。");
  if (!chosen.timeFits)
    throw new Error("当堂剩余时间不足以安全核对和试做这项练习。");
  const slot: EquipmentSlot = {
    ...ctx.slot,
    primary: id,
    chosen: id,
    selected: id,
    candidates: ctx.candidates,
    status: "ready",
    reason: "本人已重选本堂动作，开始前仍需核对现场。",
    machineOptions: [],
    fallbackOptions: [],
    alternatives: [],
    choiceRequired: true,
    timeFits: true,
  };
  const lesson = lessonForChoice(ctx.draft, slot);
  lesson.originalDate = ctx.originalDate;
  delete lesson.progression;
  if (id === "walk" && lesson.items[0]?.kind === "warmup") {
    const item = lesson.items[0];
    item.kind = "walk";
    item.minutes = Math.min(item.minutes, 15 - ctx.warmup);
    lesson.minutes = item.minutes;
    item.title = "本次轻松步行";
    item.note = "重新核对眼前走道，只记录这次继续走的实际分钟。";
  }
  return lesson;
}
export function generatePlanV4(
  d: OnboardingDraft,
  id: string,
  asOf?: string,
): TrainingPlan {
  if (!v4(d)) throw new Error("请打开新版方案并重新确认。");
  const result = resolveSchemeEquipment(d, asOf),
    scheme = buildTrainingScheme(d);
  if (!result.canFinalize)
    throw new Error(result.pending.join(" ") || "请完成第一堂的现场核对。");
  const input = structuredClone(d);
  input.firstVisitDate = result.firstDate!;
  const days = result.days
    .filter((s) => s.status === "ready")
    .map((s) => lessonForChoice(input, s));
  const pendingSlots = result.days
    .filter((s) => s.status === "pending")
    .map(prior.unmet);
  return {
    id,
    siteRevision: id,
    rulesVersion: 4,
    mode: "training",
    guidanceReason: null,
    summary: prior.summarize(input, days.length, pendingSlots),
    startDate: scheme.startDate!,
    endDate: scheme.endDate!,
    weeks: scheme.weeks,
    frequency: scheme.frequency,
    minutes: scheme.minutes!,
    goal: scheme.goal,
    input,
    days,
    pendingSlots,
  };
}
export function resolvePendingPlanSlots(
  plan: TrainingPlan,
  d: OnboardingDraft,
  day: string,
  revision: string,
  saveOnly = false,
  date?: string,
): TrainingPlan {
  if (plan.rulesVersion !== 4)
    return prior.resolvePendingPlanSlots(
      plan,
      d,
      day,
      revision,
      saveOnly,
      date,
    );
  if (
    !isSchemeConfirmed(plan.input) ||
    !isSchemeConfirmed(d) ||
    plan.input.schemeConfirmation?.revision !==
      d.schemeConfirmation?.revision ||
    signature(plan.input) !== signature(d)
  )
    throw new Error("方案版本已经变化，请重新打开本课。");
  const open = (plan.pendingSlots ?? []).filter(
    (s) => !s.closed && s.date >= day && (!date || s.date === date),
  );
  if (!prior.validDate(day) || !revision || !open.length)
    throw new Error("当前没有可继续处理的待核课程。");
  const input = structuredClone(plan.input);
  input.sessionChoices ??= {};
  input.sessionReadiness ??= {};
  input.activityPreferences = structuredClone(d.activityPreferences ?? []);
  input.equipmentExperience = structuredClone(d.equipmentExperience ?? {});
  for (const slot of open) {
    const choice = d.sessionChoices?.[slot.date],
      answer = d.sessionReadiness?.[slot.date];
    if (choice) input.sessionChoices[slot.date] = choice;
    else delete input.sessionChoices[slot.date];
    if (answer) input.sessionReadiness[slot.date] = { ...answer };
    else delete input.sessionReadiness[slot.date];
  }
  if (saveOnly) return { ...plan, input, siteRevision: revision };
  const result = resolveSchemeEquipment(input, day);
  if (result.safetyPending.length)
    throw new Error(result.safetyPending.join(" "));
  const target = new Set(open.map((s) => s.date));
  const updated = result.days.filter((s) => target.has(s.date));
  if (date && updated[0]?.status !== "ready")
    throw new Error(updated[0]?.reason ?? "这堂课的现场选择仍待确认。");
  const days = [
    ...plan.days,
    ...updated
      .filter((s) => s.status === "ready")
      .map((s) => lessonForChoice(input, s)),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const pendingSlots = [
    ...(plan.pendingSlots ?? []).filter((s) => !target.has(s.date)),
    ...updated.filter((s) => s.status === "pending").map(prior.unmet),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return {
    ...plan,
    input,
    siteRevision: revision,
    days,
    pendingSlots,
    summary: prior.summarize(input, days.length, pendingSlots),
  };
}
