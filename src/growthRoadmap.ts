import {
  needsReturnCheck,
  stationReadiness,
  urgentNeedsClearance,
  type CoachState,
  type Session,
} from "./coach.ts";
import { nextDay } from "./common.ts";
import { activities, equipmentCatalog, type ActivityId } from "./knowledge.ts";
import type { EquipmentId } from "./equipmentCatalog.ts";
import { capabilityEvidence } from "./profileDimensions.ts";
import { comfortableSet } from "./sessionRules.ts";
import { profileInsights, type MachineEvidence } from "./trainingEvidence.ts";

export const growthStages = [
  {
    stage: 1,
    title: "场馆适应期",
    goal: "认熟一台固定器械，练习试重，记下实际到访。",
  },
  {
    stage: 2,
    title: "动作巩固期",
    goal: "按课表练稳动作，逐渐积累 2–3 组可比较的正式组。",
  },
  {
    stage: 3,
    title: "短板补齐与分化期",
    goal: "从记录较少的维度选一项练习，熟悉后可核对二级器材。",
  },
  {
    stage: 4,
    title: "自主进阶期",
    goal: "按个人目标安排周期，结合回访为减量和恢复留出时间。",
  },
] as const;

type Stage = (typeof growthStages)[number]["stage"];
type Coverage = ReturnType<typeof capabilityEvidence>;
type Axis = Coverage["axes"][number]["id"];
type RecommendationStatus =
  "hold" | "baseline" | "balanced" | "available" | "unavailable";

function milestones(sessions: Session[], coverage: Coverage) {
  const visits = sessions.filter(
    (s) =>
      s.activityOnly ||
      (s.walkWarmupMinutes ?? 0) > 0 ||
      s.sets.some((r) => r.reps > 0 || (r.minutes ?? 0) > 0),
  );
  const days = new Set(visits.map((s) => s.day));
  const weeks = new Set(
    Array.from(days, (day) => {
      const weekday = new Date(day + "T12:00:00Z").getUTCDay();
      return nextDay(day, -((weekday + 6) % 7));
    }),
  );
  return {
    activeWeeks: weeks.size,
    visitDays: days.size,
    workSets: visits.reduce(
      (sum, s) =>
        sum + s.sets.filter((r) => r.phase === "work" && r.reps > 0).length,
      0,
    ),
    coveredAxes: coverage.axes.filter((axis) => axis.latest).length,
  };
}

type Metric = keyof ReturnType<typeof milestones>;
const requirements: Record<Stage, [Metric, number][]> = {
  1: [],
  2: [
    ["activeWeeks", 2],
    ["visitDays", 4],
    ["workSets", 1],
  ],
  3: [
    ["activeWeeks", 4],
    ["visitDays", 8],
    ["coveredAxes", 3],
  ],
  4: [
    ["activeWeeks", 8],
    ["visitDays", 16],
  ],
};
const metricLabels: Record<Metric, { label: string; unit: string }> = {
  activeWeeks: { label: "活跃训练周", unit: "周" },
  visitDays: { label: "有效到访天数", unit: "天" },
  workSets: { label: "力量正式组", unit: "组" },
  coveredAxes: { label: "累计覆盖维度", unit: "个维度" },
};

// 同一器材设置逐日比较；两次有可比实绩的到访之间，每台器材最多计一次。
function comparableProgressions(machines: MachineEvidence[]) {
  let count = 0;
  for (const machine of machines) {
    if (machine.station.direction !== "resistance") continue;
    const days = new Map<string, Map<number, number>>();
    for (const visit of machine.visits) {
      if (!visit.work.length) continue;
      const best = days.get(visit.day) ?? new Map<number, number>();
      for (const row of visit.work) {
        if (row.load !== null && !row.loadUnknown && comfortableSet(row))
          best.set(row.load, Math.max(best.get(row.load) ?? 0, row.reps));
      }
      days.set(visit.day, best);
    }
    let previous = new Map<number, number>();
    for (const day of [...days.keys()].sort()) {
      const current = days.get(day)!;
      // 同重次数增加，或次数不降且实绩比上次最高阻力更高。
      const priorHighest = Math.max(...previous.keys());
      if (
        [...current].some(
          ([load, reps]) =>
            (previous.has(load) && reps > previous.get(load)!) ||
            (load > priorHighest &&
              reps >= (previous.get(priorHighest) ?? Infinity)),
        )
      )
        count++;
      previous = current;
    }
  }
  return count;
}

