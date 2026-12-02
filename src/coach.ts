/** 训练事实由用户提交。所有规则只读取传入状态和事件，不读取系统时钟或外部模型。 */
import { activeSessionBlock, adjustmentReasons, comfortableSet, currentBlockSets, currentStationSets, hasMixedStationSets, mainExercise, matchesActivity, needsReturnCheck, plannedNextStep, sameStationSetup } from "./sessionRules.ts";
import { buildMultiExerciseBlocks, nextPendingBlockIndex, reorderSessionBlocks, totalBlockMinutes } from "./multiExercise.ts";
import { dayBlockPlanningContext } from "./dayBlockPlan.ts";
import { buildNextWeekUpgrade, type UpgradeStrategy } from "./weekUpgrade.ts";
import { stableValue } from "./stableValue.ts";
import { summarize } from "./trainingScheme.ts";
import { exerciseSessions, type ExerciseSession } from "./blockEvidence.ts";
import { prepareNextSet } from "./setPreparation.ts";
import type { SetStability } from "./setTuning.ts";
import type { ActivityId } from "./knowledge.ts";
import { checkSelfAssessment, copySelfAssessment, type SelfAssessment } from "./intakePreferences.ts";
export { needsReturnCheck, sameStationSetup } from "./sessionRules.ts";
import {
  adaptPlannedDay,
  generatePlan,
  lessonForActualLoad,
  lessonForStation,
  replaceSessionActivity,
  confirmSchemeDraft,
  withEquipmentContext,
  reconcileSchemeDraft,
  resolvePendingPlanSlots,
  isSchemeConfirmed,
  checkOnboardingStep,
  plannedDayFor,
  PLAN_RULES_VERSION,
  WALK_MINUTES,
} from "./planning.ts";
import {
  saveCycleReview,
  type CycleReview,
  type CycleReviewCommand,
} from "./cycleReview.ts";
import type {
  ExerciseBlock,
  OnboardingDraft,
  PlannedDay,
  TrainingPlan,
  PlanRulesVersion,
} from "./planning.ts";
import {
  recordMeasurement,
  type Measurement,
  type RecordMeasurement,
} from "./measurements.ts";
export type Unit = "kg" | "lb" | "level" | "none";
export type Feel = "easy" | "steady" | "hard" | "unstable" | "unsure";
export type Pain = "none" | "local" | "urgent";
export type RecoveryFeeling = "good" | "sore" | "pain" | "unwell";
export type Reason = "time" | "sleep" | "fatigue" | "illness" | "pain";
export type PreferenceChoice = "today" | "less" | "learn" | "reset";
export type TrainingMode = "normal" | "short" | "light" | "rest" | "moved";
export interface Profile extends SelfAssessment {
  name: string;
  goal: string;
  minutes: number;
  days: number[];
}
export interface Station {
  id: string;
  label: string;
  exerciseId: string;
  kind: "machine" | "bodyweight" | "cardio" | "freeweight";
  setting: string;
  unit: Unit;
  increment?: number;
  /** 助力器械方向相反，未校准的设备也只记实绩。 */
  direction?: "resistance" | "assistance" | "unknown";
}
export interface SetInput {
  blockId?: string;
  phase: "warmup" | "trial" | "work";
  reps: number;
  load: number | null;
  feel: Feel;
  stability?: SetStability;
  pain: Pain;
  /** 步行按分钟记录。此时 reps=0、load=null，步行不参与重量进阶。 */
  minutes?: number;
  /** 界面在记组时回传所见的器械 ID，以发现另一标签页先换机的情况。 */
  expectedStationId?: string;
  expectedRevision?: string;
  /** V3 用户确认已练过、但没有看清实际重量。 */
  loadUnknown?: true;
}
export interface LoggedSet extends SetInput {
  id: string;
  at: string;
  /** V3 每组绑定当时的设备、单位及设置。旧组使用该堂 station。 */
  station?: Station;
}
export interface Session {
  blocks?: ExerciseBlock[];
  activeBlockIndex?: number;
  blockStations?: Record<string, Station>;
  blockStatuses?: Record<string, "pending" | "completed" | "skipped">;
  /** 换项后，上一趟留下的组只计入实绩，不再弹出该组的微调提示。 */
  blockEntrySetId?: string;
  executionVersion?: 3;
  planRulesVersion?: 4;
  returnedAfterHealthCheck?: true;
  skipped?: true;
  substitutedFrom?: ActivityId;
  /** 本人明确有练习，但有组数、重量或器械信息未记录。 */
  activityOnly?: boolean;
  id: string;
  day: string;
  status: "active" | "finished" | "stopped";
  station: Station | null;
  sets: LoggedSet[];
  nextSetPreparation?: {
    setId: string;
    decision?: "accept" | "keep";
    restUntil?: number;
    skipped?: boolean;
  };
  /** 用户明确完成的独立步行热身，不占用本堂主动作或正式组。 */
  walkWarmupMinutes?: number;
  /** 记录本堂开始或改排后的时间预算，旧档案可从当日计划回退。 */
  budgetMinutes?: number;
  planId?: string;
  plannedDay?: PlannedDay;
  movedTo?: string;
  recovery: {
    day: string;
    feeling: RecoveryFeeling;
    medicallyCleared?: boolean;
    /** 同日补答或更正不同训练的回访时，按事件顺序展示最后一次。 */
    recordedOrder?: number;
    invalidatedLoadProposal?: true;
  } | null;
  mode: TrainingMode;
  workGoal: number;
  stoppedFor:
    | Exclude<Pain, "none">
    | "illness"
    | "priorUrgent"
    | "screening"
    | null;
  endedDay: string | null;
  revision: string;
}
export interface Change {
  day: string;
  reason: Reason;
  toDay?: string;
  planId?: string;
  skip?: true;
  reasons?: Reason[];
  rulesVersion?: 3|4;
}
export interface Preference {
  exerciseId: string;
  choice: Exclude<PreferenceChoice, "reset">;
  day: string;
}
export type ProposalDecision = "accept" | "dismiss" | "undo";
export interface CoachState {
  cycleReviews: Record<string, CycleReview>;
  measurements: Measurement[];
  profile: Profile | null;
  sessions: Session[];
  changes: Change[];
  preferences: Preference[];
  decisions: Record<string, ProposalDecision>;
  seen: string[];
  lastDay: string | null;
  onboarding: OnboardingDraft | null;
  onboardingRevision: string | null;
  plan: TrainingPlan | null;
  planHistory: TrainingPlan[];
}
export type CoachCommand =
  | {type:"redactedMeasurement"}
  | CycleReviewCommand
  | RecordMeasurement
  | ({ type: "profile" } & Profile)
  | {
      type: "confirmScheme";
      draft: OnboardingDraft;
      expectedDraftRevision?: string | null;
    }
  | {
      type: "saveOnboarding";
      draft: OnboardingDraft;
      expectedDraftRevision?: string | null;
    }
  | {
      type: "resolvePlanEquipment";
      planId: string;
      expectedSiteRevision: string;
      draft: OnboardingDraft;
      saveOnly?: boolean;
      date?: string;
    }
  | {
      type: "confirmPlan";
      draft: OnboardingDraft;
      expectedDraftRevision?: string | null;
      rulesVersion?: PlanRulesVersion;
    }
  | { type: "start"; sessionId: string; day: string; expectedPlanId?: string; healthReconfirmed?: true }
  | { type: "updateDayBlocks"; planId: string; day: string; exerciseIds: ActivityId[]; expectedRevision?: string }
  | {
      type: "applyNextWeekUpgrade";
      planId: string;
      expectedPlanId: string;
      expectedRevision: string;
      targetWeekStart: string;
      strategy: UpgradeStrategy;
      days: PlannedDay[];
      preferDeload?: boolean;
    }
  | { type: "selectSessionBlock"; sessionId: string; blockId: string; reason: "occupied" | "manual"; expectedRevision: string }
  | { type: "completeSessionBlock" | "skipSessionBlock"; sessionId: string; blockId: string; expectedRevision: string }
  | { type: "confirmExerciseStation"; sessionId: string; station: Station; confirmed: true; expectedRevision: string; switching?: true }
  | { type: "replaceSessionWithWalk"; sessionId: string; confirmed: true; expectedRevision: string }
  | { type: "replacePlannedActivity"; sessionId: string; activityId:ActivityId; confirmed:true; expectedRevision:string }
  | { type: "completeWalkWarmup"; sessionId: string; minutes: number }
  | { type: "prepareNextSet"; sessionId: string; setId: string; expectedRevision: string; choice: "accept" | "keep" | "extend" | "ready" }
  | { type: "station"; sessionId: string; station: Station }
  | ({
      type: "set" | "correctSet";
      sessionId: string;
      setId: string;
    } & SetInput)
  | { type: "stop"; sessionId: string; pain: "local" | "urgent" }
  | { type: "finish"; sessionId: string; activityOnly?: boolean }
  | {
      type: "recovery";
      sessionId: string;
      day: string;
      feeling: RecoveryFeeling;
      medicallyCleared?: boolean;
    }
  | ({ type: "reschedule"; pauseOngoing?: true } & Change)
  | {
      type: "preference";
      exerciseId: string;
      choice: PreferenceChoice;
      day: string;
    }
  | { type: "decision"; proposalId: string; decision: ProposalDecision };
