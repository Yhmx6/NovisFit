import {
  activities,
  equipmentCatalog,
  type ActivityId,
  type EquipmentId,
} from "./knowledge.ts";
import type { CoachState, Station } from "./coach.ts";
import { comfortableSet, hasMixedStationSets, sameStationSetup } from "./sessionRules.ts";
import { exerciseSessions, type ExerciseSession } from "./blockEvidence.ts";
import type {
  GoalFocus,
  OnboardingDraft,
  PlannedDay,
  PlanItem,
  TrainingPlan,
} from "./planning.ts";

export type SchemeFocus =
  | "familiarity"
  | "aerobic"
  | "push"
  | "pull"
  | "lower"
  | "arms";
export interface SchemeConfirmation {
  version: 1 | 2;
  revision: string;
  day: string;
  signature: string;
}
export interface SchemeSlot {
  date: string;
  week: number;
  title: string;
  purpose: string;
  focus: SchemeFocus;
  stage: "起步" | "巩固" | "复习";
}
export interface PendingSlot {
  date: string;
  week: number;
  title: string;
  focus: SchemeFocus;
  reason: string;
  closed?: boolean;
}
export interface TrainingScheme {
  preferenceNote?: string;
  kind: "cycle" | "single";
  goal: string;
  startDate: string | null;
  endDate: string | null;
  weeks: number;
  frequency: number;
  minutes: number | null;
  slots: SchemeSlot[];
  pending: string[];
  canConfirm: boolean;
  requirements: { id: EquipmentId; label: string; reason: string }[];
}
const tracks: Record<
  SchemeFocus,
  {
    title: string;
    purpose: string;
    primary: ActivityId;
    alternatives: ActivityId[];
  }
