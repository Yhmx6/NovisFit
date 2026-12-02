import { dayPlan, type CoachState } from "./coach.ts";
import { nextDay } from "./common.ts";
import { dayEquipmentContext, observedTraining } from "./dayBlockPlan.ts";
import { growthExercises, growthRoadmap } from "./growthRoadmap.ts";
import { activities, equipmentCatalog, type ActivityId } from "./knowledge.ts";
import {
  buildMultiExerciseBlocks,
  totalBlockMinutes,
} from "./multiExercise.ts";
import type { OnboardingDraft, PlannedDay } from "./planning.ts";
import { createLesson, safetyPending, validDate } from "./trainingScheme.ts";

const strategyLabels = {
  baseline: "单动作基础周",
  "weakness-fill": "补齐短板 · 巩固课表",
  "upper-lower": "上下肢分化升级",
  "push-pull-lower": "推拉下肢分化升级",
  deload: "减载恢复周（Deload）",
} as const;
export type UpgradeStrategy = keyof typeof strategyLabels;
export interface NextWeekUpgradeProposal {
  canApply: boolean;
  holdReason?: string;
  strategy: UpgradeStrategy;
  strategyLabel: string;
  targetWeekStart: string;
  targetWeekEnd: string;
  focusSummary: string;
  reasons: string[];
  days: PlannedDay[];
}
type Axis = keyof typeof growthExercises;
type AxisCoverage = ReturnType<
  typeof growthRoadmap
>["coverage"]["axes"][number];

/** 保留已发生的实绩、手动改期与本人选定的首次适应课。 */
function isProtectedUpgradeDate(state: CoachState, date: string) {
  const plan = state.plan;
  const firstVisit = plan?.input.firstVisitDate ?? plan?.days[0]?.originalDate;
  return (
    (date === firstVisit &&
      (plan?.input.walkFirstVisit ||
        plan?.days.some(
          (day) =>
            day.originalDate === firstVisit && day.courseType === "familiarity",
        ))) ||
    state.sessions.some(
      (s) =>
        s.day === date ||
        s.endedDay === date ||
        (s.planId === plan?.id && s.plannedDay?.originalDate === date),
    ) ||
    state.changes.some(
      (c) =>
        (!c.planId || c.planId === plan?.id) &&
        (c.toDay === date ||
          (c.day === date &&
            (c.skip ||
              c.toDay ||
              c.reason === "pain" ||
              c.reason === "illness"))),
    ) ||
    !!plan?.pendingSlots?.some((slot) => slot.date === date && slot.closed)
  );
}

function recentRecovery(state: CoachState, today: string) {
  const from = nextDay(today, -13);
  const observations = new Map<string, "良好" | "疲劳" | "酸胀">();
  for (const { recovery } of state.sessions) {
    if (!recovery || recovery.day < from || recovery.day > today) continue;
    if (recovery.feeling === "sore") observations.set(recovery.day, "酸胀");
    else if (recovery.feeling === "good" && !observations.has(recovery.day))
      observations.set(recovery.day, "良好");
  }
  for (const change of state.changes) {
    if (
      change.day >= from &&
      change.day <= today &&
      (change.reason === "fatigue" || change.reasons?.includes("fatigue"))
    )
      observations.set(change.day, "疲劳");
  }
  return [...observations].sort(([a], [b]) => b.localeCompare(a)).slice(0, 2);
}

function draftSafety(
  draft: OnboardingDraft | null,
  confirmed: OnboardingDraft,
) {
  const pending = safetyPending(confirmed);
  if (pending.length) return pending.join(" ");
  if (!draft) return undefined;
  // 尚在修改的资料不取代计划，但已报告的新限制要先处理。
  const relevant = {
    ...confirmed,
    adult: draft.adult ?? confirmed.adult,
    age: draft.age ?? confirmed.age,
    health: draft.health || confirmed.health,
    limitations: draft.limitations || confirmed.limitations,
    limitationsStatus: draft.limitationsStatus || confirmed.limitationsStatus,
  };
  return safetyPending(relevant)[0];
}

function strategyFor(
  stage: number,
  minutes: number,
  frequency: number,
): UpgradeStrategy {
  if (minutes < 40 || stage === 1) return "baseline";
  if (stage === 2 || frequency < 2) return "weakness-fill";
  return frequency === 2 ? "upper-lower" : "push-pull-lower";
}

interface FocusDay {
  title: string;
  axes: Axis[];
}

