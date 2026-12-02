import type { CoachState } from "./coach.ts";
import type { TrainingPlan } from "./planning.ts";

export const goalProgress = {
  closer: "更接近了",
  same: "差不多",
  further: "离目标更远了",
  unsure: "还说不准",
};
export const frequencyFit = {
  right: "刚好合适",
  "too-often": "安排太频繁",
  "too-rare": "想多安排一些",
  unsure: "还说不准",
};
export interface CycleReviewInput {
  progress: keyof typeof goalProgress | null;
  frequency: keyof typeof frequencyFit | null;
  adjustment: string;
}
export interface CycleReview extends CycleReviewInput {
  planId: string;
  day: string;
  revision: string;
}
export interface CycleReviewCommand {
  type: "saveCycleReview";
  planId: string;
  review: CycleReviewInput;
  expectedRevision: string | null;
}

export function reviewPlans(state: CoachState): TrainingPlan[] {
  const plans = [
    ...(state.planHistory ?? []),
    ...(state.plan ? [state.plan] : []),
  ].reverse();
  const periods = new Set<string>();
  const planIds = new Set<string>();
  return plans.filter((plan) => {
    if (plan.mode !== "training" || planIds.has(plan.id)) return false;
    planIds.add(plan.id);
    const period = plan.startDate + "/" + plan.endDate;
    const latest = !periods.has(period);
    periods.add(period);
    return (
      latest ||
      Boolean(state.cycleReviews?.[plan.id]) ||
      state.sessions.some(
        (s) =>
          s.planId === plan.id &&
          (s.sets.length > 0 ||
            (s.walkWarmupMinutes ?? 0) > 0 ||
            s.activityOnly),
      )
    );
  });
}

export function saveCycleReview(
  state: CoachState,
  command: CycleReviewCommand,
  day: string,
  revision: string,
): Record<string, CycleReview> {
  const plan = reviewPlans(state).find((p) => p.id === command.planId);
  if (!plan) throw new Error("找不到可回顾的已确认训练周期。");
  if (day < plan.endDate) throw new Error("到周期最后一天才可以填写回顾。");
  const reviews = state.cycleReviews ?? {};
  const existing = reviews[plan.id];
  if ((existing?.revision ?? null) !== command.expectedRevision) {
    throw new Error("这份回顾已在其他窗口更新，请重新打开后核对。");
  }
  const input = command.review;
  if (
    !input ||
    (input.progress !== null && !Object.hasOwn(goalProgress, input.progress)) ||
    (input.frequency !== null &&
      !Object.hasOwn(frequencyFit, input.frequency)) ||
    typeof input.adjustment !== "string" ||
    input.adjustment.trim().length > 240
  ) {
    throw new Error("请核对回顾选项，想调整的内容最多填写 240 字。");
  }
  const adjustment = input.adjustment.trim();
  if (!input.progress && !input.frequency && !adjustment)
    throw new Error("请至少填写一项再保存。");
  return {
    ...reviews,
    [plan.id]: {
      planId: plan.id,
      day,
      revision,
      progress: input.progress,
      frequency: input.frequency,
      adjustment,
    },
  };
}