> = {
  familiarity: {
    title: "熟悉场地",
    purpose: "先认路线，练习用轻松的节奏活动，记下现场还想问的问题。",
    primary: "walk",
    alternatives: ["treadmill-walk"],
  },
  aerobic: {
    title: "步行耐力",
    purpose: "用能交谈的步速持续活动，记录实际走了多久。",
    primary: "walk",
    alternatives: ["treadmill-walk"],
  },
  push: {
    title: "上肢推的练习",
    purpose: "熟悉向前推和控制回位，按实际次数及感受留一条基线。",
    primary: "chest-press",
    alternatives: ["wall-pushup", "walk"],
  },
  pull: {
    title: "上肢拉的练习",
    purpose: "练习向身体拉回，观察能否控制起点和回位。",
    primary: "seated-row",
    alternatives: ["dumbbell-curl", "walk"],
  },
  lower: {
    title: "腿部伸展与起身",
    purpose: "练习腿部发力与控制，保留足以平稳回位的余力。",
    primary: "leg-press",
    alternatives: ["chair-rise", "walk"],
  },
  arms: {
    title: "手臂辅助训练",
    purpose: "练习屈肘和慢慢放下，记录能控制的实际负荷。",
    primary: "dumbbell-curl",
    alternatives: ["wall-pushup", "walk"],
  },
};
const cycles: Record<GoalFocus, SchemeFocus[]> = {
  familiarize: ["familiarity", "push", "lower", "aerobic", "pull"],
  habit: ["familiarity", "aerobic", "lower", "push", "pull"],
  "fat-loss": ["aerobic", "lower", "aerobic", "push", "aerobic", "pull"],
  muscle: ["lower", "push", "pull", "arms"],
  strength: ["push", "lower", "pull"],
  endurance: ["aerobic", "aerobic", "lower", "aerobic"],
  custom: ["familiarity", "aerobic", "push", "lower", "pull"],
};
const dayLength = 86400000;
export interface CourseMix {
  aerobic: number;
  strength: number;
  familiarity: number;
  sequential?: number;
}
export function schemeCourseMix(slots: readonly SchemeSlot[]): CourseMix {
  const mix: CourseMix = { aerobic: 0, strength: 0, familiarity: 0 };
  for (const slot of slots) {
    if (slot.focus === "aerobic") mix.aerobic++;
    else if (slot.focus === "familiarity") mix.familiarity++;
    else mix.strength++;
  }
  return mix;
}
export function plannedCourseMix(days: readonly PlannedDay[]): CourseMix {
  const mix: CourseMix = { aerobic: 0, strength: 0, familiarity: 0 };
  for (const day of days) {
    if (day.blocks && day.blocks.length >= 2) mix.sequential = (mix.sequential ?? 0) + 1;
    else if (day.courseType) mix[day.courseType]++;
    else if (day.items.some((i) => i.kind === "work")) mix.strength++;
    else if (day.items.some((i) => i.kind === "walk" || i.kind === "cardio"))
      mix.aerobic++;
    else if (day.items.some((i) => i.kind === "warmup")) mix.familiarity++;
  }
  return mix;
}
export function courseMixText(mix: CourseMix) {
  return (
    "有氧 " +
    mix.aerobic +
    " 堂 · 力量 " +
    mix.strength +
    " 堂 · 熟悉场地 " +
    mix.familiarity +
    " 堂" +
    (mix.sequential ? " · 多动作串行 " + mix.sequential + " 堂" : "")
  );
}
export function validDate(day: string | undefined): boolean {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const at = new Date(day + "T12:00:00Z");
  return Number.isFinite(at.getTime()) && at.toISOString().slice(0, 10) === day;
}
function dateAt(start: string, offset: number) {
  return new Date(Date.parse(start + "T12:00:00Z") + offset * dayLength);
}
const text = (s: unknown) => (typeof s === "string" ? s.trim() : "");
export function signature(d: OnboardingDraft) {
  // 完整字段比较只用于识别方案改动。用户确认本身须来自单独的版本化事件。
  return JSON.stringify([
    1,
    d.basedOnPlanId ?? null,
    d.name,
    d.adult,
    d.age,
    d.sex,
    d.heightCm,
    d.weightKg,
    d.waistCm,
    d.bodyFatPct,
    d.sleepHours,
    d.health,
    d.limitationsStatus,
    text(d.limitations),
    text(d.movementDifficulty),
    text(d.concerns),
    d.experience,
    d.machineExperience,
    d.goalStatus,
    d.goalFocus,
    text(d.goal),
    text(d.goalStatement),
    d.goalDate,
    d.trainingPreference,
    d.walkFirstVisit ?? false,
    d.planMode ?? "cycle",
    d.intensityPreference ?? "gentle",
    d.startDate,
    d.planMode === "single"
      ? null
      : [d.weeks, d.frequency, [...d.days].sort((a, b) => a - b)],
    d.minutes,
    d.timeSlot,
    ...(d.renewal
      ? [
          d.renewal.previousPlanId,
          d.renewal.review?.revision,
          d.renewal.suggestedFrequency,
          d.renewal.lastActivityDay,
        ]
      : []),
  ]);
}
export function isSchemeConfirmed(d: OnboardingDraft) {
  const c = d.schemeConfirmation;
  return (
    !!c &&
    c.version === 1 &&
    !!text(c.revision) &&
    validDate(c.day) &&
    c.signature === signature(d)
  );
}
export function validSchemeInputs(
  d: OnboardingDraft,
  allowIncomplete = false,
): string[] {
  const errors: string[] = [];
  if (d.planMode != null && d.planMode !== "single" && d.planMode !== "cycle")
    errors.push("请选择一次体验或周期训练。");
  if (
    !Object.hasOwn(cycles, d.goalFocus) ||
    !["undecided", "stated", "temporary-confirmed"].includes(d.goalStatus) ||
    (!allowIncomplete &&
      (d.goalStatus === "undecided" ||
        (!text(d.goal) && !text(d.goalStatement))))
  )
    errors.push("选一个本次目标，或手动确认一个临时目标。");
  if (d.goalDate && !validDate(d.goalDate))
    errors.push("请核对目标日期，或暂时留空。");
  if ((!allowIncomplete || d.startDate) && !validDate(d.startDate))
    errors.push(
      d.planMode === "single" ? "确认这次体验的日期。" : "确认周期开始日期。",
    );
  if (
    d.planMode !== "single" &&
    (!Number.isInteger(d.weeks) ||
      d.weeks < 1 ||
      d.weeks > 52 ||
      !Number.isInteger(d.frequency) ||
      d.frequency < 1 ||
      d.frequency > 7 ||
      d.days.length > d.frequency ||
      (!allowIncomplete && d.days.length !== d.frequency) ||
      new Set(d.days).size !== d.days.length ||
      d.days.some((n) => !Number.isInteger(n) || n < 0 || n > 6))
  )
    errors.push("确认周期长度，并选齐每周可用的星期。");
  if (
    d.minutes == null
      ? !allowIncomplete
      : !Number.isInteger(d.minutes) || d.minutes < 1 || d.minutes > 240
  )
    errors.push("确认本次可用的分钟数（1–240）。");
  if (
    d.intensityPreference != null &&
    !["gentle", "moderate", "challenging"].includes(d.intensityPreference)
  )
    errors.push("请核对期望的起步强度。");
  if (
    !["morning", "afternoon", "evening", "flexible"].includes(d.timeSlot) ||
    !["unspecified", "cardio", "strength", "balanced"].includes(
      d.trainingPreference,
    )
  )
    errors.push("请核对训练时段与形式偏好。");
  if (text(d.goal).length > 240 || text(d.goalStatement).length > 500)
    errors.push("目标简写最多 240 字，自述最多 500 字。");
  return errors;
}
export function safetyPending(d: OnboardingDraft) {
  const errors: string[] = [];
  if (
    d.adult === false ||
    (d.age != null && (d.age < 18 || d.age > 120 || !Number.isInteger(d.age)))
  )
    errors.push("本训练仅面向已确认可以自主活动的成年人。");
  else if (d.adult !== true && d.age == null) errors.push("请先确认已成年。");
  if (d.health !== "ready")
    errors.push(
      d.health === "unwell" || d.health === "limited"
        ? "当前有不适或活动限制，先由合适的专业人员确认可以做的活动。"
        : "请先确认今天的身体状态。",
    );
  const restriction = text(d.limitations);
  if (
    d.limitationsStatus !== "none" ||
    (restriction &&
      !/^(无|暂无|没有|无已知限制|无活动限制|没有限制|无特殊限制)[。.]?$/.test(
        restriction,
      ))
  )
    errors.push("请核对活动限制或专业建议，再开始自主训练。");
  return errors;
}
function pattern(d: OnboardingDraft): SchemeFocus[] {
  const pref = d.trainingPreference;
  if (d.goalFocus === "custom" || d.goalFocus === "habit") {
    if (d.trainingPreference === "strength")
      return ["push", "lower", "pull", "aerobic"];
    if (d.trainingPreference === "cardio")
      return ["aerobic", "aerobic", "lower"];
  }
  const intent = Object.hasOwn(cycles, d.goalFocus)
    ? cycles[d.goalFocus]
    : cycles.custom;
  if (pref === "balanced") {
    if (d.goalFocus === "strength" || d.goalFocus === "muscle")
      return [...intent.slice(0, 2), "aerobic", ...intent.slice(2), "aerobic"];
    if (d.goalFocus === "endurance" || d.goalFocus === "fat-loss")
      return ["aerobic", "lower", "aerobic", "push", "aerobic", "pull"];
    return ["familiarity", "aerobic", "lower", "aerobic", "push", "pull"];
  }
  if (d.goalFocus === "familiarize" && pref === "cardio")
    return ["familiarity", "aerobic", "aerobic", "lower", "push"];
  if (d.goalFocus === "familiarize" && pref === "strength")
    return ["familiarity", "push", "lower", "pull"];
  if (d.goalFocus === "endurance" && pref === "cardio")
    return ["aerobic", "aerobic", "lower", "aerobic", "aerobic"];
  if (d.goalFocus === "fat-loss" && pref === "cardio")
    return [
      "aerobic",
      "aerobic",
      "lower",
      "aerobic",
      "push",
      "aerobic",
      "aerobic",
      "pull",
    ];
  if (
    d.trainingPreference === "cardio" &&
    (d.goalFocus === "strength" || d.goalFocus === "muscle")
  )
    return intent.flatMap((focus) => [focus, "aerobic"] as SchemeFocus[]);
  if (
    d.trainingPreference === "strength" &&
    (d.goalFocus === "endurance" || d.goalFocus === "fat-loss")
  )
    return ["aerobic", "lower", "push", "aerobic", "pull"];
  return intent;
}
export function buildTrainingScheme(d: OnboardingDraft): TrainingScheme {
  const pending = validSchemeInputs(d);
  const single = d.planMode === "single";
  const weeks = single
    ? 1
    : Number.isInteger(d.weeks) && d.weeks >= 1 && d.weeks <= 52
      ? d.weeks
      : 0;
  const start = validDate(d.startDate) ? d.startDate : null;
  const end =
    start && weeks
      ? dateAt(start, single ? 0 : weeks * 7 - 1)
          .toISOString()
          .slice(0, 10)
      : null;
  const slots: SchemeSlot[] = [];
  const order = pattern(d);
  let index = 0;
  let lastResistance = -2;
  for (let day = 0; start && end && day < (single ? 1 : weeks * 7); day++) {
    const date = dateAt(start, day);
    if (!single && !d.days.includes(date.getUTCDay())) continue;
    const week = Math.floor(day / 7) + 1;
    let focus = order[index % order.length];
    if (!slots.length && d.walkFirstVisit) focus = "familiarity";
    else if (
      focus !== "aerobic" &&
      focus !== "familiarity" &&
      day - lastResistance < 2
    )
      focus = "aerobic";
    else index++;
    if (focus !== "aerobic" && focus !== "familiarity") lastResistance = day;
    const stage =
      week === 1 ? "起步" : week === weeks && weeks >= 3 ? "复习" : "巩固";
    slots.push({
      date: date.toISOString().slice(0, 10),
      week,
      focus,
      stage,
      title: tracks[focus].title,
      purpose: tracks[focus].purpose,
    });
  }
  const requirements: TrainingScheme["requirements"] = [];
  for (const slot of slots) {
    const id = activities[tracks[slot.focus].primary].equipmentId;
    if (!requirements.some((r) => r.id === id))
      requirements.push({
        id,
        label: equipmentCatalog[id].name,
        reason: slot.title,
      });
  }
  return {
    kind: single ? "single" : "cycle",
    goal: text(d.goal) || text(d.goalStatement),
    startDate: start,
    endDate: end,
    weeks,
    frequency: single ? 1 : d.frequency,
    minutes: d.minutes,
    slots,
    requirements,
    pending,
    canConfirm: pending.length === 0 && slots.length > 0,
  };
}
export function confirmSchemeDraft(
  d: OnboardingDraft,
  revision: string,
  day: string,
): OnboardingDraft {
  const outline = buildTrainingScheme(d);
  if (!outline.canConfirm)
    throw new Error(outline.pending.join(" ") || "请至少选择一个训练日期。");
  if (
    !text(revision) ||
    !validDate(day) ||
    !outline.slots.some((s) => s.date >= day)
  )
    throw new Error("请核对方案日期，已结束的安排不能新确认。");
  const next = structuredClone(d);
  next.wizardVersion = 3;
  next.step = 4;
  delete next.siteReadiness;
  delete next.sessionAlternatives;
  next.schemeConfirmation = {
    version: 1,
    revision,
    day,
    signature: signature(next),
  };
  return next;
}
export function reconcileSchemeDraft(
  previous: OnboardingDraft | null,
  candidate: OnboardingDraft,
): OnboardingDraft {
  const next = structuredClone(candidate);
  if (next.wizardVersion !== 3) return next;
  delete next.schemeConfirmation;
  if (
    previous?.schemeConfirmation &&
    isSchemeConfirmed(previous) &&
    signature(previous) === signature(next)
  ) {
    next.schemeConfirmation = { ...previous.schemeConfirmation };
  } else {
    if (next.step === 4) next.step = 3;
    delete next.siteReadiness;
    delete next.sessionAlternatives;
  }
  return next;
}