function focusDays(strategy: UpgradeStrategy, ranked: Axis[]): FocusDay[] {
  if (strategy === "deload")
    return [
      { title: "轻量恢复", axes: ["cardio", "lower", "core", "push", "pull"] },
    ];
  if (strategy === "weakness-fill" || strategy === "baseline")
    return ranked.map((axis, index) => ({
      title: strategy === "baseline" ? "基础练习" : "短板巩固",
      axes: [...ranked.slice(index), ...ranked.slice(0, index)],
    }));
  const groups: FocusDay[] =
    strategy === "upper-lower"
      ? [
          { title: "上肢", axes: ["push", "pull", "core"] },
          { title: "下肢与耐力", axes: ["lower", "cardio"] },
        ]
      : [
          { title: "推与稳定", axes: ["push", "core"] },
          { title: "拉", axes: ["pull"] },
          { title: "下肢与耐力", axes: ["lower", "cardio"] },
        ];
  const rank = (axis: Axis) => ranked.indexOf(axis);
  for (const group of groups) group.axes.sort((a, b) => rank(a) - rank(b));
  return groups.sort((a, b) => rank(a.axes[0]) - rank(b.axes[0]));
}

function exerciseChoices(
  state: CoachState,
  today: string,
  date: string,
  stage: number,
  budget: number,
  deload: boolean,
) {
  const input = state.plan!.input;
  const { readiness, allowedExerciseIds } = dayEquipmentContext(
    state,
    input,
    date,
    today,
  );
  const known = new Set(
    state.sessions.flatMap((s) =>
      s.sets
        .filter((row) => row.reps > 0 || (row.minutes ?? 0) > 0)
        .map((row) => (row.station ?? s.station)?.exerciseId),
    ),
  );
  const usable = allowedExerciseIds.filter((id) => {
    const equipment = activities[id].equipmentId;
    if (
      input.machineReadiness === "needs-help" &&
      equipment === "chest-press" &&
      readiness[equipment] !== "ready"
    )
      return false;
    // 旧计划对场地的确认以勾选清单保存，新版则按课次核对。
    if (
      state.plan!.rulesVersion <= 2 &&
      !input.equipment.some((confirmed) => confirmed === equipment)
    )
      return false;
    if (
      state.preferences.some(
        (p) => p.day <= today && p.exerciseId === id && p.choice === "less",
      )
    )
      return false;
    return (
      (activities[id].kind === "time" || budget >= (deload ? 3 : 6)) &&
      equipmentCatalog[equipment].difficulty <= (stage >= 3 ? 2 : 1)
    );
  });
  const preference = (id: ActivityId) =>
    Number(readiness[activities[id].equipmentId] === "ready") * 2 +
    Number(known.has(id));
  const forAxis = (axis: Axis) =>
    growthExercises[axis]
      .filter((id) => usable.includes(id))
      .sort((a, b) => preference(b) - preference(a));
  return { forAxis, usable };
}

function selectExercises(
  focus: FocusDay,
  forAxis: (axis: Axis) => ActivityId[],
  limit: number,
) {
  const choices = focus.axes.map(forAxis);
  const distinct = new Set<ActivityId>();
  // 每个维度先选一个动作，还有余量才加同维度的第二项。
  for (const axis of choices) if (axis[0]) distinct.add(axis[0]);
  for (const axis of choices) for (const id of axis) distinct.add(id);
  return [...distinct].slice(0, limit);
}

function upgradeLesson(
  input: OnboardingDraft,
  date: string,
  week: number,
  ids: ActivityId[],
  budget: number,
  strategy: UpgradeStrategy,
  focus: FocusDay,
): PlannedDay {
  const main = ids[0];
  const deload = strategy === "deload";
  const timed = activities[main].kind === "time";
  const lesson = createLesson(
    {
      ...input,
      minutes: budget,
      siteReadiness: {},
      ...(deload ? { intensityPreference: "gentle" } : {}),
    },
    {
      date,
      week,
      primary: main,
      chosen: main,
      title: activities[main].name,
      focus: timed ? "aerobic" : "push",
    },
  );
  if (deload && !timed && budget < lesson.minutes) {
    lesson.items = lesson.items.filter((item) => item.kind === "trial");
    lesson.minutes = lesson.items.reduce((sum, item) => sum + item.minutes, 0);
  }
  if (main === "recumbent-bike") {
    lesson.items[0].kind = "cardio";
    lesson.items[0].note =
      "核对座位和停止方式，用能交谈的节奏踩踏，记录实际分钟。";
  }
  delete lesson.progression;
  lesson.courseType = timed ? "aerobic" : "strength";
  lesson.budgetMinutes = budget;
  lesson.title = focus.title + " · " + activities[main].name;
  if (ids.length >= 2) {
    lesson.blocks = buildMultiExerciseBlocks(ids, budget);
    lesson.minutes = totalBlockMinutes(lesson.blocks);
    lesson.title = focus.title + "串行课";
  }
  return lesson;
}

