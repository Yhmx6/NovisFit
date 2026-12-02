import type {
  CoachState,
  Profile,
  Station,
  Preference,
  Session,
} from "./coach.ts";
import type { CycleReview } from "./cycleReview.ts";
import type { ActivityId, EquipmentId } from "./knowledge.ts";
import { totalBlockMinutes } from "./multiExercise.ts";
import type { UpgradeStrategy } from "./weekUpgrade.ts";
import { checkSelfAssessment, copySelfAssessment, type SelfAssessment } from "./intakePreferences.ts";
import {
  generateSchemePlan,
  releasePlannedProgression,
  removePlannedProgression,
  validSchemeInputs,
  type SchemeConfirmation,
  type PendingSlot,
} from "./trainingScheme.ts";
import {
  buildTrainingScheme,
  isSchemeConfirmed,
  resolveSchemeEquipment,
  generatePlanV4,
  replacementTemplate,
  withEquipmentContext,
} from "./equipmentPlan.ts";
export {
  buildTrainingScheme,
  confirmSchemeDraft,
  isSchemeConfirmed,
  reconcileSchemeDraft,
  resolveSchemeEquipment,
  resolvePendingPlanSlots,
  withEquipmentContext,
  sessionEquipmentOptions,
} from "./equipmentPlan.ts";
export type { CourseCandidate, EquipmentSlot } from "./equipmentPlan.ts";
export {
  lessonForStation,
  lessonForActualLoad,
  courseMixText,
  schemeCourseMix,
  plannedCourseMix,
} from "./trainingScheme.ts";
export type {
  SchemeConfirmation,
  TrainingScheme,
  SchemeFocus,
} from "./trainingScheme.ts";

export type OnboardingStep = 1 | 2 | 3 | 4;
export type EquipmentChoice = "walk" | "chest-press" | "none" | "unknown";
export type GoalFocus =
  | "habit"
  | "familiarize"
  | "fat-loss"
  | "muscle"
  | "strength"
  | "endurance"
  | "custom";
export const PLAN_RULES_VERSION = 4 as const;
export type PlanRulesVersion = 1 | 2 | 3 | 4;
export type SiteReadiness =
  | "ready"
  | "found"
  | "needs-help"
  | "unavailable"
  | "unknown";