export interface CoachEvent {
  id: string;
  at: string;
  localDay: string;
  command: CoachCommand;
  planRulesVersion?: PlanRulesVersion;
}
export interface Proposal {
  id: string;
  label: string;
  from: number;
  to: number;
  unit: Unit;
  status: "pending" | "accepted" | "dismissed" | "withdrawn";
  exerciseId: string;
  stationId: string;
  sessionIds: string[];
  explanation: string;
}
export interface NextStep {
  phase: "station" | "trial" | "work" | "block-complete" | "finish" | "stopped";
  title: string;
  message: string;
  targetReps: [number, number] | null;
  targetMinutes: number | null;
}
export interface DayPlan {
  mode: TrainingMode;
  canStart: boolean;
  minutes: number;
  message: string;
}

export function emptyState(): CoachState {
  return {
    cycleReviews: {},
    measurements: [],
    profile: null,
    sessions: [],
    changes: [],
    preferences: [],
    decisions: {},
    seen: [],
    lastDay: null,
    onboarding: null,
    onboardingRevision: null,
    plan: null,
    planHistory: [],
  };
}
export function localDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-");
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function validDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(day + "T12:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === day;
}
export function followingDay(day: string): string {
  check(validDay(day), "日期无效。");
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
export function makeEvent(
  command: CoachCommand,
  id = crypto.randomUUID() as string,
  now = new Date(),
): CoachEvent {
  if (
    command.type === "confirmPlan" &&
    command.rulesVersion !== undefined &&
    command.rulesVersion !== PLAN_RULES_VERSION
  )
    throw new Error("排课规则已更新，请刷新并重新核对预览。");
  return {
    id,
    at: now.toISOString(),
    localDay: localDate(now),
    command,
    ...(command.type === "confirmPlan"
      ? { planRulesVersion: command.rulesVersion ?? PLAN_RULES_VERSION }
      : {}),
  };
}
export function preferencesFor(state: CoachState, day: string): Preference[] {
  return state.preferences.filter(
    (p) => p.day <= day && (p.choice !== "today" || p.day === day),
  );
}
/** 每次实际报告的紧急不适分别确认，普通的自觉良好不能代替专业人员意见。 */
export function urgentNeedsClearance(session: Session, day?: string): boolean {
  if (session.stoppedFor !== "urgent") return false;
  const recovery = session.recovery;
  return !(
    recovery?.feeling === "good" &&
    recovery.medicallyCleared === true &&
    (!day || recovery.day <= day)
  );
}
export function hasSessionActivity(session: Session): boolean {
  return (
    session.activityOnly === true ||
    session.sets.length > 0 ||
    (session.walkWarmupMinutes ?? 0) > 0 ||
    session.status === "stopped"
  );
}
function involvedExercise(session: Session, exerciseId: string): boolean {
  if (exerciseId === "walk" && (session.walkWarmupMinutes ?? 0) > 0) return true;
  if (!activeSessionBlock(session)) return session.station?.exerciseId === exerciseId;
  return session.sets.some(row => row.station?.exerciseId === exerciseId) ||
    ((session.status === "stopped" || session.activityOnly === true) && mainExercise(session) === exerciseId);
}
export function stationReadiness(
  state: CoachState,
  exerciseId: string,
  day: string,
): { canUse: boolean; message: string; sessionId: string | null } {
  const urgent = state.sessions.find(
    (s) => (s.endedDay ?? s.day) <= day && urgentNeedsClearance(s, day),
  );
  if (urgent)
    return {
      canUse: false,
      message:
        "曾记录紧急不适，请在对应回访中确认已获得专业人员可恢复训练的意见。",
      sessionId: urgent.id,
    };
  const previous = [...state.sessions]
    .reverse()
    .find(
      (s) =>
        involvedExercise(s, exerciseId) &&
        s.status !== "active" &&
        hasSessionActivity(s) &&
        (s.endedDay ?? s.day) < day,
    );
  if (previous && (!previous.recovery || previous.recovery.day > day)) {
    return {
      canUse: false,
      message: "上次这个动作的恢复还未确认，请先补充回访。",
      sessionId: previous.id,
    };
  }
  if (
    previous?.recovery?.feeling === "pain" ||
    previous?.recovery?.feeling === "unwell"
  ) {
    return {
      canUse: false,
      message: "上次回访仍有疼痛或不适，请更新实际恢复情况后再决定。",
      sessionId: previous.id,
    };
  }
  return {
    canUse: true,
    message:
      previous?.recovery?.feeling === "sore"
        ? "上次自报酸胀，本次从轻松试做开始。"
        : "",
    sessionId: previous?.id ?? null,
  };
}
export function dayPlan(state: CoachState, day: string): DayPlan {
  if (!state.plan && state.onboarding?.goalStatus !== undefined) {
    return {
      mode: "rest",
      canStart: false,
      minutes: 0,
      message: "当前保存的是周期草案。到场确认条件与具体课程后再开始。",
    };
  }
  const scheduled = plannedDayFor(state, day);
  const minutes = scheduled?.budgetMinutes ?? state.profile?.minutes ?? 30;
  const changes = state.changes.filter(
    (c) =>
      c.day === day && (!c.toDay || !state.plan || c.planId === state.plan.id),
  );
  const hasReason = (reason: Reason) => changes.some(c => c.reason === reason || c.reasons?.includes(reason));
  if (state.plan?.mode === "guidance") {
    return {
      mode: "rest",
      canStart: false,
      minutes: 0,
      message: state.plan.summary,
    };
  }
  if (changes.some((c) => c.reason === "illness" || c.reason === "pain")) {
    return {
      mode: "rest",
      canStart: false,
      minutes: 0,
      message: "今天先暂停训练，保留已有记录。症状持续请寻求专业帮助。",
    };
  }
  const past = state.sessions.filter(
    (s) => s.status !== "active" && (s.endedDay ?? s.day) <= day,
  );
  if (past.some((s) => urgentNeedsClearance(s, day))) {
    return {
      mode: "rest",
      canStart: false,
      minutes: 0,
      message:
        "曾记录紧急不适。请在对应训练的回访中核对恢复情况，并确认已获得专业人员可恢复训练的意见。",
    };
  }
  const stillUnwell = past.some((s) => {
    const end = s.endedDay ?? s.day;
    const recent = s.recovery && s.recovery.day <= day ? s.recovery : null;
    return (
      (end === day &&
        s.status === "stopped" &&
        s.stoppedFor !== "priorUrgent") ||
      recent?.feeling === "unwell" ||
      (recent?.feeling === "pain" && recent.day === day) ||
      (!recent && (s.stoppedFor === "urgent" || s.stoppedFor === "illness"))
    );
  });
  if (stillUnwell)
    return {
      mode: "rest",
      canStart: false,
      minutes: 0,
      message:
        "最近一次记录提示身体不适。先暂停，实际恢复后可在原训练回访中更新。",
    };
  if (changes.some(c => c.skip && c.planId === state.plan?.id))
    return {mode:"rest", canStart:false, minutes:0, message:"今天已跳过。已记录的练习会保留。"};
  const move = [...changes].reverse().find((c) => c.toDay);
  if (move && (!state.plan || !scheduled))
    return {
      mode: "moved",
      canStart: false,
      minutes: 0,
      message: "本次已改到 " + move.toDay + "。",
    };
  const recoveryConcern = past.some(
    (s) =>
      s.recovery &&
      s.recovery.day <= day &&
      (s.recovery.feeling === "pain" ||
        (s.recovery.feeling === "sore" && s.recovery.day === day)),
  );
  if (
    recoveryConcern ||
    hasReason("sleep") || hasReason("fatigue")
  ) {
    return {
      mode: "light",
      canStart: true,
      minutes: Math.min(
        minutes,
        changes.some((c) => (c.reason === "time" || c.reasons?.includes("time")) && !c.toDay) ? 15 : 20,
      ),
      message: "今天缩短训练，试做后按体感决定是否继续。",
    };
  }
  if (changes.some((c) => c.reason === "time" && !c.toDay)) {
    return {
      mode: "short",
      canStart: true,
      minutes: Math.min(minutes, 15),
      message: "今天保留一个熟悉动作，可随时结束。",
    };
  }
  return {
    mode: "normal",
    canStart: true,
    minutes,
    message: "先确认现场器械，再按实际情况试做。",
  };
}

function timed(station: Station): boolean {
  return station.kind === "cardio" || station.exerciseId === "walk";
}
export const WALK_WARMUP_MINUTES = WALK_MINUTES;
export function effectivePlannedDay(
  state: CoachState,
  day: string,
): PlannedDay | null {
  let scheduled = plannedDayFor(state, day);
  if (!scheduled) return null;
  const status = dayPlan(state, day);
  if (!status.canStart) return null;
  if (status.mode === "normal" && scheduled.blocks && scheduled.blocks.length >= 2) {
    const options = dayBlockPlanningContext(state, day, day);
    if (!options.allowed || !scheduled.blocks.every(item => options.allowedExerciseIds.includes(item.exerciseId))) {
      scheduled = { ...scheduled };
      delete scheduled.blocks;
    }
  }
  return adaptPlannedDay(scheduled, status.minutes, status.mode !== "normal");
}
export function walkWarmupTarget(session: Session, state?: CoachState): number {
  const dayBudget = state
    ? dayPlan(state, session.day).minutes
    : session.blocks && session.blocks.length >= 2 ? session.budgetMinutes ?? 0 : WALK_WARMUP_MINUTES;
  const blockMinutes = session.blocks && session.blocks.length >= 2 ? totalBlockMinutes(session.blocks) : 0;
  return Math.min(
    WALK_WARMUP_MINUTES,
    session.plannedDay
      ? (session.plannedDay.items.find((i) => i.kind === "warmup")?.minutes ??
          0)
      : WALK_WARMUP_MINUTES,
    Math.max(0, Math.min(session.budgetMinutes ?? dayBudget, dayBudget) - blockMinutes),
  );
}
function step(
  phase: NextStep["phase"],
  title: string,
  message: string,
  targetReps: [number, number] | null = null,
  targetMinutes: number | null = null,
): NextStep {
  return { phase, title, message, targetReps, targetMinutes };
}
export function getNextStep(session: Session, state?: CoachState): NextStep {
  if (session.status === "stopped") {
    if (session.stoppedFor === "priorUrgent")
      return step(
        "stopped",
        "本次训练已暂停",
        "请先在之前的紧急不适回访中核对专业人员的恢复意见。已完成的组会保留。",
      );
    return step(
      "stopped",
      "训练已停止",
      session.stoppedFor === "urgent"
        ? "请让身边的人协助，并联系当地急救。"
        : "已保留完成的部分。先休息，需要时请现场人员或专业人士协助。",
    );
  }
  if (session.status === "finished")
    return step(
      "finish",
      "本次训练已结束",
      "可以回看实绩，次日回来记录恢复感受。",
    );
  if (session.executionVersion === 3) return plannedNextStep(session);
  if (
    session.plannedDay &&
    !session.plannedDay.items.some(
      (item) => item.kind === "trial" || item.kind === "work",
    )
  ) {
    if (session.walkWarmupMinutes !== undefined)
      return step(
        "finish",
        "本次步行已记录",
        "可以结束本堂训练，次日回来记录感受。",
      );
    const minutes = walkWarmupTarget(session, state);
    return step(
      "work",
      "平地步行热身",
      "轻松走 " + minutes + " 分钟热身。",
      null,
      minutes,
    );
  }
  if (!session.station)
    return step(
      "station",
      "确认眼前的器械",
      "请核对这台机器的位置、单位和设置，也可以选徒手动作或步行。",
    );
  const works = session.sets.filter((s) => s.phase === "work");
  if (
    works.length >= session.workGoal ||
    (timed(session.station) && works.length)
  )
    return step(
      "finish",
      "可以收尾了",
      "目标已记录，结束后可查看这次实际完成的训练。",
    );
  if (timed(session.station))
    return step(
      "work",
      "按舒服的速度步行",
      "按实际走过的分钟记录，可以提前结束。",
      null,
      walkWarmupTarget(session, state),
    );
  const felt = session.sets.at(-1)?.feel;
  if (felt === "unstable" || felt === "hard")
    return step(
      "trial",
      "休息后重新试做",
      "先停下来。无痛且愿意继续时，降低难度重新试做，也可以结束。",
      session.plannedDay?.items.find((item) => item.kind === "trial")?.reps ?? [
        1, 5,
      ],
    );
  if (!session.sets.some((s) => s.phase === "trial"))
    return step(
      "trial",
      "先做轻松的试做组",
      "选能控制的轻档或徒手变式，记录刚才实际做了多少。",
      [1, 5],
    );
  return step(
    "work",
    "记录一组正式训练",
    "从可控范围开始。请填写实际完成的次数和重量。",
    session.plannedDay?.items.find((item) => item.kind === "work")?.reps ?? [
      8, 10,
    ],
  );
}

function qualifyingLoad(session: ExerciseSession): number | null {
  if (
    (session.evidenceBlock && session.blockStatuses?.[session.evidenceBlock.id] !== "completed") ||
    session.activityOnly ||
    hasMixedStationSets(session) ||
    session.status !== "finished" ||
    session.mode !== "normal" ||
    session.recovery?.feeling !== "good"
  )
    return null;
  const st = session.station;
  if (
    !st ||
    st.kind !== "machine" ||
    st.unit === "none" ||
    !st.setting.trim() ||
    st.direction !== "resistance" ||
    !st.increment ||
    st.increment <= 0
  )
    return null;
  if (
    !session.sets.some((s) => s.phase === "trial") ||
    !session.sets.every(comfortableSet)
  )
    return null;
  const sets = session.sets.filter((s) => s.phase === "work");
  const load = sets[0]?.load;
  if (
    load == null ||
    sets.length < session.workGoal ||
    !sets.every(
      (s) =>
        s.load === load &&
        s.reps >=
          (session.evidenceBlock?.reps?.[1] ?? session.plannedDay?.items.find((i) => i.kind === "work")
            ?.reps?.[1] ?? 10),
    )
  )
    return null;
  return load;
}
export function proposals(
  state: CoachState,
  day: string | null = state.lastDay,
): Proposal[] {
  if (day && dayPlan(state, day).mode !== "normal") return [];
  const byExercise = new Map<string, ExerciseSession[]>();
  for (const session of state.sessions.flatMap(exerciseSessions)) {
    const exerciseId = session.station?.exerciseId ?? session.evidenceBlock?.exerciseId;
    if (!exerciseId || session.status === "active") continue;
    const onlyPreparation = !session.sets.some((set) => set.phase === "work");
    const preparationWasComfortable = session.sets.every(comfortableSet);
    // 只熟悉机器的课保留在日志和回访中。出现不适或正式组未达标的课中断进阶依据。
    if (
      onlyPreparation &&
      session.status === "finished" &&
      preparationWasComfortable &&
      (!session.recovery || session.recovery.feeling === "good")
    )
      continue;
    const group = byExercise.get(exerciseId) ?? [];
    group.push(session);
    byExercise.set(exerciseId, group);
  }
  const result: Proposal[] = [];
  for (const [exerciseId, sessions] of byExercise) {
    const recent = sessions.slice(-2);
    if (recent.length !== 2) continue;
    const [a, b] = recent;
    const station = b.station;
    const load = qualifyingLoad(b);
    if (
      a.day === b.day ||
      !a.station || !station || !sameStationSetup(a.station, station) ||
      load === null ||
      qualifyingLoad(a) !== load
    )
      continue;
    const id = JSON.stringify([exerciseId, a.id, a.revision, b.id, b.revision]);
    const next = Math.round((load + station.increment!) * 1000) / 1000;
    const status = {
      accept: "accepted",
      dismiss: "dismissed",
      undo: "withdrawn",
    } as const;
    result.push({
      id,
      label: station.label,
      from: load,
      to: next,
      unit: station.unit,
      status: status[state.decisions[id]] ?? "pending",
      exerciseId,
      stationId: station.id,
      sessionIds: [a.id, b.id],
      explanation:
        a.day +
        "、" +
        b.day +
        "两次同机同设置训练均达到次数目标，并已自报恢复良好。",
    });
  }
  return result;
}

function clearSetPreparation(session: Session): Session {
  if (!session.nextSetPreparation) return session;
  const updated = { ...session };
  delete updated.nextSetPreparation;
  return updated;
}

function enterBlock(session: Session, blocks: ExerciseBlock[], index: number) {
  const block = blocks[index];
  session.blocks = blocks;
  session.activeBlockIndex = index;
  session.station = session.blockStations?.[block.id] ?? null;
  session.workGoal = block.workGoal;
  delete session.nextSetPreparation;
  const last = currentStationSets(session).at(-1);
  if (last) session.blockEntrySetId = last.id;
  else delete session.blockEntrySetId;
}

/** 缩时或恢复欠佳时，仅保留当前项的轻量剂量。已经做过的项目及其核机记录原样保留。 */
function shortenBlockSession(session: Session, budget: number, mode: TrainingMode, revision: string): Session {
  const block = activeSessionBlock(session)!;
  const blocks = session.blocks!;
  const adjusted = { ...clearSetPreparation(session), mode, budgetMinutes: budget, revision };
  if ((session.blockStatuses?.[block.id] ?? "pending") !== "pending") return adjusted;
  const earlier = blocks.flatMap(item => {
    if (item.id === block.id) return [];
    const rows = session.sets.filter(row => row.blockId === item.id);
    if (!rows.length) return [];
    return [item.kind === "cardio"
      ? { ...item, minutes: rows.reduce((minutes, row) => minutes + (row.minutes ?? 0), 0) }
      : { ...item, requiresTrial: rows.some(row => row.phase === "trial"), workGoal: rows.filter(row => row.phase === "work").length }];
  });
  const reserved = earlier.length ? totalBlockMinutes(earlier) + 1 : 0;
  const available = budget - reserved - (session.walkWarmupMinutes ?? 0);
  const reduced = block.kind === "cardio"
    ? { ...block, minutes: Math.max(1, Math.min(block.minutes ?? 1, available - 2, 5)) }
    : { ...block, workGoal: Math.min(block.workGoal, 1) };
  const fits = totalBlockMinutes([reduced]) <= available;
  const statuses = { ...session.blockStatuses };
  for (const item of blocks) {
    if ((item.id !== block.id || !fits) && (statuses[item.id] ?? "pending") === "pending")
      statuses[item.id] = "skipped";
  }
  const adjustedBlocks = blocks.map(item => item.id === block.id && fits ? reduced : item);
  return {
    ...adjusted, blocks: adjustedBlocks, blockStatuses: statuses, workGoal: fits ? reduced.workGoal : session.workGoal,
  };
}

function setInput(cmd: SetInput, station: Station, version?: 3): SetInput {
  check(
    !cmd.expectedStationId || cmd.expectedStationId === station.id,
    "器械已在另一个页面变更，请重新核对再记录。",
  );
  check(
    ["warmup", "trial", "work"].includes(cmd.phase) &&
      ["easy", "steady", "hard", "unstable", "unsure"].includes(cmd.feel) &&
      (cmd.stability === undefined || ["steady", "shaky", "unsure"].includes(cmd.stability)) &&
      ["none", "local", "urgent"].includes(cmd.pain),
    "训练反馈无效。",
  );
  check(
    Number.isInteger(cmd.reps) && cmd.reps >= 0 && cmd.reps <= 1000,
    "请填写实际次数。",
  );
  check(
    cmd.load === null ||
      (Number.isFinite(cmd.load) && cmd.load >= 0 && cmd.load <= 10000),
    "请核实实际负荷。",
  );
  if (timed(station)) {
    check(
      cmd.reps === 0 &&
        cmd.load === null &&
        Number.isFinite(cmd.minutes) &&
        cmd.minutes! > 0 &&
        cmd.minutes! <= 1440,
      version === 3 ? "计时活动请只记录实际分钟。" : "步行请只记录实际分钟。",
    );
  } else {
    check(
      cmd.minutes == null && (cmd.reps > 0 || cmd.pain !== "none"),
      "请记录实际完成的次数，未开始时可以直接停止。",
    );
    check(
      station.kind === "bodyweight" || station.unit === "none"
        ? cmd.load === null
        : cmd.load !== null || cmd.pain !== "none" || (version === 3 && cmd.loadUnknown === true),
      "请确认本机负荷；徒手动作请留空。",
    );
    if (version === 3 && station.unit !== "none" && cmd.load !== null) {
      check(cmd.load > 0, "请核实器械标注的正数负荷，看不清时可以只记次数。");
    }
  }
  return {
    phase: cmd.phase,
    reps: cmd.reps,
    load: cmd.load,
    feel: cmd.feel,
    ...(cmd.stability === undefined ? {} : { stability: cmd.stability }),
    pain: cmd.pain,
    ...(cmd.minutes === undefined ? {} : { minutes: cmd.minutes }),
  };
}
function validateStation(st: Station, version?: 3) {
  check(
    st &&
      typeof st.id === "string" &&
      !!st.id.trim() &&
      typeof st.label === "string" &&
      !!st.label.trim() &&
      typeof st.exerciseId === "string" &&
      !!st.exerciseId.trim(),
    "请确认具体器械或动作。",
  );
  check(
    (["machine", "bodyweight", "cardio"].includes(st.kind) || (version === 3 && st.kind === "freeweight")) &&
      ["kg", "lb", "level", "none"].includes(st.unit) &&
      typeof st.setting === "string",
    "器械类型或单位无效。",
  );
  check(
    st.kind === "machine" || (version === 3 && st.kind === "freeweight") || st.unit === "none",
    "徒手或计时活动无配重单位。",
  );
  check(
    st.increment === undefined ||
      (Number.isFinite(st.increment) && st.increment > 0),
    "档位增量应为正数。",
  );
  check(
    st.direction === undefined ||
      ["resistance", "assistance", "unknown"].includes(st.direction),
    "请核对负荷方向。",
  );
}

export function applyEvent(state: CoachState, event: CoachEvent): CoachState {
  check(
    event.id &&
      validDay(event.localDay) &&
      Number.isFinite(Date.parse(event.at)),
    "训练事件日期无效。",
  );
  if (state.seen.includes(event.id)) return state;
  const c = event.command;
  const next = {
    ...state,
    seen: [...state.seen, event.id],
    lastDay: event.localDay,
  };
  switch (c.type) {
    case "saveCycleReview":
      next.cycleReviews = saveCycleReview(state, c, event.localDay, event.id);
      return next;
    case "redactedMeasurement":
      return next;
    case "recordMeasurement":
      next.measurements = recordMeasurement(
        state.measurements,
        c,
        event.id,
        event.localDay,
      );
      return next;
    case "resolvePlanEquipment": {
      const plan=state.plan;
      check(plan && c.planId===plan.id && c.expectedSiteRevision===(plan.siteRevision??plan.id),
        "现场条件已经在其他页面更新，请重新打开这一课。");
      next.plan=resolvePendingPlanSlots(plan,c.draft,event.localDay,event.id,c.saveOnly??false,c.date);
      return next;
    }
    case "applyNextWeekUpgrade": {
      const plan = state.plan;
      check(plan && plan.id === c.planId && plan.id === c.expectedPlanId,
        "当前周期已变化，请重新预览下周课表。");
      check(Array.isArray(c.days) && c.days.length > 0 && c.days.length <= 7 &&
        (c.preferDeload === undefined || typeof c.preferDeload === "boolean"),
        "请重新预览完整的下周课表。");
      const last = plan.lastUpgrade;
      const saved = last ? plan.days.filter((d) => last.dates.includes(d.date)) : [];
      const sameSchedule = last && last.targetWeekStart === c.targetWeekStart &&
        last.strategy === c.strategy &&
        stableValue(saved.map(({ upgradeStrategy, blocksRevision, ...day }) => day)) === stableValue(c.days);
      // 同一预览重试只确认原结果，后续的人工调整仍需重新预览。
      if (sameSchedule && last.sourceRevision === c.expectedRevision &&
          saved.every((d) => d.blocksRevision === last.revision)) return next;
      check(c.expectedRevision === (state.seen.at(-1) ?? plan.id),
        "预览后训练记录或计划已更新，请重新预览再确认。");
      const proposal = buildNextWeekUpgrade(state, event.localDay, {
        preferDeload: c.preferDeload ?? c.strategy === "deload",
      });
      check(proposal.canApply, proposal.holdReason ?? "当前暂缓更新下周课表。");
      check(proposal.targetWeekStart === c.targetWeekStart && proposal.strategy === c.strategy &&
        stableValue(proposal.days) === stableValue(c.days), "预览已变化，请重新核对下周的日期和课程。");
      if (sameSchedule) return next;
      const dates = new Set(proposal.days.map((d) => d.date));
      const days = [
        ...plan.days.filter((d) => !dates.has(d.originalDate)),
        ...proposal.days.map((d) => ({ ...d, blocksRevision: event.id, upgradeStrategy: proposal.strategy })),
      ].sort((a, b) => a.date.localeCompare(b.date));
      const pendingSlots = (plan.pendingSlots ?? []).filter((s) => !dates.has(s.date));
      const endDate = plan.endDate < proposal.targetWeekEnd ? proposal.targetWeekEnd : plan.endDate;
      const elapsedDays = (Date.parse(endDate) - Date.parse(plan.startDate)) / 86400000;
      next.planHistory = [...(state.planHistory ?? []), plan];
      next.plan = {
        ...plan, days, endDate, pendingSlots, siteRevision: event.id,
        weeks: Math.max(plan.weeks, Math.floor(elapsedDays / 7) + 1),
        summary: summarize({ ...plan.input, planMode: "cycle" }, days.length, pendingSlots),
        lastUpgrade: {
          sourceRevision: c.expectedRevision, revision: event.id, appliedAt: event.at,
          targetWeekStart: proposal.targetWeekStart, targetWeekEnd: proposal.targetWeekEnd,
          strategy: proposal.strategy, strategyLabel: proposal.strategyLabel, dates: [...dates],
        },
      };
      return next;
    }
    case "updateDayBlocks": {
      const plan = state.plan;
      check(plan && plan.id === c.planId && validDay(c.day), "请重新核对要编排的计划课。");
      const day = plannedDayFor(state, c.day);
      check(day && day.blocksRevision === c.expectedRevision, "这节课的编排已变化，请重新打开。");
      const options = dayBlockPlanningContext(state, c.day, event.localDay);
      check(options.allowed, options.reason);
      check(Array.isArray(c.exerciseIds) && c.exerciseIds.every(id => options.allowedExerciseIds.includes(id)),
        "请选择已确认可用且符合本次安全限制的动作。");
      const blocks = c.exerciseIds.length ? buildMultiExerciseBlocks(c.exerciseIds, options.budgetMinutes) : [];
      next.plan = { ...plan, days: plan.days.map(original => {
        if (original.originalDate !== day.originalDate) return original;
        const updated = { ...original, blocksRevision: event.id };
        if (blocks.length) updated.blocks = blocks;
        else delete updated.blocks;
        return updated;
      }) };
      return next;
    }
    case "saveOnboarding":
    case "confirmScheme":
    case "confirmPlan": {
      const draft = c.draft;
      check(
        draft &&
          [1, 2, 3, 4].includes(draft.step) &&
          Array.isArray(draft.days) &&
          Array.isArray(draft.equipment) &&
          Array.isArray(draft.customEquipment),
        "建档草稿格式无效。",
      );
      const assessmentError = checkSelfAssessment(draft);
      if (assessmentError) throw new Error(assessmentError);
      check(
        c.expectedDraftRevision === undefined ||
          c.expectedDraftRevision === (state.onboardingRevision ?? null),
        "草稿已在其他页面更新，请重新打开建档并核对。",
      );
      if (draft.basedOnPlanId !== undefined) {
        check(
          draft.basedOnPlanId === (state.plan?.id ?? null),
          "计划已在其他页面更新，请刷新并重新核对。",
        );
      }
      if (c.type === "saveOnboarding") {
        // 原日志中的 V1 草稿无法解读成已确认 V2 条件，打开编辑时才迁移。
        next.onboarding = Number(draft.wizardVersion)>=3 ? reconcileSchemeDraft(state.onboarding,draft) : structuredClone(draft);
        next.onboardingRevision = event.id;
        return next;
      }
      if (c.type === "confirmScheme") {
        check([3,4].includes(Number(draft.wizardVersion)), "请重新打开新版方案。");
        const missing=checkOnboardingStep(draft, 1);
        check(!missing, missing ?? "请先补全基本资料。");
        next.onboarding=confirmSchemeDraft(Number(draft.wizardVersion)===4 ? withEquipmentContext(draft,state) : draft,event.id,event.localDay);
        next.onboardingRevision=event.id;
        return next;
      }
      if ([3,4].includes(Number(event.planRulesVersion ?? c.rulesVersion))) {
        check(draft.wizardVersion===(event.planRulesVersion ?? c.rulesVersion),"方案规则版本已经变化，请重新确认。");
        const confirmed=state.onboarding;
        check(confirmed && isSchemeConfirmed(confirmed) && isSchemeConfirmed(draft)
          && confirmed.schemeConfirmation!.revision===draft.schemeConfirmation!.revision
          && confirmed.schemeConfirmation!.signature===draft.schemeConfirmation!.signature,
          "请先确认这份训练方案，再核对现场器材。");
      }
      // 早期确认事件未写版本，固定按 V1 重放；未来发布的新算法不可覆盖历史排课。
      const confirmed = generatePlan(
        draft,
        event.id,
        event.planRulesVersion ?? c.rulesVersion ?? 1,
        event.localDay,
      );
      check(
        confirmed.endDate >= event.localDay,
        "这个周期已经结束，请选择新的开始日期。",
      );
      next.plan = confirmed;
      next.planHistory = state.plan
        ? [...(state.planHistory ?? []), state.plan]
        : (state.planHistory ?? []);
      next.onboarding = null;
      next.onboardingRevision = null;
      const input = confirmed.input;
      next.profile = {
        ...copySelfAssessment(input),
        name: input.name || "练习者",
        goal: confirmed.rulesVersion >= 3 ? confirmed.goal : input.goal,
        minutes: confirmed.minutes,
        days: confirmed.rulesVersion >= 3 && input.planMode === "single" ? [new Date(input.startDate+"T12:00:00Z").getUTCDay()] : [...input.days],
      };
      if (confirmed.mode === "guidance") {
        next.sessions = state.sessions.map((session) =>
          session.status === "active"
            ? {
                ...clearSetPreparation(session),
                status: "stopped",
                stoppedFor: "screening",
                endedDay: event.localDay,
                revision: event.id,
              }
            : session,
        );
      }
      return next;
    }
    case "profile": {
      const assessmentError = checkSelfAssessment(c);
      if (assessmentError) throw new Error(assessmentError);
      check(
        c.name.trim() &&
          c.goal.trim() &&
          Number.isInteger(c.minutes) &&
          c.minutes >= 1 &&
          c.minutes <= 240,
        "请核对昵称、目标和单次时长。",
      );
      check(
        c.days.length > 0 &&
          c.days.every((n) => Number.isInteger(n) && n >= 0 && n <= 6),
        "请至少选择一个有效训练日。",
      );
      next.profile = {
        ...state.profile,
        ...copySelfAssessment(c),
        name: c.name.trim(),
        goal: c.goal.trim(),
        minutes: c.minutes,
        days: [...new Set(c.days)],
      };
      return next;
    }
    case "preference": {
      check(
        validDay(c.day) &&
          !!c.exerciseId.trim() &&
          ["today", "less", "learn", "reset"].includes(c.choice),
        "动作偏好无效。",
      );
      const kept = state.preferences.filter(
        (p) =>
          p.exerciseId !== c.exerciseId ||
          (c.choice !== "reset" &&
            (c.choice === "today"
              ? p.choice !== "today" || p.day !== c.day
              : p.choice === "today")),
      );
      next.preferences =
        c.choice === "reset"
          ? kept
          : [
              ...kept,
              { exerciseId: c.exerciseId, choice: c.choice, day: c.day },
            ];
      return next;
    }
    case "reschedule": {
      const modernRules = Number(state.plan?.rulesVersion);
      const v3 = modernRules === 3 || modernRules === 4;
      check(v3 || (c.skip === undefined && c.reasons === undefined), "这份旧版计划不支持复合调整。");
      const reasons = v3 ? adjustmentReasons(c.reason, c.reasons) : [c.reason];
      const primaryReason = reasons[0];
      const healthHold = primaryReason === "illness" || primaryReason === "pain";
      check(c.pauseOngoing === undefined || (c.pauseOngoing === true && healthHold && c.day === event.localDay),
        "请按今天实际报告的身体情况确认暂停。");
      check(!v3 || c.skip === undefined || c.skip === true, "请重新确认是否跳过。");
      check(!v3 || !c.toDay || (!c.skip && !healthHold), "有身体不适请先暂停；改期和跳过须选择其中一项。");
      check(
        validDay(c.day) &&
          ["time", "sleep", "fatigue", "illness", "pain"].includes(c.reason),
        "改排信息无效。",
      );
      check(
        !c.toDay || (validDay(c.toDay) && c.toDay > c.day),
        "请选择晚于原日期的新日期。",
      );
      if (c.toDay && state.plan) {
        const lesson = plannedDayFor(state, c.day);
        check(lesson, "这个日期没有可移动的计划课。");
        check(
          !plannedDayFor(state, c.toDay) &&
            (!v3 || !state.plan.pendingSlots?.some(slot => slot.date === c.toDay)),
          "目标日期已有计划课，请另选日期。",
        );
        const attempts = state.sessions.filter(
          (s) =>
            s.planId === state.plan?.id &&
            s.plannedDay?.originalDate === lesson.originalDate &&
            !s.movedTo,
        );
        check(
          !attempts.some((s) => s.status !== "active" || hasSessionActivity(s)),
          "这节课已有实绩或已经结束，可缩短今天的训练，无法将整节课再次排入日历。",
        );
      }
      next.changes = [
        ...state.changes,
        {
          day: c.day,
          reason: primaryReason,
          ...(v3 ? {rulesVersion: modernRules as 3|4, ...(c.reasons ? {reasons} : {}), ...(c.skip && !healthHold ? {skip:true as const} : {})} : {}),
          ...(c.toDay ? { toDay: c.toDay } : {}),
          ...(state.plan ? { planId: state.plan.id } : {}),
        },
      ];
      const plan = dayPlan(next, c.day);
      next.sessions = state.sessions.map((original) => {
        // 旧改排事件只作用于开课日，新版的明确暂停也覆盖跨日未收尾的课。
        const overnightHealthHold = c.pauseOngoing === true && original.day < c.day;
        if (original.status !== "active" || (original.day !== c.day && !overnightHealthHold)) return original;
        const s = clearSetPreparation(original);
        if (s.executionVersion === 3 && c.skip && !healthHold && !next.changes.some(change => change.day === c.day && (change.reason === "illness" || change.reason === "pain")))
          return {...s, status:"finished", skipped:true, endedDay:event.localDay, revision:event.id};
        if (plan.mode === "rest")
          return {
            ...s,
            status: "stopped",
            stoppedFor: primaryReason === "illness" ? "illness" : "local",
            endedDay: event.localDay,
            revision: event.id,
          };
        if (plan.mode === "moved")
          return {
            ...s,
            status: "finished",
            movedTo: c.toDay,
            endedDay: event.localDay,
            revision: event.id,
          };
        if (activeSessionBlock(s) && plan.mode !== "normal")
          return shortenBlockSession(s, plan.minutes, plan.mode, event.id);
        const lesson = s.plannedDay
          ? adaptPlannedDay(s.plannedDay, plan.minutes, plan.mode !== "normal")
          : null;
        if (s.plannedDay && !lesson) {
          return {
            ...s,
            status: "finished",
            endedDay: event.localDay,
            revision: event.id,
          };
        }
        return {
          ...s,
          mode: plan.mode,
          budgetMinutes: plan.minutes,
          ...(lesson ? { plannedDay: lesson } : {}),
          workGoal: lesson
            ? (lesson.items.find((item) => item.kind === "work")?.sets ?? 0)
            : plan.mode === "normal"
              ? 2
              : 1,
          revision: event.id,
        };
      });
      return next;
    }
    case "decision": {
      const p = proposals(state, event.localDay).find(
        (p) => p.id === c.proposalId,
      );
      check(p, "这条建议的依据已变化，请重新查看。");
      check(
        c.decision === "accept" ||
          c.decision === "dismiss" ||
          c.decision === "undo",
        "请选择有效操作。",
      );
      next.decisions = { ...state.decisions, [p.id]: c.decision };
      return next;
    }
    case "start": {
      check(
        state.profile &&
          validDay(c.day) &&
          c.sessionId.trim() &&
          c.day === event.localDay,
        "请先建档，并选择今天的训练。",
      );
      if (state.sessions.some((s) => s.id === c.sessionId)) return next;
      check(
        c.expectedPlanId === undefined || c.expectedPlanId === state.plan?.id,
        "这份计划已经更新，请重新核对今天的课程。",
      );
      check(
        !state.sessions.some((s) => s.status === "active"),
        "已有进行中的训练，请先恢复或结束。",
      );
      const plan = dayPlan(state, c.day);
      check(plan.canStart, plan.message);
      const returnCheck = needsReturnCheck(state,c.day);
      check(!returnCheck || c.healthReconfirmed === true, "之前曾因疼痛或生病暂停，请重新确认今天已能安全活动。");
      const lesson = state.plan ? effectivePlannedDay(state, c.day) : null;
      check(
        !state.plan || lesson,
        "今天没有可开始的计划课，可先调整上课日期。",
      );
      if (lesson && state.plan) {
        check(
          !state.sessions.some(
            (s) =>
              s.planId === state.plan!.id &&
              s.plannedDay?.originalDate === lesson.originalDate &&
              s.status !== "active" &&
              !s.movedTo,
          ),
          "这节计划课已经结束，可以回看已有记录。",
        );
      }
      const blocks = lesson?.blocks && lesson.blocks.length >= 2 ? structuredClone(lesson.blocks) : undefined;
      next.sessions = [
        ...state.sessions,
        {
          id: c.sessionId,
          day: c.day,
          status: "active",
          ...(blocks || lesson?.upgradeStrategy || Number(state.plan?.rulesVersion) >= 3 ? {executionVersion:3 as const, ...(Number(state.plan?.rulesVersion)===4 ? {planRulesVersion:4 as const}:{}), ...(returnCheck ? {returnedAfterHealthCheck:true as const}: {})} : {}),
          station: null,
          sets: [],
          recovery: null,
          mode: plan.mode,
          budgetMinutes: plan.minutes,
          ...(blocks ? {
            blocks, activeBlockIndex: 0, blockStations: {},
            blockStatuses: Object.fromEntries(blocks.map(block => [block.id, "pending" as const])),
          } : {}),
          workGoal: blocks ? blocks[0].workGoal : lesson
            ? (lesson.items.find((item) => item.kind === "work")?.sets ?? 0)
            : plan.mode === "normal"
              ? 2
              : 1,
          ...(lesson
            ? { planId: state.plan!.id, plannedDay: structuredClone(lesson) }
            : {}),
          stoppedFor: null,
          endedDay: null,
          revision: event.id,
        },
      ];
      return next;
    }
  }
  const i = state.sessions.findIndex((s) => s.id === c.sessionId);
  check(i >= 0, "找不到这次训练。");
  const s = { ...state.sessions[i] };
  const block = activeSessionBlock(s);
  if (c.type === "selectSessionBlock" || c.type === "completeSessionBlock" || c.type === "skipSessionBlock") {
    check(s.blocks && block && s.status === "active" && !s.stoppedFor, "这堂课当前无法切换动作。");
    check(s.revision === c.expectedRevision, "这堂课的队列已更新，请核对当前动作。");
    const phase = plannedNextStep(s).phase;
    check(phase !== "finish" && phase !== "stopped", "本课应当收尾，请保留已完成的记录。");
    const today = dayPlan(state, event.localDay);
    check(today.canStart, today.message);
    if (c.type === "selectSessionBlock") {
      check(c.reason === "manual" || c.reason === "occupied", "请选择有效的换序原因。");
      const target = s.blocks.find(item => item.id === c.blockId);
      check(target && target.id !== block.id && (s.blockStatuses?.[target.id] ?? "pending") === "pending",
        "请选择队列中另一项待练动作。");
      if (c.reason === "occupied") {
        const nextIndex = nextPendingBlockIndex(s.blocks, s.blockStatuses, s.activeBlockIndex ?? 0);
        check(s.blocks[nextIndex]?.id === target.id, "下一项已变化，请核对当前队列。");
      }
      const blocks = reorderSessionBlocks(s.blocks, block.id, target.id, c.reason);
      enterBlock(s, blocks, blocks.findIndex(item => item.id === target.id));
    } else {
      check(c.blockId === block.id, "当前正在练另一项，请核对后确认。");
      check(c.type === "skipSessionBlock" || phase === "block-complete", "请先记录本项剂量，也可以跳过或提前收尾。");
      s.blockStatuses = { ...s.blockStatuses, [block.id]: c.type === "skipSessionBlock" ? "skipped" : "completed" };
      const nextIndex = nextPendingBlockIndex(s.blocks, s.blockStatuses, s.activeBlockIndex ?? 0);
      if (nextIndex >= 0) enterBlock(s, s.blocks, nextIndex);
      else delete s.nextSetPreparation;
    }
  } else if(c.type==="replacePlannedActivity") {
    check(!block, "多动作课请从当前队列选择待练动作。");
    check(s.planRulesVersion===4 && s.status==="active" && c.confirmed===true && c.expectedRevision===s.revision,"这堂课已更新，请重新核对本课候选。");
    check(s.sets.length===0,"已经记录主练组，不能改成另一个动作。");
    const original=mainExercise(s) ?? (s.plannedDay?.items.some(item=>item.kind==="warmup") ? "walk" : null);
    check(original && c.activityId!==original,"请选择本课的另一项活动。");
    check(dayPlan(state,event.localDay).canStart,"当前身体情况需要先暂停训练。");
    const readiness=stationReadiness(state,c.activityId,event.localDay);
    check(readiness.canUse,readiness.message);
    s.plannedDay=replaceSessionActivity(state,s,c.activityId);
    s.workGoal=s.plannedDay.items.find(item=>item.kind==="work")?.sets??0;
    s.substitutedFrom??=original;
    s.station=null;
  } else if (c.type === "replaceSessionWithWalk") {
    check(!block, "多动作课请从当前队列选择待练动作。");
    const original = mainExercise(s);
    check(s.executionVersion === 3 && s.planRulesVersion!==4 && s.plannedDay && s.status === "active" && c.confirmed === true && c.expectedRevision === s.revision, "这堂课已更新，请重新确认替代动作。");
    check(original && original !== "walk" && !s.sets.length, "已经记录的主练不能换成其他动作。");
    check(dayPlan(state,event.localDay).canStart && stationReadiness(state, "walk", event.localDay).canUse, "先核对身体恢复情况，再决定能否走路。");
    const minutes = Math.min(15, s.budgetMinutes ?? s.plannedDay.minutes) - (s.walkWarmupMinutes ?? 0);
    check(minutes > 0, "本次可用时间已经用完，可以记录后收尾。");
    s.plannedDay = {...s.plannedDay,title:"本次改为平地步行",minutes,items:[{id:"walk-replacement", exerciseId:"walk", title:"平地步行",kind:"walk",minutes,sets:1,reps:null,restSeconds:0,note:"到场后本人同意替代，记录实际分钟。"}]};
    delete s.plannedDay.progression;
    s.station=null;
    s.workGoal=0;
    s.substitutedFrom=original;
  } else if (c.type === "completeWalkWarmup") {
    if (s.walkWarmupMinutes !== undefined) {
      check(
        s.walkWarmupMinutes === c.minutes,
        "本堂步行热身已记录，请核对已有分钟数。",
      );
      return next;
    }
    check(s.status === "active", "这次训练已结束。");
    check(
      !s.sets.length && (!s.station || s.station.exerciseId === "walk"),
      "已有器械或训练实绩，不能追加本堂步行热身。",
    );
    const today = dayPlan(state, event.localDay);
    check(today.canStart, today.message);
    const readiness = stationReadiness(state, "walk", event.localDay);
    check(readiness.canUse, readiness.message);
    const target = walkWarmupTarget(s, state);
    if (s.executionVersion === 3)
      check(s.plannedDay?.items.some(item => item.exerciseId === "walk" && item.kind === "warmup"), "本课没有独立的走道热身。");
    check(
      Number.isFinite(c.minutes) && c.minutes > 0 && c.minutes <= target,
      "请填写实际步行热身分钟，最多为本堂目标 " + target + " 分钟。",
    );
    s.walkWarmupMinutes = c.minutes;
    s.station = null;
  } else if (c.type === "recovery") {
    if (s.executionVersion === 3) {
      check(hasSessionActivity(s), "这次没有已做活动，无需训练后回访。");
    }
    check(
      s.status !== "active" &&
        validDay(c.day) &&
        c.day >= followingDay(s.endedDay ?? s.day) &&
        c.day <= event.localDay,
      "请在实际结束训练的次日或之后回访。",
    );
    check(
      ["good", "sore", "pain", "unwell"].includes(c.feeling),
      "请选择恢复感受。",
    );
    check(
      !s.recovery || c.day >= s.recovery.day,
      "这次回访已有更新的记录，请刷新后核对。",
    );
    check(
      c.medicallyCleared === undefined ||
        typeof c.medicallyCleared === "boolean",
      "请明确确认是否得到专业恢复意见。",
    );
    check(
      !c.medicallyCleared ||
        (c.feeling === "good" && s.stoppedFor === "urgent"),
      "专业恢复确认只适用于已自报恢复良好的紧急停止记录。",
    );
    const invalidatedLoadProposal = (c.feeling === "pain" || c.feeling === "unwell") &&
      proposals(state, event.localDay).some((p) =>
        p.sessionIds.includes(s.id) && (p.status === "pending" || p.status === "accepted"));
    s.recovery = {
      day: c.day,
      feeling: c.feeling,
      recordedOrder: next.seen.length,
      ...(invalidatedLoadProposal ? { invalidatedLoadProposal: true } : {}),
      ...(c.medicallyCleared ? { medicallyCleared: true } : {}),
    };
  } else if (c.type === "prepareNextSet") {
    check(dayPlan(state, event.localDay).canStart, "当前身体情况需要先暂停训练。");
    s.nextSetPreparation = prepareNextSet(s, c, event.at);
  } else if (c.type === "set" || c.type === "correctSet") {
    const existing = s.sets.findIndex((set) => set.id === c.setId);
    const setStation=s.sets[existing]?.station ?? s.station;
    check(setStation && c.setId.trim(), "请先确认器械或徒手动作。");
    const blockId = existing >= 0 ? s.sets[existing].blockId : block?.id;
    check(c.blockId === undefined || c.blockId === blockId, "这组属于另一项动作，请重新核对。");
    if (c.type === "set" && existing >= 0) {
      const previous = s.sets[existing];
      const input = setInput(c, setStation, s.executionVersion);
      check(
        previous.phase === input.phase &&
          previous.load === input.load &&
          previous.reps === input.reps &&
          previous.minutes === input.minutes &&
          previous.pain === input.pain &&
          previous.stability === input.stability &&
          previous.feel === input.feel,
        "该组已保存，如需修改请使用更正。",
      );
      return next;
    }
    check(
      c.type === "correctSet" ? existing >= 0 : s.status === "active",
      "当前不能写入这组训练。",
    );
    if (s.executionVersion === 3) {
      check(c.expectedRevision === s.revision, "这堂训练已在其他页面更新，请核对最新记录后再提交。");
      if(c.type === "correctSet") {
        check(c.pain === s.sets[existing].pain,"更正组数据须保留当时记录的疼痛状态。");
      } else {
        check(dayPlan(state,event.localDay).canStart, "当前身体情况需要先暂停训练。");
        if (block) {
          const readiness = stationReadiness(state, block.exerciseId, event.localDay);
          check(readiness.canUse, readiness.message);
        }
        const nextStep=plannedNextStep(s);
        check(nextStep.phase === c.phase, "本堂当前的组次或动作已改变，请核对后再记录。");
      }
    }
    const input = setInput(c, setStation, s.executionVersion);
    if (
      c.type === "set" &&
      input.phase === "work" &&
      input.pain === "none" &&
      !timed(setStation)
    ) {
      check(getNextStep(s).phase !== "trial", "请先完成可控的试做组。");
    }
    const row: LoggedSet = {
      ...input,
      ...(c.type === "correctSet" && input.stability === undefined && s.sets[existing].stability !== undefined
        ? {stability: s.sets[existing].stability}
        : {}),
      id: c.setId,
      ...(blockId ? {blockId} : {}),
      at: existing < 0 ? event.at : s.sets[existing].at,
      ...(s.executionVersion === 3 ? {station:{...setStation}} : {}),
    };
    if (!block || block.id === blockId) {
      delete s.nextSetPreparation;
      if (c.type === "set") delete s.blockEntrySetId;
    }
    s.sets =
      existing < 0
        ? [...s.sets, row]
        : s.sets.map((v, index) => (index === existing ? row : v));
    if (!block && s.executionVersion === 3 && s.plannedDay && s.plannedDay.progression?.applied) {
      s.plannedDay=s.sets.reduce((lesson,set)=>lessonForActualLoad(lesson,set.load),s.plannedDay);
    }
    if (input.pain !== "none") {
      s.status = "stopped";
      s.endedDay ??= event.localDay;
      s.stoppedFor = s.stoppedFor === "urgent" ? "urgent" : input.pain;
    }
  } else {
    if (c.type === "finish" && s.status !== "active") {
      check(
        !c.activityOnly || s.activityOnly,
        "这次训练已收尾，请核对已有的训练记录。",
      );
      return next;
    }
    check(s.status === "active", "这次训练已结束。");
    if (c.type === "station" || c.type === "confirmExerciseStation") {
      if (block) check((s.blockStatuses?.[block.id] ?? "pending") === "pending", "这节课的动作已结束。");
      if(s.executionVersion === 3 || c.type === "confirmExerciseStation") {
        check(s.executionVersion === 3 && c.type === "confirmExerciseStation" && c.confirmed === true && c.expectedRevision === s.revision, "请重新核对本课器械、场地和操作方式。");
        const activityId=mainExercise(s);
        check(activityId && matchesActivity(c.station,activityId), "设备类型或计量单位没有匹配本课动作。");
      }
      validateStation(c.station,s.executionVersion);
      if (s.plannedDay) {
        check(
          block ? block.exerciseId === c.station.exerciseId : s.plannedDay.items.some(
            (item) =>
              item.exerciseId === c.station.exerciseId &&
              item.kind !== "warmup",
          ),
          "本课没有安排这个主动作，请核对已确认的课程。",
        );
        check(
          c.station.exerciseId !== "chest-press" ||
            c.station.kind === "machine",
          "请确认现场的配重式推胸机。",
        );
      }
      const readiness = stationReadiness(state, c.station.exerciseId, s.executionVersion === 3 ? event.localDay : s.day);
      check(readiness.canUse, readiness.message);
      if (currentBlockSets(s).length && (!s.station || !sameStationSetup(s.station,c.station))) {
        check(s.executionVersion === 3 && c.type === "confirmExerciseStation" &&
          c.switching === true && s.station && (plannedNextStep(s).phase === "work" || !currentStationSets(s).length) &&
          (s.station.kind === "machine" || s.station.kind === "freeweight"),
          "已有记录，不能把原组移到另一台机器。请核对能否换机，已完成或动作不稳时请先收尾。");
        delete s.nextSetPreparation;
        const previous=s.station;
        s.sets=s.sets.map(row=>row.station ? row : {...row,station:{...previous}});
      }
      s.station = { ...c.station };
      if (block) {
        s.blockStations = { ...s.blockStations, [block.id]: s.station };
      } else if (s.executionVersion === 3 && s.plannedDay) {
        s.plannedDay = lessonForStation(s.plannedDay,s.station);
        s.workGoal = s.plannedDay.items.find(item=>item.kind==="work")?.sets ?? 0;
      }
    } else if (c.type === "stop") {
      check(c.pain === "urgent" || c.pain === "local", "请选择停止原因。");
      s.status = "stopped";
      s.stoppedFor = c.pain;
      s.endedDay = event.localDay;
    } else if (c.type === "finish") {
      if (c.activityOnly === true) s.activityOnly = true;
      s.status = "finished";
      s.endedDay = event.localDay;
    }
  }
  if (s.status !== "active") delete s.nextSetPreparation;
  s.revision = event.id;
  next.sessions = state.sessions.map((v, index) => (i === index ? s : v));
  if (urgentNeedsClearance(s, event.localDay)) {
    next.sessions = next.sessions.map((active) =>
      active.status === "active"
        ? {
            ...clearSetPreparation(active),
            status: "stopped",
            stoppedFor: "priorUrgent",
            endedDay: event.localDay,
            revision: event.id,
          }
        : active,
    );
  }
  if (c.type === "recovery" && c.feeling !== "good") {
    next.sessions = next.sessions.map((active) => {
      if (active.status !== "active") return active;
      if (c.feeling === "sore") {
        if (c.day !== event.localDay) return active;
        const budget = Math.min(
          active.budgetMinutes ?? dayPlan(next, active.day).minutes,
          20,
        );
        if (activeSessionBlock(active)) return shortenBlockSession(active, budget, "light", event.id);
        const lesson = active.plannedDay
          ? adaptPlannedDay(active.plannedDay, budget, true)
          : null;
        return {
          ...clearSetPreparation(active),
          mode: "light",
          budgetMinutes: budget,
          ...(lesson ? { plannedDay: lesson } : {}),
          workGoal: Math.min(active.workGoal, 1),
          revision: event.id,
        };
      }
      if (
        c.feeling === "unwell" ||
        c.day === event.localDay ||
        (activeSessionBlock(active) || activeSessionBlock(s)
          ? [...new Set([mainExercise(active), ...active.sets.map(row => row.station?.exerciseId)])]
            .some(id => !!id && involvedExercise(s, id))
          : active.station?.exerciseId === s.station?.exerciseId)
      ) {
        return {
          ...clearSetPreparation(active),
          status: "stopped",
          stoppedFor: c.feeling === "unwell" ? "illness" : "local",
          endedDay: event.localDay,
          revision: event.id,
        };
      }
      return active;
    });
  }
  return next;
}
export function replay(events: readonly CoachEvent[]): CoachState {
  return events.reduce(applyEvent, emptyState());
}