/** 找回收到第一次升级前该日期的原课。再次打开减载预览时仍用同一个剂量基准。 */
function originalLesson(state: CoachState, date: string) {
  const plan = state.plan!;
  const current = plan.days.find((day) => day.date === date);
  if (!current?.upgradeStrategy) return current;
  for (const revision of [...state.planHistory].reverse()) {
    if (revision.id !== plan.id) continue;
    const previous = revision.days.find((day) => day.date === date);
    if (!previous?.upgradeStrategy) return previous;
  }
  return undefined;
}

export function buildNextWeekUpgrade(
  state: CoachState,
  today: string,
  options: { preferDeload?: boolean } = {},
): NextWeekUpgradeProposal {
  if (!validDate(today)) throw new Error("请核对生成下周课表的日期。");
  const offset = (new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7;
  const targetWeekStart = nextDay(today, 7 - offset);
  const targetWeekEnd = nextDay(targetWeekStart, 6);
  const observed = observedTraining(state, today);
  const roadmap = growthRoadmap(observed, today);
  const plan = state.plan;
  const weekdays = plan?.input.days ?? [];
  const maxMinutes = Math.min(
    plan?.minutes ?? 0,
    plan?.input.minutes ?? Infinity,
    state.profile?.minutes ?? Infinity,
  );
  const recent = recentRecovery(observed, today);
  const continuous =
    recent.length === 2 && recent.every(([, feeling]) => feeling !== "良好");
  const usualStrategy = strategyFor(
    roadmap.stage,
    maxMinutes,
    new Set(weekdays).size,
  );
  const strategy =
    options.preferDeload || continuous ? "deload" : usualStrategy;
  const proposal: NextWeekUpgradeProposal = {
    canApply: false,
    strategy,
    strategyLabel: strategyLabels[strategy],
    targetWeekStart,
    targetWeekEnd,
    days: [],
    focusSummary: "",
    reasons: [
      "当前为第 " +
        roadmap.stage +
        " 阶段「" +
        roadmap.title +
        "」，累计有效到访 " +
        roadmap.metrics.visitDays +
        " 天。",
    ],
  };
  const hold = (reason: string): NextWeekUpgradeProposal => ({
    ...proposal,
    days: [],
    holdReason: reason,
  });
  if (!plan || plan.mode !== "training")
    return hold(roadmap.holdReason ?? "先确认一份可执行的训练计划。");
  const safety = draftSafety(state.onboarding, plan.input);
  if (safety) return hold(safety);
  if (roadmap.holdKind === "safety") return hold(roadmap.holdReason!);
  if (
    observed.sessions.some(
      (s) =>
        (s.stoppedFor === "local" || s.stoppedFor === "illness") &&
        s.recovery?.feeling !== "good",
    )
  )
    return hold("上次因疼痛或不适停止的训练仍待确认恢复。请先更新那次回访。");
  const ranked = [...roadmap.coverage.axes].sort(
    (a, b) => a.days - b.days || a.latest.localeCompare(b.latest),
  );
  const priorities = ranked.map((axis) => axis.id);
  const groups = focusDays(usualStrategy, priorities);
  const recoveryFocus = focusDays("deload", priorities)[0];
  const lowCoverage =
    roadmap.coverage.recordedDays > 0 && ranked[0].days < ranked.at(-1)!.days;
  const evidence = (axis: AxisCoverage) =>
    axis.label + "近 28 天有 " + axis.days + " 天练习记录";
  proposal.reasons.push(
    lowCoverage
      ? evidence(ranked[0]) + "，覆盖天数最少。"
      : roadmap.coverage.recordedDays
        ? "近 28 天五个维度的覆盖天数相同。"
        : "近 28 天尚无已确认的练习记录，先建立基线。",
  );
  if (recent.length)
    proposal.reasons.push(
      "近期记录：" +
        recent.map(([day, value]) => day + " " + value).join("、") +
        "。",
    );
  if (continuous)
    proposal.reasons.push(
      "最近两个不同记录日均有疲劳或酸胀，下周采用单项轻量练习。",
    );
  else if (options.preferDeload)
    proposal.reasons.push("按你的选择，每堂安排一项轻量练习。");

  // 重新预览已应用的一周时，减载处方的分钟数不能当作用户新的可用时长。
  const schedulingState = {
    ...observed,
    plan: {
      ...plan,
      days: plan.days.map((d) =>
        d.upgradeStrategy === "deload"
          ? {
              ...d,
              budgetMinutes:
                originalLesson(state, d.date)?.budgetMinutes ?? maxMinutes,
            }
          : d,
      ),
    },
  };
  const preservedDates: string[] = [];
  for (let n = 0; n < 7; n++) {
    const date = nextDay(targetWeekStart, n);
    if (date < plan.startDate || !weekdays.includes((n + 1) % 7)) continue;
    if (isProtectedUpgradeDate(state, date)) {
      preservedDates.push(date);
      continue;
    }
    const adjustment = dayPlan(schedulingState, date);
    if (!adjustment.canStart) continue;
    const existingDay = schedulingState.plan.days.find((d) => d.date === date);
    const budget = Math.floor(
      Math.min(
        maxMinutes,
        adjustment.mode === "normal"
          ? (existingDay?.budgetMinutes ?? maxMinutes)
          : adjustment.minutes,
      ),
    );
    if (!Number.isFinite(budget) || budget < 1)
      return hold("请先确认本次可用的训练时长。");
    const original = originalLesson(state, date);
    const { forAxis, usable } = exerciseChoices(
      observed,
      today,
      date,
      roadmap.stage,
      budget,
      false,
    );
    const focus = groups[proposal.days.length % groups.length];
    const multi =
      usualStrategy !== "baseline" &&
      budget >= 40 &&
      adjustment.mode === "normal";
    let limit = 1;
    if (multi) {
      limit = budget >= 50 ? 3 : 2;
      if (roadmap.stage === 4 && budget >= 60) limit = 4;
    }
    let ids = selectExercises(focus, forAxis, limit);
    // 单项基础课在第一次观察短板后，优先保留当天原有的可行主练。
    if (
      usualStrategy === "baseline" &&
      (!lowCoverage || proposal.days.length > 0)
    ) {
      const existing = original?.items.find(
        (i) => i.kind !== "warmup",
      )?.exerciseId;
      if (existing && usable.includes(existing)) ids = [existing];
    }
    const week =
      1 +
      Math.floor(
        (Date.parse(date + "T12:00:00Z") -
          Date.parse(plan.startDate + "T12:00:00Z")) /
          604800000,
      );
    const usual = ids.length
      ? upgradeLesson(plan.input, date, week, ids, budget, usualStrategy, focus)
      : null;
    let lesson = usual;
    if (strategy === "deload") {
      const originalMinutes =
        original?.blocks && original.blocks.length >= 2
          ? totalBlockMinutes(original.blocks)
          : original?.minutes;
      const duration = Math.min(
        budget,
        usual?.minutes ?? budget,
        originalMinutes ?? budget,
      );
      const dose = Math.max(1, Math.min(10, Math.floor(duration / 2)));
      const available = exerciseChoices(
        observed,
        today,
        date,
        roadmap.stage,
        dose,
        true,
      );
      const selected = selectExercises(recoveryFocus, available.forAxis, 1);
      lesson = selected.length
        ? upgradeLesson(
            plan.input,
            date,
            week,
            selected,
            dose,
            strategy,
            recoveryFocus,
          )
        : null;
    }
    if (!lesson)
      return hold(date + " 缺少在预算内可安排的练习，请先核对场地与恢复情况。");
    if (multi && strategy !== "deload" && ids.length === 1)
      proposal.reasons.push(date + " 只有一项符合现场条件的动作，当天保留单项练习。");
    proposal.days.push(lesson);
  }
  if (preservedDates.length)
    proposal.reasons.push(
      "保留 " + preservedDates.join("、") + " 的原有安排。",
    );
  if (!proposal.days.length)
    return hold(
      "下周可练的日期均未开放或已有安排需要保留。请核对可练星期和日历。",
    );
  const first = proposal.days[0];
  const actual = first.blocks?.[0].exerciseId ?? first.items[0].exerciseId;
  proposal.focusSummary =
    strategy === "deload"
      ? "下周每堂只练一项，按轻量时长留出恢复余地。"
      : "下周第一堂从" +
        activities[actual].name +
        "开始，" +
        (lowCoverage
          ? "按记录较少的维度和可用器材安排。"
          : "逐次记录实际完成量。");
  proposal.canApply = true;
  return proposal;
}