function recoveryHold(state: CoachState, sessions: Session[], day: string) {
  const holds: { since: string; reason: string }[] = [];
  for (const s of sessions) {
    const end = s.endedDay ?? s.day;
    const recovery = s.recovery && s.recovery.day <= day ? s.recovery : null;
    if (urgentNeedsClearance(s, day)) {
      holds.unshift({
        since: end,
        reason:
          "紧急不适的回访尚待专业恢复确认。请先在原记录核对，再考虑升级。",
      });
    } else if (recovery?.feeling === "pain" || recovery?.feeling === "unwell") {
      holds.push({
        since: s.stoppedFor ? end : recovery.day,
        reason: "回访仍有疼痛或不适。请先休息，在原回访中更新实际恢复情况。",
      });
    } else if (
      (s.stoppedFor === "local" || s.stoppedFor === "illness") &&
      !recovery
    ) {
      holds.push({
        since: end,
        reason: "上次因疼痛或不适中止的训练还没有恢复回访，请先核对身体状态。",
      });
    }
  }
  const healthChange = state.changes
    .filter(
      (c) => c.day <= day && (c.reason === "illness" || c.reason === "pain"),
    )
    .sort((a, b) => a.day.localeCompare(b.day))
    .at(-1);
  if (healthChange) {
    // 原课回访已确认恢复后，开练前的本人核对仍由现有训练入口完成。
    const recovered = sessions.some(
      (s) =>
        (s.endedDay ?? s.day) === healthChange.day &&
        s.stoppedFor &&
        s.recovery?.feeling === "good" &&
        s.recovery.day <= day &&
        !urgentNeedsClearance(s, day),
    );
    const returned = sessions.some(
      (s) => s.day > healthChange.day && s.returnedAfterHealthCheck,
    );
    if (
      healthChange.day === day ||
      (!recovered && !returned && needsReturnCheck(state, day))
    )
      holds.push({
        since: healthChange.day,
        reason: "病痛调整后，先按计划完成恢复核对，再考虑升级。",
      });
  }
  if (state.plan?.mode === "guidance")
    holds.push({
      since: state.plan.startDate < day ? state.plan.startDate : day,
      reason: state.plan.summary,
    });

  const safetyHold = holds.length > 0;
  // 「近期连续」按最近 14 天内连续两次已提交回访判断；新一次良好反馈会结束这段观察。
  // 同日补填多课只算一个观察日；当天有一份偏差反馈就保留这一事实。
  const feedbackDays = new Map<string, boolean>();
  for (const { recovery } of sessions) {
    if (recovery && recovery.day <= day)
      feedbackDays.set(
        recovery.day,
        !!feedbackDays.get(recovery.day) || recovery.feeling !== "good",
      );
  }
  const recent = [...feedbackDays.keys()].sort().reverse();
  if (
    recent[1] >= nextDay(day, -13) &&
    feedbackDays.get(recent[0]) &&
    feedbackDays.get(recent[1])
  ) {
    // 新反馈延续已有暂停时，冻结起点不能随第三、第四次回访向后移动。
    let index = 1;
    while (
      feedbackDays.get(recent[index + 1]) &&
      recent[index + 1] >= nextDay(recent[index - 1], -13)
    )
      index++;
    holds.push({
      since: recent[index - 1],
      reason:
        "近 14 天最近两次回访都记录了酸胀或不适。先按恢复感受调整下一课。",
    });
  }
  if (!holds.length) return null;
  return {
    kind: safetyHold ? "safety" as const : "recovery" as const,
    reason: holds[0].reason,
    since: holds.map((h) => h.since).sort()[0],
  };
}

export const growthExercises: Record<Axis, readonly ActivityId[]> = {
  push: ["chest-press", "wall-pushup", "pec-fly"],
  pull: ["seated-row", "lat-pulldown"],
  lower: ["leg-press", "chair-rise", "leg-extension"],
  core: ["wall-pushup"],
  cardio: ["walk", "recumbent-bike", "treadmill-walk"],
};