export interface ResolvedSlot extends SchemeSlot {
  primary: ActivityId;
  chosen: ActivityId | null;
  alternatives: ActivityId[];
  status: "ready" | "pending";
  timeFits: boolean;
  reason: string;
  closed?: boolean;
}
export function resolveSchemeEquipment(
  d: OnboardingDraft,
  asOf = d.schemeConfirmation?.day ?? d.startDate,
) {
  const scheme = buildTrainingScheme(d);
  const safety = safetyPending(d);
  const pending = [...scheme.pending, ...safety];
  if (!isSchemeConfirmed(d))
    pending.push("请先确认目标、日期和训练方案，再核对执行条件。");
  const days: ResolvedSlot[] = scheme.slots.map((slot) => {
    const { primary, alternatives } = tracks[slot.focus];
    if (slot.date < asOf)
      return {
        ...slot,
        primary,
        alternatives: [...alternatives],
        chosen: null,
        status: "pending",
        closed: true,
        timeFits: false,
        reason: "该时段已过，当时尚未落实课程。",
      };
    const choice = d.sessionAlternatives?.[slot.date] ?? primary;
    const allowed = choice === primary || alternatives.includes(choice);
    const resource = allowed ? activities[choice].equipmentId : null;
    const readiness = resource ? d.siteReadiness?.[resource] : undefined;
    const timeFits =
      allowed && (activities[choice].kind === "time" || (d.minutes ?? 0) >= 6);
    const ready = allowed && readiness === "ready" && timeFits;
    const reason = !allowed
      ? "这项替代不属于本课，请重新选择。"
      : !timeFits
        ? "可用分钟不足以完成动作核对和试做。"
        : readiness === "needs-help"
          ? "还需现场人员演示安全操作。"
          : readiness === "unavailable"
            ? "当前地点没有这项设备或场地。"
            : readiness === "found"
              ? "已找到，操作待本人确认。"
              : readiness !== "ready"
                ? "尚待本人确认可安全使用的设备或场地。"
                : choice === primary
                  ? "已核对本课所需条件。"
                  : "已确认仅本次替代。";
    return {
      ...slot,
      primary,
      chosen: ready ? choice : null,
      timeFits,
      alternatives: [...alternatives],
      status: ready ? "ready" : "pending",
      reason,
    };
  });
  const first = days.find((s) => !s.closed);
  if (!first && days.length)
    pending.push("可用时段已经结束，请重新选择训练日期。");
  if (first && first.status !== "ready")
    pending.push("第一堂的执行条件待确认。" + first.reason);
  return {
    days,
    firstDate: first?.date ?? null,
    canFinalize: pending.length === 0 && !!first,
    pending,
    safetyPending: safety,
  };
}

