import { dayPlan, stationReadiness, type CoachState } from "./coach.ts";
import { growthRoadmap } from "./growthRoadmap.ts";
import { activities, type ActivityId } from "./knowledge.ts";
import { plannedDayFor, type OnboardingDraft } from "./planning.ts";
import { safetyPending } from "./trainingScheme.ts";

/** 给未来的课编排时，只使用编排当日已经发生的训练和回访。 */
export function observedTraining(state: CoachState, asOf: string): CoachState {
  return {
    ...state,
    sessions: state.sessions
      .filter((s) => s.day <= asOf && (s.endedDay ?? s.day) <= asOf)
      .map((s) =>
        s.recovery && s.recovery.day > asOf ? { ...s, recovery: null } : s,
      ),
  };
}

export function dayEquipmentContext(
  observed: CoachState,
  input: OnboardingDraft,
  day: string,
  asOf: string,
  originalDate = day,
) {
  const readiness = { ...input.equipmentExperience, ...input.siteReadiness };
  for (const [date, entry] of Object.entries(input.sessionReadiness ?? {}).sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    if (date <= asOf || date === originalDate || date === day)
      readiness[entry.equipmentId] = entry.status;
  }
  const allowedExerciseIds = (Object.keys(activities) as ActivityId[]).filter(
    (id) => {
      const status = readiness[activities[id].equipmentId];
      return (
        status !== "unavailable" &&
        status !== "needs-help" &&
        stationReadiness(observed, id, day).canUse &&
        !observed.preferences.some(
          (p) => p.exerciseId === id && p.day === day && p.choice === "today",
        )
      );
    },
  );
  return { readiness, allowedExerciseIds };
}

/** 编辑器与回放命令共享同一份当时可用的时间、场地与恢复条件。 */
export function dayBlockPlanningContext(
  state: CoachState,
  day: string,
  asOf: string,
) {
  const plan = state.plan;
  const lesson = plannedDayFor(state, day);
  const observed = observedTraining(state, asOf);
  const adjustment = dayPlan(observed, day);
  const budgetMinutes = Math.min(
    lesson?.budgetMinutes ?? 0,
    plan?.minutes ?? 0,
    adjustment.minutes,
  );
  const denied = (reason: string) => ({
    allowed: false,
    reason,
    budgetMinutes,
    allowedExerciseIds: [] as ActivityId[],
  });
  if (!plan || !lesson || day < asOf || plan.mode !== "training")
    return denied("请选择尚待训练的课程。");
  if (
    state.sessions.some(
      (s) =>
        s.day === day ||
        (s.planId === plan.id &&
          s.plannedDay?.originalDate === lesson.originalDate &&
          !s.movedTo),
    )
  )
    return denied("这堂课已有开练记录，沿用开练时的编排。");
  const { input } = plan;
  if (
    lesson.courseType === "familiarity" ||
    !lesson.items.some(
      (item) =>
        item.kind === "work" || item.kind === "walk" || item.kind === "cardio",
    ) ||
    (input.walkFirstVisit &&
      lesson.originalDate ===
        (input.firstVisitDate ?? plan.days[0]?.originalDate)) ||
    (input.planMode === "single" && input.machineExperience !== "independent")
  )
    return denied("本次先按原来的入门体验课练习。");
  if (
    safetyPending(input).length ||
    !adjustment.canStart ||
    adjustment.mode !== "normal"
  )
    return denied("当前请先按已调整的课程和活动限制安排训练。");
  const roadmap = growthRoadmap(observed, asOf);
  if (roadmap.holdReason) return denied(roadmap.holdReason);
  if (budgetMinutes < 40 && roadmap.stage < 2)
    return denied("进入动作巩固期或单次可用 40 分钟后，可编排多动作。");
  const { allowedExerciseIds } = dayEquipmentContext(
    observed,
    input,
    day,
    asOf,
    lesson.originalDate,
  );
  return { allowed: true, budgetMinutes, reason: "", allowedExerciseIds };
}