function recommendationsFor(
  state: CoachState,
  day: string,
  stage: Stage,
  coverage: Coverage,
) {
  const input = state.plan?.input;
  const known = new Map<EquipmentId, string>(
    Object.entries({
      ...input?.equipmentExperience,
      ...input?.siteReadiness,
    }) as [EquipmentId, string][],
  );
  const nextWeekEnd = nextDay(
    day,
    13 - ((new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7),
  );
  const futureUnavailable = new Set<EquipmentId>();
  for (const [date, entry] of Object.entries(
    input?.sessionReadiness ?? {},
  ).sort(([a], [b]) => a.localeCompare(b))) {
    if (date <= day) known.set(entry.equipmentId, entry.status);
    else if (
      date <= nextWeekEnd &&
      (entry.status === "unavailable" || entry.status === "needs-help")
    )
      futureUnavailable.add(entry.equipmentId);
  }
  const weakest = Math.min(...coverage.axes.map((a) => a.days));
  const sorted = coverage.axes.filter((a) => a.days === weakest);
  return sorted
    .flatMap((axis) => {
      const options = growthExercises[axis.id]
        .filter((id) => {
          const eq = activities[id].equipmentId;
          return (
            equipmentCatalog[eq].difficulty <= (stage >= 3 ? 2 : 1) &&
            !futureUnavailable.has(eq) &&
            known.get(eq) !== "unavailable" &&
            known.get(eq) !== "needs-help" &&
            !state.preferences.some(
              (p) => p.day <= day && p.exerciseId === id && p.choice === "less",
            ) &&
            stationReadiness(state, id, day).canUse
          );
        })
        .sort(
          (a, b) =>
            Number(known.get(activities[b].equipmentId) === "ready") -
            Number(known.get(activities[a].equipmentId) === "ready"),
        );
      const activityId = options[0];
      if (!activityId) return [];
      const equipmentId = activities[activityId].equipmentId;
      const eq = equipmentCatalog[equipmentId];
      return [
        {
          axis: axis.id,
          axisLabel: axis.label,
          days: axis.days,
          activityId,
          equipmentId,
          equipmentName: eq.name,
          difficulty: eq.difficulty as 1 | 2,
          note:
            axis.id === "core"
              ? "靠墙俯卧撑时留意身体保持一线，按能控制的幅度试做。"
              : eq.difficultyNote,
        },
      ];
    })
    .filter(
      (item, index, options) =>
        options.findIndex((other) => other.activityId === item.activityId) ===
        index,
    )
    .slice(0, 2);
}

export function growthRoadmap(state: CoachState, day: string) {
  const sessions = state.sessions.filter(
    (s) => s.day <= day && (s.endedDay ?? s.day) <= day,
  );
  const coverage = capabilityEvidence(sessions, day);
  const metrics = {
    ...milestones(sessions, coverage),
    comparableProgressions: comparableProgressions(
      profileInsights({ ...state, sessions }, day).machines,
    ),
  };
  const hold = recoveryHold(state, sessions, day);
  // 暂停期间仍如实展示训练量，阶段只依据暂停前已经取得的实绩。
  const before = hold
    ? sessions.filter((s) => (s.endedDay ?? s.day) < hold.since)
    : sessions;
  const unlocked = hold
    ? milestones(before, capabilityEvidence(before, day))
    : metrics;
  const current = growthStages
    .filter((s) =>
      requirements[s.stage].every(([key, min]) => unlocked[key] >= min),
    )
    .at(-1)!;
  const nextStage = growthStages.at(current.stage)?.stage ?? null;
  const conditions = (nextStage ? requirements[nextStage] : []).map(
    ([key, required]) => ({
      ...metricLabels[key],
      current: metrics[key],
      required,
      remaining: Math.max(0, required - metrics[key]),
    }),
  );
  let recommendationStatus: RecommendationStatus;
  let recommendations: ReturnType<typeof recommendationsFor> = [];
  if (hold) recommendationStatus = "hold";
  else if (!coverage.recordedDays) recommendationStatus = "baseline";
  else if (coverage.axes.every((axis) => axis.days === coverage.axes[0].days))
    recommendationStatus = "balanced";
  else {
    recommendations = recommendationsFor(state, day, current.stage, coverage);
    recommendationStatus = recommendations.length ? "available" : "unavailable";
  }
  return {
    ...current,
    metrics,
    coverage,
    holdReason: hold?.reason ?? null,
    holdKind: hold?.kind ?? null,
    nextStage,
    conditions,
    recommendations,
    recommendationStatus,
  };
}
