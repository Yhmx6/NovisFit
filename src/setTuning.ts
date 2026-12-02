import type { Feel, SetInput, Station } from "./coach.ts";

export type SetStability = "steady" | "shaky" | "unsure";
type TuningSet = Pick<
  SetInput,
  "phase" | "load" | "reps" | "pain" | "loadUnknown"
> & {
  feel: Feel | "right";
  stability?: SetStability;
};
type TuningStation = Pick<Station, "kind" | "unit" | "direction" | "increment">;

export interface SetTuningProposal {
  action:
    | "keep"
    | "add-reps"
    | "add-load"
    | "reduce-load"
    | "extend-rest"
    | "check-form";
  headline: string;
  reason: string;
  suggestedLoad?: number;
  suggestedReps?: number;
  extraRestSeconds?: number;
}

const phaseNames = { trial: "试做", warmup: "热身", work: "正式组" };
const feelNames = {
  easy: "轻松",
  right: "合适",
  steady: "合适",
  hard: "太难",
  unstable: "不稳定",
  unsure: "说不准",
};

function adjacentLoad(
  load: number | undefined,
  station: TuningStation,
  change: 1 | -1,
) {
  const step = station.increment;
  if (
    load === undefined ||
    station.direction !== "resistance" ||
    step === undefined ||
    !Number.isFinite(step) ||
    step < 0.01 ||
    step > 1000
  )
    return undefined;
  // 保留现场十进制刻度，避免 0.1 + 0.2 产生多余的小数尾数。
  const value = Number((load + change * step).toPrecision(15));
  return value >= 0.01 && value <= 10000 ? value : undefined;
}

/** 只对当前力量动作的下一组给建议；下一组能否进行由 getNextStep 裁决。 */
export function proposeSetTuning(
  set: TuningSet,
  station: TuningStation,
  targetReps: readonly [number, number] | null,
  defaultRestSeconds: number,
  allowIncrease = true,
): SetTuningProposal | null {
  if (
    set.pain !== "none" ||
    station.kind === "cardio" ||
    !targetReps ||
    !Number.isInteger(set.reps) ||
    set.reps < 1 ||
    set.reps > 1000
  )
    return null;
  const [min, max] = targetReps;
  if (
    !Number.isInteger(min) ||
    !Number.isInteger(max) ||
    min < 1 ||
    max < min ||
    max > 1000
  )
    return null;

  const weighted =
    (station.kind === "machine" || station.kind === "freeweight") &&
    station.unit !== "none";
  const load =
    weighted &&
    !set.loadUnknown &&
    set.load !== null &&
    Number.isFinite(set.load) &&
    set.load >= 0.01 &&
    set.load <= 10000
      ? set.load
      : undefined;
  const unit = station.unit === "level" ? "档" : station.unit;
  const loadText = load === undefined ? "" : `、${load} ${unit}`;
  const fact = `刚才的${phaseNames[set.phase]}记了 ${set.reps} 次${loadText}，你选了「${feelNames[set.feel]}」。`;
  if (set.stability === "shaky" || set.feel === "unstable") {
    return {
      action: "check-form",
      headline: "先稳住动作",
      reason: fact + "你记下了动作不稳，先重看动作要点，必要时调轻。",
    };
  }
  if (set.feel === "hard") {
    const lighter = adjacentLoad(load, station, -1);
    if (lighter !== undefined)
      return {
        action: "reduce-load",
        headline: "可以减轻一个已核对的档位",
        reason: fact + `按这台器材的档差，下调一档是 ${lighter} ${unit}。`,
        suggestedLoad: lighter,
      };
    const rest =
      Number.isFinite(defaultRestSeconds) && defaultRestSeconds > 0
        ? `原定休息 ${defaultRestSeconds} 秒，可以再多休 30 秒。`
        : "可以再多休 30 秒。";
    return {
      action: "extend-rest",
      headline: "先多休息 30 秒",
      reason: fact + rest,
      extraRestSeconds: 30,
    };
  }

  const keep: SetTuningProposal = {
    action: "keep",
    headline: "下组沿用可控设置",
    reason: fact,
    ...(load !== undefined ? { suggestedLoad: load } : {}),
    ...(set.reps >= min ? { suggestedReps: Math.min(set.reps, max) } : {}),
  };
  if (set.phase !== "work") {
    keep.headline =
      set.phase === "trial" ? "正式组先沿用试做设置" : "先沿用热身时的设置";
    return keep;
  }
  if (!allowIncrease) {
    keep.reason += "这堂课按原定的可控范围练习。";
    return keep;
  }
  if (set.feel !== "easy" || set.stability !== "steady") return keep;

  const heavier = adjacentLoad(load, station, 1);
  if (set.reps >= min && heavier !== undefined)
    return {
      action: "add-load",
      headline: "下组可尝试加一档",
      reason:
        fact + `动作很稳，已核对的相邻档差是 ${station.increment} ${unit}。`,
      suggestedLoad: heavier,
      suggestedReps: min,
    };
  const nextReps = Math.max(min, set.reps + 1);
  if (nextReps <= max && nextReps <= set.reps + 2)
    return {
      action: "add-reps",
      headline: `下组可试 ${nextReps} 次`,
      reason:
        fact + `动作很稳，可以在 ${min}–${max} 次的目标范围内小幅增加次数。`,
      ...(load !== undefined ? { suggestedLoad: load } : {}),
      suggestedReps: nextReps,
    };
  return keep;
}