export interface OnboardingDraft extends SelfAssessment {
  step: OnboardingStep;
  /** 没有此标记的草稿沿用先目标、后器械的旧步骤编号。 */
  wizardVersion?: 2 | 3 | 4;
  planMode?: "cycle" | "single";
  renewal?: {
    previousPlanId: string;
    previousFrequency: number;
    lastActivityDay: string | null;
    review: CycleReview | null;
    suggestedFrequency: number | null;
  };
  intensityPreference?: "gentle" | "moderate" | "challenging";
  schemeConfirmation?: SchemeConfirmation;
  siteReadiness?: Partial<Record<EquipmentId, SiteReadiness>>;
  sessionChoices?: Record<string, ActivityId>;
  sessionReadiness?: Record<
    string,
    { equipmentId: EquipmentId; status: SiteReadiness }
  >;
  firstVisitDate?: string;
  equipmentExperience?: Partial<Record<EquipmentId, "ready" | "needs-help">>;
  activityPreferences?: Preference[];
  sessionAlternatives?: Record<string, ActivityId>;
  name: string;
  adult: boolean | null;
  sex: "unspecified" | "female" | "male" | "other";
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  bodyFatPct: number | null;
  waistCm: number | null;
  sleepHours: number | null;
  health: "" | "ready" | "limited" | "unwell" | "unsure";
  limitations: string;
  limitationsStatus: "" | "none" | "yes" | "unsure";
  movementDifficulty: string;
  concerns: string;
  walkFirstVisit?: boolean;
  /** 日常活动习惯。器械操作经验独立保存。 */
  experience: "unspecified" | "new" | "some" | "regular" | "returning";
  machineExperience: "unspecified" | "new" | "assisted" | "independent";
  goalFocus: GoalFocus;
  trainingPreference: "unspecified" | "cardio" | "strength" | "balanced";
  goal: string;
  goalStatement: string;
  goalDate: string;
  goalStatus: "undecided" | "stated" | "temporary-confirmed";
  startDate: string;
  weeks: number;
  frequency: number;
  days: number[];
  minutes: number | null;
  timeSlot: "morning" | "afternoon" | "evening" | "flexible";
  equipment: EquipmentChoice[];
  machineReadiness: "unknown" | "needs-help" | "ready";
  visitStage: "outline" | "equipment";
  customEquipment: string[];
  basedOnPlanId?: string | null;
}
export interface PlanItem {
  id: string;
  exerciseId: ActivityId;
  title: string;
  kind: "warmup" | "walk" | "cardio" | "trial" | "work";
  minutes: number;
  sets: number;
  reps: [number, number] | null;
  restSeconds: number;
  note: string;
}
export interface ExerciseBlock {
  id: string;
  exerciseId: ActivityId;
  title: string;
  kind: "strength" | "cardio";
  workGoal: number;
  reps?: [number, number] | null;
  minutes?: number | null;
  restSeconds: number;
  requiresTrial?: boolean;
}
export interface PlannedDay {
  upgradeStrategy?: UpgradeStrategy;
  blocks?: ExerciseBlock[];
  blocksRevision?: string;
  courseType?: "aerobic" | "strength" | "familiarity";
  date: string;
  originalDate: string;
  week: number;
  title: string;
  minutes: number;
  budgetMinutes: number;
  items: PlanItem[];
  progression?: {
    activity: ActivityId;
    extraMinutes?: number;
    extraReps?: number;
    sinceDay?: string;
    applied?: boolean;
    station?: Station;
    baselineLoad?: number | null;
    note: string;
  };
}
export interface TrainingPlan {
  id: string;
  rulesVersion: PlanRulesVersion;
  mode: "training" | "guidance";
  summary: string;
  guidanceReason: "health" | "equipment" | "time" | null;
  startDate: string;
  endDate: string;
  weeks: number;
  goal: string;
  frequency: number;
  minutes: number;
  days: PlannedDay[];
  input: OnboardingDraft;
  pendingSlots?: PendingSlot[];
  siteRevision?: string;
  lastUpgrade?: {
    revision: string;
    sourceRevision: string;
    appliedAt: string;
    targetWeekStart: string;
    targetWeekEnd: string;
    strategy: UpgradeStrategy;
    strategyLabel: string;
    dates: string[];
  };
}
export function createOnboardingDraft(
  today: string,
  profile?: Profile | null,
): OnboardingDraft {
  const days = profile?.days.length ? [...profile.days] : [];
  return {
    step: 1,
    wizardVersion: 4,
    planMode: "cycle",
    intensityPreference: "gentle",
    name: profile?.name ?? "",
    ...(profile && copySelfAssessment(profile)),
    adult: null,
    sex: "unspecified",
    age: null,
    heightCm: null,
    weightKg: null,
    bodyFatPct: null,
    waistCm: null,
    sleepHours: null,
    health: "",
    limitations: "",
    limitationsStatus: "",
    movementDifficulty: "",
    concerns: "",
    walkFirstVisit: false,
    experience: "unspecified",
    machineExperience: "unspecified",
    goalFocus: profile?.goal ? "custom" : "habit",
    trainingPreference: "unspecified",
    goal: profile?.goal ?? "",
    goalStatus: profile?.goal ? "stated" : "undecided",
    goalStatement: "",
    goalDate: "",
    startDate: today,
    weeks: 4,
    frequency: days.length || 2,
    days,
    minutes: profile?.minutes ?? null,
    timeSlot: "flexible",
    equipment: [],
    machineReadiness: "unknown",
    visitStage: "outline",
    customEquipment: [],
    basedOnPlanId: null,
  };
}
/** 使用 UTC 的日历日算术，避免夏令时或浏览器时区改变周期长度。 */
function dateValue(day: string): Date {
  return new Date(day + "T12:00:00Z");
}
function isDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = dateValue(day);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
  );
}
function addDays(day: string, count: number): string {
  const date = dateValue(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
function within(
  value: number | null,
  min: number,
  max: number,
  whole = false,
): boolean {
  return (
    value !== null &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    (!whole || Number.isInteger(value))
  );
}
// V1 校验及以下排课算法是事件格式的一部分。发布新的处方或校验条件时新增版本，保留此路径。
function checkStepV1(
  draft: OnboardingDraft,
  step: OnboardingStep,
): string | null {
  if (step === 4) {
    return (
      checkStepV1(draft, 1) ?? checkStepV1(draft, 2) ?? checkStepV1(draft, 3)
    );
  }
  if (step === 1) {
    if (draft.name.trim().length > 60) return "请将称呼控制在 60 字以内。";
    if (!["unspecified", "female", "male", "other"].includes(draft.sex))
      return "请选择有效的性别选项，或暂不填写。";
    if (draft.age !== null && !within(draft.age, 1, 120, true))
      return "请核对年龄。";
    if (
      draft.age !== null &&
      typeof draft.adult === "boolean" &&
      draft.adult !== draft.age >= 18
    )
      return "填写的年龄与成年选项不一致，请核对。";
    if (draft.age === null && typeof draft.adult !== "boolean")
      return "请确认年龄或是否已成年。";
    if (!["ready", "limited", "unwell", "unsure"].includes(draft.health))
      return "请选择当前身体与活动状况。";
    if (!["new", "some", "regular", "returning"].includes(draft.experience))
      return "请选择训练经验。";
    if (draft.heightCm !== null && !within(draft.heightCm, 50, 250))
      return "请核对身高，或留空。";
    if (draft.weightKg !== null && !within(draft.weightKg, 15, 350))
      return "请核对体重，或留空。";
    if (draft.bodyFatPct !== null && !within(draft.bodyFatPct, 1, 75))
      return "请核对体脂率，或留空。";
    if (draft.sleepHours !== null && !within(draft.sleepHours, 0, 24))
      return "请核对睡眠小时数，或留空。";
    if (draft.limitations.trim().length > 500)
      return "请将活动限制简写在 500 字以内。";
    return null;
  }
  if (step === 2) {
    if (
      !["unspecified", "cardio", "strength", "balanced"].includes(
        draft.trainingPreference,
      )
    )
      return "请选择训练形式偏好，也可以暂不选择。";
    if (
      !["habit", "strength", "endurance", "custom"].includes(draft.goalFocus) ||
      !draft.goal.trim() ||
      draft.goal.trim().length > 240
    )
      return "请填写本周期的训练目标（最多 240 字）。";
    if (!isDay(draft.startDate) || !within(draft.weeks, 1, 52, true))
      return "请选择开始日期和 1 至 52 周的周期。";
    if (
      !within(draft.frequency, 1, 7, true) ||
      draft.days.length !== draft.frequency ||
      new Set(draft.days).size !== draft.frequency ||
      !draft.days.every((d) => within(d, 0, 6, true))
    ) {
      return "所选星期数需要与每周训练次数相同。";
    }
    if (!within(draft.minutes, 1, 240, true))
      return "请填写单次可用的分钟数（1 至 240）。";
    if (
      !["morning", "afternoon", "evening", "flexible"].includes(draft.timeSlot)
    )
      return "请选择训练时段。";
    return null;
  }
  if (!Array.isArray(draft.equipment) || !Array.isArray(draft.customEquipment))
    return "请填写现场器械。";
  if (
    draft.equipment.some(
      (e) => !["walk", "chest-press", "none", "unknown"].includes(e),
    )
  )
    return "器械选项无效。";
  const equipment = new Set(draft.equipment);
  const custom = draft.customEquipment.map((s) => s.trim()).filter(Boolean);
  if (!equipment.size && !custom.length)
    return "请确认现场器械，也可以选择没有或还认不出。";
  if (
    (equipment.has("none") || equipment.has("unknown")) &&
    (equipment.size > 1 || custom.length > 0)
  ) {
    return "没有器械或还认不出时，请单独选择这一项。";
  }
  if (custom.length > 20 || custom.some((name) => name.length > 80))
    return "自填器械最多 20 项，每项不超过 80 字。";
  return null;
}
function checkStepV2(
  draft: OnboardingDraft,
  step: OnboardingStep,
): string | null {
  if (step === 4)
    return (
      checkStepV2(draft, 1) ?? checkStepV2(draft, 2) ?? checkStepV2(draft, 3)
    );
  if (step === 1) {
    if (draft.age !== null && !within(draft.age, 1, 120, true))
      return "请核对年龄，或留空。";
    if (draft.adult !== null && typeof draft.adult !== "boolean")
      return "成年选项无效。";
    if (
      draft.age !== null &&
      typeof draft.adult === "boolean" &&
      draft.adult !== draft.age >= 18
    )
      return "填写的年龄与成年选项不一致，请核对。";
    if (
      !["", "ready", "limited", "unwell", "unsure"].includes(draft.health) ||
      !["", "none", "yes", "unsure"].includes(draft.limitationsStatus)
    )
      return "请核对身体情况与活动限制选项。";
    if (
      !["unspecified", "new", "some", "regular", "returning"].includes(
        draft.experience,
      ) ||
      !["unspecified", "new", "assisted", "independent"].includes(
        draft.machineExperience,
      )
    )
      return "请核对日常活动和器械使用经验。";
    if (!["unspecified", "female", "male", "other"].includes(draft.sex))
      return "请选择有效的性别选项，或暂不填写。";
    if (draft.name.trim().length > 60) return "请将称呼控制在 60 字以内。";
    for (const [value, min, max, label] of [
      [draft.heightCm, 50, 250, "身高"],
      [draft.weightKg, 15, 350, "体重"],
      [draft.bodyFatPct, 1, 75, "体脂率"],
      [draft.waistCm, 20, 300, "腰围"],
      [draft.sleepHours, 0, 24, "睡眠时长"],
    ] as const) {
      if (value !== null && !within(value, min, max))
        return "请核对" + label + "，或留空。";
    }
    if (
      [draft.concerns, draft.movementDifficulty, draft.limitations].some(
        (value) => value.trim().length > 500,
      )
    )
      return "每项说明请控制在 500 字以内。";
    if (
      draft.walkFirstVisit !== undefined &&
      typeof draft.walkFirstVisit !== "boolean"
    )
      return "请核对第一次到馆的安排。";
    return null;
  }
  if (step === 3) {
    if (
      !["habit", "strength", "endurance", "custom"].includes(draft.goalFocus) ||
      !["undecided", "stated", "temporary-confirmed"].includes(draft.goalStatus)
    )
      return "请核对目标选项。";
    if (
      draft.goal.trim().length > 240 ||
      draft.goalStatement.trim().length > 500
    )
      return "目标简写最多 240 字，自述最多 500 字。";
    if (draft.goalDate && !isDay(draft.goalDate))
      return "目标日期无效，可留空稍后补。";
    if (draft.startDate && !isDay(draft.startDate))
      return "开始日期无效，可留空稍后补。";
    if (
      !within(draft.weeks, 1, 52, true) ||
      !within(draft.frequency, 1, 7, true)
    )
      return "周期为 1 至 52 周，每周可选 1 至 7 次。";
    if (
      draft.days.length > draft.frequency ||
      new Set(draft.days).size !== draft.days.length ||
      !draft.days.every((d) => within(d, 0, 6, true))
    )
      return "所选星期超过每周次数，或包含重复的星期。";
    if (draft.minutes !== null && !within(draft.minutes, 1, 240, true))
      return "单次时长可留待确认，已知时请输入 1 至 240 分钟。";
    if (
      !["morning", "afternoon", "evening", "flexible"].includes(
        draft.timeSlot,
      ) ||
      !["unspecified", "cardio", "strength", "balanced"].includes(
        draft.trainingPreference,
      )
    )
      return "请核对训练时段和形式偏好。";
    return null;
  }
  if (
    !["unknown", "needs-help", "ready"].includes(draft.machineReadiness) ||
    !["outline", "equipment"].includes(draft.visitStage)
  )
    return "请核对现场器械设置。";
  return checkStepV1(draft, 3);
}
/** 只补老稿中没有的数据结构，曾选“有机器”不代表已经会操作。 */
export function checkOnboardingStep(
  draft: OnboardingDraft,
  step: OnboardingStep,
): string | null {
  const assessmentError = checkSelfAssessment(draft);
  if (assessmentError) return assessmentError;
  if (draft.wizardVersion !== 3 && draft.wizardVersion !== 4)
    return checkStepV2(draft, step);
  if (step === 1) return checkStepV2(draft, 1);
  if (step === 2 || step === 3)
    return (
      checkStepV2(draft, 1) ?? validSchemeInputs(draft, step === 2)[0] ?? null
    );
  return (
    checkStepV2(draft, 1) ?? resolveSchemeEquipment(draft).pending[0] ?? null
  );
}
export function upgradeOnboardingDraft(
  draft: OnboardingDraft,
  confirmed = false,
): OnboardingDraft {
  if (draft.goalStatus !== undefined && draft.machineReadiness !== undefined)
    return structuredClone(draft);
  const baseline = createOnboardingDraft(draft.startDate);
  delete baseline.wizardVersion;
  delete baseline.planMode;
  delete baseline.intensityPreference;
  const statedGoal =
    !!draft.goal?.trim() && (confirmed || draft.goalFocus === "custom");
  return {
    ...baseline,
    ...structuredClone(draft),
    goalStatus: draft.goalStatus ?? (statedGoal ? "stated" : "undecided"),
    visitStage:
      draft.visitStage ??
      (draft.step >= 3 && (draft.step === 4 || draft.equipment.length > 0)
        ? "equipment"
        : "outline"),
    machineReadiness: draft.machineReadiness ?? "unknown",
  };
}
/** 只迁移未完成的向导位置。计划快照及历史事件继续使用原来的步骤数据。 */
export function resumeOnboardingDraft(draft: OnboardingDraft): OnboardingDraft {
  const next = upgradeOnboardingDraft(draft);
  if (draft.wizardVersion === 4) {
    if (next.step === 4 && !isSchemeConfirmed(next)) next.step = 3;
    return next;
  }
  // 前版的第四步是预览，没有第三版的方案确认记录。保留填写值，请用户重新确认课程意图。
  next.step =
    draft.wizardVersion === 3
      ? (Math.min(3, draft.step) as OnboardingStep)
      : draft.step === 1
        ? 1
        : draft.step === 4 ||
            (draft.wizardVersion !== 2 &&
              draft.step === 3 &&
              !validSchemeInputs(next).length)
          ? 3
          : 2;
  next.wizardVersion = 4;
  next.planMode ??= "cycle";
  next.intensityPreference ??= "gentle";
  delete next.schemeConfirmation;
  delete next.sessionAlternatives;
  delete next.siteReadiness;
  return next;
}
export function draftForEditing(
  state: CoachState,
  today: string,
): OnboardingDraft {
  if (state.onboarding)
    return withEquipmentContext(resumeOnboardingDraft(state.onboarding), state);
  if (!state.plan)
    return withEquipmentContext(
      createOnboardingDraft(today, state.profile),
      state,
    );
  const draft = resumeOnboardingDraft(
    upgradeOnboardingDraft(state.plan.input, true),
  );
  draft.step = 1;
  delete draft.schemeConfirmation;
  delete draft.sessionAlternatives;
  delete draft.sessionChoices;
  delete draft.sessionReadiness;
  delete draft.firstVisitDate;
  delete draft.siteReadiness;
  delete draft.renewal;
  draft.basedOnPlanId = state.plan.id;
  const pendingMoved = state.changes.some(
    (c) => c.planId === state.plan?.id && c.toDay && c.toDay >= today,
  );
  if (state.plan.endDate < today && !pendingMoved) {
    const previous = state.plan;
    const review = state.cycleReviews?.[previous.id] ?? null;
    const actual = state.sessions.filter(
      (s) =>
        s.planId === previous.id &&
        s.day <= today &&
        (s.activityOnly || s.sets.length > 0 || (s.walkWarmupMinutes ?? 0) > 0),
    );
    const lastActivityDay =
      actual
        .map((s) => s.day)
        .sort()
        .at(-1) ?? null;
    draft.renewal = {
      previousPlanId: previous.id,
      previousFrequency: previous.frequency,
      lastActivityDay,
      review: review ? { ...review } : null,
      suggestedFrequency:
        previous.input.planMode !== "single" &&
        previous.frequency > 1 &&
        review?.frequency === "too-often"
          ? previous.frequency - 1
          : null,
    };
    draft.startDate = today;
  }
  return withEquipmentContext(draft, state);
}
function safetyReason(d: OnboardingDraft): string | null {
  if (d.adult === false || (d.age !== null && d.age < 18))
    return "当前入门训练面向成年人。可以先熟悉器械资料。";
  if (
    d.health !== "ready" ||
    (d.limitations &&
      !/^(无|暂无|没有|无已知限制|无活动限制|没有限制|无特殊限制)[。.]?$/.test(
        d.limitations.trim(),
      ))
  )
    return "先请专业人员核对当前身体情况和活动限制。这份计划保留资料与目标，暂停安排自主训练。";
  return null;
}
const V1_WALK_MINUTES = 15;
export const WALK_MINUTES = V1_WALK_MINUTES;
function warmup(minutes: number): PlanItem {
  return {
    id: "walk-warmup",
    exerciseId: "walk",
    title: "平地步行热身",
    kind: "warmup",
    minutes,
    sets: 1,
    reps: null,
    restSeconds: 0,
    note: "轻松走 " + minutes + " 分钟热身。",
  };
}
type ScheduledDraft = OnboardingDraft & { minutes: number };
function strengthDay(d: ScheduledDraft, hasWalk: boolean): PlanItem[] {
  const wantsTwo =
    d.goalFocus === "strength" ||
    d.trainingPreference === "strength" ||
    d.experience === "regular" ||
    d.experience === "some";
  const sets = wantsTwo && d.minutes >= (hasWalk ? 24 : 9) ? 2 : 1;
  const restSeconds = 90;
  const workMinutes = sets === 2 ? 6 : 3;
  const warmMinutes = hasWalk
    ? Math.min(V1_WALK_MINUTES, d.minutes - 3 - workMinutes)
    : 0;
  return [
    ...(warmMinutes > 0 ? [warmup(warmMinutes)] : []),
    {
      id: "press-trial",
      exerciseId: "chest-press",
      title: "推胸机轻档试做",
      kind: "trial",
      minutes: 3,
      sets: 1,
      reps: [1, 5],
      restSeconds: 60,
      note: "核对本机座椅、插销和回位方式，从可控的轻档开始。",
    },
    {
      id: "press-work",
      exerciseId: "chest-press",
      title: "坐姿器械推胸",
      kind: "work",
      minutes: workMinutes,
      sets,
      reps: [8, 10],
      restSeconds,
      note: "只在试做舒适后继续。重量看本机刻度，以实际完成数为准，组间可延长休息。",
    },
  ];
}
function generatePlanV1(draft: OnboardingDraft, id: string): TrainingPlan {
  const problem = checkStepV1(draft, 4);
  if (problem) throw new Error(problem);
  // V1 的完整校验已验证整数时长。
  const input = structuredClone(draft) as ScheduledDraft;
  input.name = input.name.trim();
  input.goal = input.goal.trim();
  input.limitations = input.limitations.trim();
  input.days.sort((a, b) => a - b);
  input.equipment = [...new Set(input.equipment)];
  input.customEquipment = [
    ...new Set(input.customEquipment.map((n) => n.trim()).filter(Boolean)),
  ];
  const health = safetyReason(input);
  const hasWalk = input.equipment.includes("walk");
  const hasPress = input.equipment.includes("chest-press");
  const missing = !hasWalk && !hasPress;
  const tooShort = !hasWalk && hasPress && input.minutes < 6;
  const blocked =
    health ??
    (missing
      ? "尚未确认安全的平地走道或受支持的推胸机。可先看资料，确认场地后再修订计划。"
      : tooShort
        ? "当前只确认了推胸机，可用时间不足以安排调节、试做和一组练习。可增加时长或补充可用走道。"
        : null);
  const plan: TrainingPlan = {
    id,
    rulesVersion: 1,
    mode: blocked ? "guidance" : "training",
    summary: blocked ?? "",
    guidanceReason: health
      ? "health"
      : missing
        ? "equipment"
        : tooShort
          ? "time"
          : null,
    startDate: input.startDate,
    endDate: addDays(input.startDate, input.weeks * 7 - 1),
    weeks: input.weeks,
    goal: input.goal,
    frequency: input.frequency,
    minutes: input.minutes,
    input,
    days: [],
  };
  if (blocked) return plan;
  const machine = hasPress && input.minutes >= 6;
  const preference =
    input.trainingPreference === "unspecified"
      ? input.goalFocus === "strength"
        ? "strength"
        : input.goalFocus === "endurance"
          ? "cardio"
          : "balanced"
      : input.trainingPreference;
  const machineDaysPerWeek = preference === "strength" || !hasWalk ? 2 : 1;
  let lastStrengthOffset = -7;
  for (let week = 1; week <= input.weeks; week++) {
    let used = 0;
    let visit = 0;
    for (let index = 0; index < 7; index++) {
      const offset = (week - 1) * 7 + index;
      const date = addDays(input.startDate, offset);
      if (!input.days.includes(dateValue(date).getUTCDay())) continue;
      const wantsMachine =
        !hasWalk ||
        preference === "strength" ||
        (preference === "cardio"
          ? input.frequency >= 3 && visit > 0
          : input.frequency === 1
            ? week % 2 === 0
            : visit % 2 === 1);
      const strength =
        machine &&
        used < machineDaysPerWeek &&
        offset - lastStrengthOffset >= 2 &&
        wantsMachine;
      visit++;
      if (!strength && !hasWalk) continue;
      const items = strength
        ? strengthDay(input, hasWalk)
        : [warmup(Math.min(V1_WALK_MINUTES, input.minutes))];
      if (strength) {
        lastStrengthOffset = offset;
        used++;
      }
      plan.days.push({
        date,
        originalDate: date,
        week,
        title: strength ? "器械入门 · 坐姿推胸" : "轻松步行",
        minutes: items.reduce((sum, item) => sum + item.minutes, 0),
        budgetMinutes: input.minutes,
        items,
      });
    }
  }
  plan.summary =
    "选择每周 " +
    input.frequency +
    " 个时段，本周期安排 " +
    plan.days.length +
    " 课。" +
    (plan.days.length < input.weeks * input.frequency
      ? "仅有同一台推胸机时，其余时段留作恢复。"
      : "");
  return plan;
}
export interface CycleDraftOverview {
  goal: string;
  startDate: string | null;
  endDate: string | null;
  weeks: number;
  frequency: number;
  days: number[];
  minutes: number | null;
  timeSlot: OnboardingDraft["timeSlot"];
  slots: { date: string; week: number }[];
  pending: string[];
  canConfirm: boolean;
}
export function hasReportedLimitation(text: string): boolean {
  return (
    !!text.trim() &&
    !/^(无|暂无|没有|无已知限制|无活动限制|没有限制|无特殊限制)[。.]?$/.test(
      text.trim(),
    )
  );
}
/** 这里仅列出用户的可用时段。尚未明确的日期不会被换算成具体训练课。 */
function legacyCycleOverview(draft: OnboardingDraft): CycleDraftOverview {
  const d = upgradeOnboardingDraft(draft);
  const invalid = checkStepV2(d, 4);
  const pending: string[] = invalid ? [invalid] : [];
  if (d.adult !== true && !(d.age !== null && d.age >= 18))
    pending.push(
      d.adult === false || (d.age !== null && d.age < 18)
        ? "当前自主训练只适用于成年人。"
        : "确认已成年，或填写年龄。",
    );
  if (!d.health || d.health === "unsure")
    pending.push("确认当前身体状态，可稍后补充。");
  else if (d.health !== "ready")
    pending.push("当前有身体不适或活动限制，请先由专业人员核对适合的活动。");
  if (d.limitationsStatus !== "none" || hasReportedLimitation(d.limitations))
    pending.push(
      d.limitationsStatus === "yes" || hasReportedLimitation(d.limitations)
        ? "请先核对已有活动限制或专业建议。"
        : "请确认目前是否有活动限制。",
    );
  const statedGoal = d.goal.trim() || d.goalStatement.trim().slice(0, 240);
  if (d.goalStatus === "undecided" || !statedGoal)
    pending.push("写下或选择本周期目标，也可以确认一个临时目标。");
  if (!d.startDate) pending.push("补充周期开始日期。");
  if (d.days.length !== d.frequency) pending.push("补足每周可去的具体星期。");
  if (d.minutes === null) pending.push("确认一堂课可用的分钟数。");
  const hasWalk = d.equipment.includes("walk");
  const hasMachine =
    d.equipment.includes("chest-press") && d.machineReadiness === "ready";
  if (!hasWalk && !hasMachine)
    pending.push(
      d.equipment.includes("chest-press")
        ? "请先请人演示并确认自己会安全调节这台推胸机，或确认可用的平地走道。"
        : "到场后确认可用的安全走道或自己会操作的推胸机。",
    );
  else if (d.visitStage !== "equipment")
    pending.push("到馆时请确认现场条件，再生成具体训练课。");
  if (!hasWalk && hasMachine && d.minutes !== null && d.minutes < 6)
    pending.push("已确认的机器至少需预留 6 分钟用于调节、试做与练习。");
  if (d.walkFirstVisit && !hasWalk)
    pending.push(
      "你想第一次先走一走。到场后请确认有安全走道，也可以回到画像更改首课偏好。",
    );
  const startDate = isDay(d.startDate) ? d.startDate : null;
  const knownWeeks = within(d.weeks, 1, 52, true);
  const endDate =
    startDate && knownWeeks ? addDays(startDate, d.weeks * 7 - 1) : null;
  const slots: CycleDraftOverview["slots"] = [];
  if (startDate && endDate) {
    for (let offset = 0; offset < d.weeks * 7; offset++) {
      const date = addDays(startDate, offset);
      if (d.days.includes(dateValue(date).getUTCDay()))
        slots.push({ date, week: Math.floor(offset / 7) + 1 });
    }
  }
  return {
    goal: d.goalStatus === "undecided" ? d.goalStatement.trim() : statedGoal,
    startDate,
    endDate,
    weeks: d.weeks,
    frequency: d.frequency,
    days: [...new Set(d.days)].sort((a, b) => a - b),
    minutes: d.minutes,
    timeSlot: d.timeSlot,
    slots,
    pending,
    canConfirm: !pending.length,
  };
}
export function cycleDraftOverview(draft: OnboardingDraft): CycleDraftOverview {
  if (draft.wizardVersion !== 3 && draft.wizardVersion !== 4)
    return legacyCycleOverview(draft);
  return {
    ...buildTrainingScheme(draft),
    days: [...draft.days],
    timeSlot: draft.timeSlot,
  };
}
/** V2 仅在用户确认年龄、限制、目标、时间及当前现场条件后编制处方。 */
function generatePlanV2(draft: OnboardingDraft, id: string): TrainingPlan {
  const d = upgradeOnboardingDraft(draft);
  const overview = legacyCycleOverview(d);
  if (!overview.canConfirm) throw new Error(overview.pending.join(" "));
  const usable = d.equipment.filter(
    (e) => e !== "chest-press" || d.machineReadiness === "ready",
  );
  // V1 的动作模板保持冻结。V2 依现场机器能力选起步组数，不从日常活动习惯推算器械经验。
  const prescription = generatePlanV1(
    {
      ...d,
      goal: overview.goal,
      equipment: usable,
      experience: d.machineExperience === "independent" ? "some" : "new",
    },
    id,
  );
  const firstDay = prescription.days[0];
  if (d.walkFirstVisit && firstDay) {
    const firstWalk = warmup(Math.min(V1_WALK_MINUTES, firstDay.budgetMinutes));
    prescription.days[0] = {
      ...firstDay,
      title: "轻松步行",
      minutes: firstWalk.minutes,
      items: [firstWalk],
    };
  }
  return {
    ...prescription,
    rulesVersion: 2,
    input: {
      ...d,
      name: d.name.trim(),
      goal: overview.goal,
      goalStatement: d.goalStatement.trim(),
      limitations: d.limitations.trim(),
      concerns: d.concerns.trim(),
      movementDifficulty: d.movementDifficulty.trim(),
      days: prescription.input.days,
      equipment: [...new Set(d.equipment)],
      customEquipment: prescription.input.customEquipment,
    },
  };
}
/** 只认受支持的版本与原始输入，调用方不能注入自定训练处方。 */
export function generatePlan(
  draft: OnboardingDraft,
  id = "preview",
  version: PlanRulesVersion = PLAN_RULES_VERSION,
  asOf?: string,
): TrainingPlan {
  if (version === 1) return generatePlanV1(draft, id);
  if (version === 2) return generatePlanV2(draft, id);
  if (version === 3) {
    const invalid = checkStepV2(draft, 1);
    if (invalid) throw new Error(invalid);
    return generateSchemePlan(draft, id, asOf);
  }
  if (version === 4) {
    const invalid = checkStepV2(draft, 1);
    if (invalid) throw new Error(invalid);
    return generatePlanV4(draft, id, asOf);
  }
  throw new Error("不支持此排课规则版本，请使用能读取该版本的应用。");
}
/** 变更依发生顺序迁移，避免将上一个确认版本的改期套入新计划。 */
export function plannedDayFor(
  state: CoachState,
  day: string,
): PlannedDay | null {
  const plan = state.plan;
  if (!plan || plan.mode !== "training") return null;
  const dates = new Map(
    plan.days.map((lesson) => [lesson.originalDate, lesson]),
  );
  for (const change of state.changes) {
    if (change.planId !== plan.id || !change.toDay) continue;
    const lesson = dates.get(change.day);
    if (!lesson) continue;
    dates.delete(change.day);
    dates.set(change.toDay, { ...lesson, date: change.toDay });
  }
  const lesson = dates.get(day);
  return lesson && plan.rulesVersion >= 3
    ? releasePlannedProgression(lesson, state, day)
    : (lesson ?? null);
}

export function hasAdjustableLesson(state: CoachState, day: string): boolean {
  const today = state.sessions.filter((session) => session.day === day);
  if (today.some((session) => session.status === "active")) return true;
  const skipped = state.changes.some(
    (change) => change.day === day && change.skip && change.planId === state.plan?.id,
  );
  return !today.length && !skipped && !!plannedDayFor(state, day);
}

/** 保留训练动作和现场约束。缩时先压缩剩余组数与选做热身，再决定能否开课。 */
export function adaptPlannedDay(
  lesson: PlannedDay,
  minutes: number,
  lighter: boolean,
): PlannedDay | null {
  const budget = Math.min(lesson.budgetMinutes, minutes);
  if (budget < 1) return null;
  if (lesson.blocks && lesson.blocks.length >= 2) {
    const estimate = totalBlockMinutes(lesson.blocks);
    if (!lighter && budget >= estimate)
      return { ...lesson, minutes: estimate, budgetMinutes: budget };
    // 时间或恢复状态有变，沿用该课原来的单动作降量规则。
    const { blocks, ...original } = lesson;
    lesson = { ...original, minutes: original.items.reduce((n, item) => n + item.minutes, 0) };
  }
  if (lighter || budget < lesson.minutes)
    lesson = removePlannedProgression(lesson);
  if (!lighter && lesson.minutes <= budget)
    return { ...lesson, budgetMinutes: budget };
  const timed = lesson.items.find(
    (i) => i.kind === "walk" || i.kind === "cardio",
  );
  if (timed) {
    const target = Math.min(
      budget,
      timed.minutes,
      lighter ? Math.max(1, Math.ceil(timed.minutes / 2)) : timed.minutes,
    );
    return {
      ...lesson,
      minutes: target,
      budgetMinutes: budget,
      items: [{ ...timed, minutes: target }],
    };
  }
  const work = lesson.items.find((i) => i.kind === "work");
  const trial = lesson.items.find((i) => i.kind === "trial");
  const walk = lesson.items.find((i) => i.kind === "warmup");
  let items: PlanItem[];
  if (!work || !trial || budget < 6) {
    if (!walk) return null;
    items = [warmup(Math.min(walk.minutes, budget))];
  } else {
    const numSets =
      lighter || budget < trial.minutes + work.minutes ? 1 : work.sets;
    const main = {
      ...work,
      sets: numSets,
      minutes: numSets === 1 ? 3 : work.minutes,
    };
    const remaining = budget - trial.minutes - main.minutes;
    items = [
      ...(walk && remaining > 0
        ? [warmup(Math.min(walk.minutes, remaining))]
        : []),
      trial,
      main,
    ];
  }
  return {
    ...lesson,
    budgetMinutes: budget,
    minutes: items.reduce((sum, item) => sum + item.minutes, 0),
    items,
  };
}
export function replaceSessionActivity(
  state: CoachState,
  session: Session,
  id: ActivityId,
): PlannedDay {
  const template = replacementTemplate(state, session, id);
  const lesson = adaptPlannedDay(
    template,
    template.budgetMinutes,
    session.mode === "short" || session.mode === "light",
  );
  if (!lesson) throw new Error("当堂剩余时间不足以完成这一项。");
  return lesson;
}