export function createLesson(
  d: OnboardingDraft,
  slot: Pick<ResolvedSlot, "chosen" | "primary" | "date" | "week" | "title" | "focus">,
): PlannedDay {
  const id = slot.chosen!;
  const budget = d.minutes!;
  const novice =
    activities[id].loading === "bodyweight"
      ? d.experience !== "regular"
      : d.machineExperience !== "independent";
  const gentle =
    d.intensityPreference !== "moderate" &&
    d.intensityPreference !== "challenging";
  const returning = d.experience === "returning";
  const items: PlanItem[] = [];
  const lesson: PlannedDay = {
    date: slot.date,
    originalDate: slot.date,
    week: slot.week,
    title:
      slot.chosen === slot.primary
        ? slot.title
        : activities[id].name + " · 本次替代",
    minutes: 0,
    budgetMinutes: budget,
    items,
  };
  if (activities[id].kind === "time") {
    const firstWalk = id === "walk" && slot.focus !== "aerobic";
    const usual =
      d.experience === "regular" ? 18 : d.experience === "some" ? 15 : 10;
    const base = firstWalk
      ? 15
      : gentle
        ? Math.min(usual, 15)
        : usual + (d.intensityPreference === "challenging" ? 4 : 2);
    const minutes = Math.min(
      budget,
      base,
      returning && !firstWalk ? 8 : Infinity,
    );
    const title = firstWalk
      ? "轻松走 " + minutes + " 分钟热身"
      : activities[id].name;
    items.push({
      id: firstWalk ? "walk-warmup" : "timed-main",
      exerciseId: id,
      title,
      kind: firstWalk ? "warmup" : "walk",
      minutes,
      sets: 1,
      reps: null,
      restSeconds: 0,
      note: firstWalk
        ? title
        : "按能交谈的节奏走，可放慢或提前结束，记录实际分钟。",
    });
    if (
      !firstWalk &&
      slot.week > 1 &&
      budget > minutes &&
      slot.focus === "aerobic" &&
      !gentle
    ) {
      lesson.progression = {
        activity: id,
        extraMinutes: Math.min(2, budget - minutes),
        note: "同一活动最近两次完成参考时长，且两次均自报恢复良好时，才建议多走最多 2 分钟。",
      };
    }
  } else {
    const experiencedVolume = !returning && !novice && !gentle && budget >= 12;
    const sets = experiencedVolume ? 2 : 1;
    const repRange: [number, number] =
      d.goalFocus === "strength"
        ? [6, 8]
        : d.goalFocus === "muscle"
          ? [8, 12]
          : [6, 10];
    if (gentle || novice) repRange[0] = Math.min(repRange[0], 6);
    if (returning) {
      repRange[0] = Math.min(6, repRange[0]);
      repRange[1] = Math.min(8, repRange[1]);
    }
    const rest = d.goalFocus === "strength" ? 120 : 90;
    const trialMinutes = 3;
    const workMinutes = sets === 2 ? (rest === 120 ? 8 : 7) : 3;
    // 步行是可选热身，只有本人确认现场走道可用时才出现。为主体练习留出足够时间。
    const warmMinutes =
      d.siteReadiness?.walk === "ready"
        ? Math.max(0, Math.min(15, budget - trialMinutes - workMinutes))
        : 0;
    if (warmMinutes)
      items.push({
        id: "walk-warmup",
        exerciseId: "walk",
        kind: "warmup",
        title: "平地步行热身",
        sets: 1,
        reps: null,
        minutes: warmMinutes,
        restSeconds: 0,
        note: "轻松走 " + warmMinutes + " 分钟热身。",
      });
    items.push(
      {
        id: "main-trial",
        exerciseId: id,
        kind: "trial",
        title: activities[id].name + "试做",
        sets: 1,
        reps: [1, 5],
        minutes: trialMinutes,
        restSeconds: 60,
        note: "先用可控制的轻档或容易的姿势熟悉动作，必要时请现场人员指导。",
      },
      {
        id: "main-work",
        exerciseId: id,
        kind: "work",
        title: activities[id].name,
        sets,
        reps: repRange,
        minutes: workMinutes,
        restSeconds: rest,
        note:
          gentle || novice
            ? "试做顺畅才继续，按能平稳控制的实际次数记录，保留余力。"
            : "用自己已经能控制的姿势或档位，按实际次数记录，每组间可延长休息。",
      },
    );
    if (slot.week > 1 && !gentle && slot.focus !== "arms") {
      lesson.progression = {
        activity: id,
        extraReps: 1,
        note: "同一动作最近两次在相同设置达到次数上限、动作可控且恢复良好，才将次数上限提高 1 次。新机器仍从试做开始。",
      };
    }
  }
  lesson.minutes = items.reduce((sum, item) => sum + item.minutes, 0);
  if (returning && lesson.progression)
    lesson.progression.sinceDay = d.startDate;
  return lesson;
}
export function unmet(slot: ResolvedSlot): PendingSlot {
  return {
    date: slot.date,
    week: slot.week,
    title: slot.title,
    focus: slot.focus,
    reason: slot.reason,
    ...(slot.closed ? { closed: true } : {}),
  };
}
export function summarize(
  d: OnboardingDraft,
  days: number,
  pendingSlots: PendingSlot[],
) {
  const past = pendingSlots.filter((s) => s.closed).length;
  const pending = pendingSlots.length - past;
  const count =
    d.planMode === "single"
      ? "一次体验"
      : "本周期 " + (days + pending + past) + " 个时段";
  return (
    count +
    "，其中 " +
    days +
    " 课已具备执行条件" +
    (pending ? "，另有 " + pending + " 课待核对现场条件" : "") +
    (past ? "，" + past + " 个时段已过且没有开课" : "") +
    "。"
  );
}
export function generateSchemePlan(
  d: OnboardingDraft,
  id: string,
  asOf?: string,
): TrainingPlan {
  const result = resolveSchemeEquipment(d, asOf);
  if (!result.canFinalize)
    throw new Error(result.pending.join(" ") || "第一堂的器材待确认。");
  const scheme = buildTrainingScheme(d);
  const input = structuredClone(d);
  const days = result.days
    .filter((s) => s.status === "ready")
    .map((s) => createLesson(d, s));
  const pendingSlots = result.days
    .filter((s) => s.status === "pending")
    .map(unmet);
  return {
    id,
    siteRevision: id,
    rulesVersion: 3,
    mode: "training",
    guidanceReason: null,
    summary: summarize(d, days.length, pendingSlots),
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
  draft: OnboardingDraft,
  day: string,
  revision: string,
  saveOnly = false,
  date?: string,
): TrainingPlan {
  if (
    plan.rulesVersion !== 3 ||
    !isSchemeConfirmed(plan.input) ||
    !isSchemeConfirmed(draft) ||
    draft.schemeConfirmation?.revision !==
      plan.input.schemeConfirmation?.revision ||
    signature(plan.input) !== signature(draft)
  )
    throw new Error("方案版本已变化，请返回原计划重新核对。");
  if (!validDate(day) || !text(revision))
    throw new Error("操作日期或版本无效。");
  const pendingIds = new Set(
    (plan.pendingSlots ?? []).filter((s) => s.date >= day).map((s) => s.date),
  );
  if (!pendingIds.size) throw new Error("当前没有可继续核对的课程。");
  if (date && !pendingIds.has(date))
    throw new Error("这堂课已经处理或不属于当前待核范围。");
  const input = structuredClone(plan.input);
  input.siteReadiness = structuredClone(draft.siteReadiness ?? {});
  input.sessionAlternatives = { ...input.sessionAlternatives };
  for (const pendingDate of pendingIds) {
    if (date && date !== pendingDate) continue;
    const alternative = draft.sessionAlternatives?.[pendingDate];
    if (alternative) input.sessionAlternatives[pendingDate] = alternative;
    else delete input.sessionAlternatives[pendingDate];
  }
  if (saveOnly) return { ...plan, input, siteRevision: revision };
  const result = resolveSchemeEquipment(input, day);
  if (safetyPending(input).length)
    throw new Error(safetyPending(input).join(" "));
  const future = result.days.filter(
    (s) => pendingIds.has(s.date) && (!date || s.date === date),
  );
  if (date && future[0]?.status !== "ready")
    throw new Error(future[0]?.reason ?? "本课尚不具备执行条件。");
  const days = [
    ...plan.days,
    ...future
      .filter((s) => s.status === "ready")
      .map((s) => createLesson(input, s)),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const processed = new Set(future.map((s) => s.date));
  const pendingSlots = [
    ...(plan.pendingSlots ?? []).filter((s) => !processed.has(s.date)),
    ...future.filter((s) => s.status === "pending").map(unmet),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return {
    ...plan,
    input,
    siteRevision: revision,
    days,
    pendingSlots,
    summary: summarize(input, days.length, pendingSlots),
  };
}
function comfortable(session: ExerciseSession, date: string) {
  return (
    session.status === "finished" &&
    (!session.evidenceBlock || session.blockStatuses?.[session.evidenceBlock.id] === "completed") &&
    !session.activityOnly &&
    !hasMixedStationSets(session) &&
    session.mode === "normal" &&
    session.recovery?.feeling === "good" &&
    session.recovery.day > session.day &&
    session.recovery.day <= date &&
    session.sets.length > 0 &&
    session.sets.every(comfortableSet)
  );
}
export function removePlannedProgression(lesson: PlannedDay): PlannedDay {
  const condition = lesson.progression;
  if (!condition?.applied) return lesson;
  const items = lesson.items.map((i) => {
    if ((i.kind === "walk" || i.kind === "cardio") && condition.extraMinutes)
      return { ...i, minutes: i.minutes - condition.extraMinutes };
    if (i.kind === "work" && i.reps && condition.extraReps)
      return {
        ...i,
        reps: [i.reps[0], i.reps[1] - condition.extraReps] as [number, number],
      };
    return i;
  });
  const { applied, station, baselineLoad, ...base } = condition;
  return {
    ...lesson,
    items,
    minutes: items.reduce((v, i) => v + i.minutes, 0),
    progression: base,
  };
}
export function lessonForStation(
  lesson: PlannedDay,
  station: Station,
): PlannedDay {
  const previous = lesson.progression?.station;
  return previous && !sameStationSetup(previous, station)
    ? removePlannedProgression(lesson)
    : lesson;
}
export function lessonForActualLoad(
  lesson: PlannedDay,
  load: number | null,
): PlannedDay {
  const condition = lesson.progression;
  return condition?.applied &&
    condition.extraReps &&
    condition.baselineLoad !== load
    ? removePlannedProgression(lesson)
    : lesson;
}
/** 计划中的进阶条件由前两次真实反馈解锁。该方法不改历史，也不写入实际重量或组数。 */
export function releasePlannedProgression(
  lesson: PlannedDay,
  state: CoachState,
  date: string,
): PlannedDay {
  const condition = lesson.progression;
  if (!condition || condition.applied || (lesson.blocks?.length ?? 0) >= 2) return lesson;
  const recent = state.sessions
    .flatMap(exerciseSessions)
    .filter(
      (s) =>
        s.day < date &&
        (!condition.sinceDay || s.day >= condition.sinceDay) &&
        (s.evidenceBlock?.exerciseId ?? s.station?.exerciseId) === condition.activity,
    )
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-2);
  if (
    recent.length !== 2 ||
    recent[0].day === recent[1].day ||
    !recent.every((s) => comfortable(s, date))
  )
    return lesson;
  const [a, b] = recent;
  const sa = a.station!,
    sb = b.station!;
  if (!sameStationSetup(sa, sb)) return lesson;
  if (
    lesson.courseType &&
    (sa.kind === "machine" ||
      condition.activity === "recumbent-bike" ||
      condition.activity === "treadmill-walk") &&
    !sa.setting.trim()
  )
    return lesson;
  const item = lesson.items.find(
    (i) => i.kind === "walk" || i.kind === "cardio" || i.kind === "work",
  );
  if (!item) return lesson;
  if (
    condition.extraMinutes &&
    (item.kind === "walk" || item.kind === "cardio")
  ) {
    if (
      !recent.every((s) =>
        s.sets.some(
          (r) => r.phase === "work" && (r.minutes ?? 0) >= item.minutes,
        ),
      )
    )
      return lesson;
    const minutes = Math.min(
      lesson.budgetMinutes - lesson.minutes,
      condition.extraMinutes,
    );
    if (minutes <= 0) return lesson;
    return {
      ...lesson,
      minutes: lesson.minutes + minutes,
      items: lesson.items.map((i) =>
        i === item ? { ...i, minutes: i.minutes + minutes } : i,
      ),
      progression: {
        ...condition,
        extraMinutes: minutes,
        applied: true,
        station: { ...sb },
      },
    };
  }
  if (!condition.extraReps || !item.reps) return lesson;
  const target = item.reps[1],
    prior = a.sets.filter((r) => r.phase === "work"),
    following = b.sets.filter((r) => r.phase === "work");
  if (!prior.length || !following.length || prior[0].load !== following[0].load)
    return lesson;
  if (sa.kind !== "bodyweight" && (prior[0].load == null || prior[0].load <= 0))
    return lesson;
  if (
    state.decisions[
      JSON.stringify([condition.activity, a.id, a.revision, b.id, b.revision])
    ] === "accept"
  )
    return lesson;
  if (
    !recent.every(
      (s) =>
        s.sets.some((r) => r.phase === "trial") &&
        s.sets.filter((r) => r.phase === "work").length >=
          Math.max(1, s.workGoal) &&
        s.sets
          .filter((r) => r.phase === "work")
          .every((r) => r.reps >= target && r.load === prior[0].load),
    )
  )
    return lesson;
  return {
    ...lesson,
    items: lesson.items.map((i) =>
      i === item
        ? { ...item, reps: [item.reps![0], target + condition.extraReps!] }
        : i,
    ),
    progression: {
      ...condition,
      applied: true,
      station: { ...sb },
      baselineLoad: prior[0].load,
    },
  };
}
