import type { CoachState, Session } from "./coach.ts";
import { nextDay } from "./common.ts";
import type { ActivityId } from "./knowledge.ts";
import { postureCuesFor } from "./intakePreferences.ts";
import { assessProfile, type AssessmentItem } from "./profileAssessment.ts";

const axisLabels = {
  push: "上肢推",
  pull: "上肢拉",
  lower: "下肢",
  core: "核心与稳定",
  cardio: "有氧耐力",
} as const;
type Axis = keyof typeof axisLabels;
// 靠墙俯卧撑的动作卡明确要求身体保持一线，可同时记录推与稳定练习。
const exerciseAxes: Record<ActivityId, readonly Axis[]> = {
  "chest-press": ["push"],
  "pec-fly": ["push"],
  "wall-pushup": ["push", "core"],
  "seated-row": ["pull"],
  "lat-pulldown": ["pull"],
  "dumbbell-curl": ["pull"],
  "leg-press": ["lower"],
  "leg-extension": ["lower"],
  "chair-rise": ["lower"],
  walk: ["cardio"],
  "treadmill-walk": ["cardio"],
  "recumbent-bike": ["cardio"],
};

export function capabilityEvidence(sessions: readonly Session[], day: string) {
  const start = nextDay(day, -27);
  const priorStart = nextDay(start, -28);
  const recordedDays = new Set<string>();
  const buckets = (Object.keys(axisLabels) as Axis[]).map((id) => ({
    id,
    label: axisLabels[id],
    days: new Set<string>(),
    priorDays: new Set<string>(),
    latest: "",
    work: 0,
    trial: 0,
    warmup: 0,
    minutes: 0,
  }));
  const byAxis = new Map(buckets.map((axis) => [axis.id, axis]));
  function add(
    axis: Axis,
    date: string,
    kind: "work" | "trial" | "warmup" | "minutes",
    amount: number,
  ) {
    const bucket = byAxis.get(axis)!;
    if (date > bucket.latest) bucket.latest = date;
    if (date >= start) {
      recordedDays.add(date);
      bucket.days.add(date);
      bucket[kind] += amount;
    } else if (date >= priorStart) {
      bucket.priorDays.add(date);
    }
  }
  for (const session of sessions) {
    if (session.day > day) continue;
    if (session.walkWarmupMinutes && session.walkWarmupMinutes > 0)
      add("cardio", session.day, "minutes", session.walkWarmupMinutes);
    for (const row of session.sets) {
      const exercise = (row.station ?? session.station)?.exerciseId;
      if (!exercise || !Object.hasOwn(exerciseAxes, exercise)) continue;
      for (const axis of exerciseAxes[exercise as ActivityId]) {
        if (axis === "cardio") {
          if (row.minutes && row.minutes > 0)
            add(axis, session.day, "minutes", row.minutes);
        } else if (row.reps > 0) {
          add(axis, session.day, row.phase, 1);
        }
      }
    }
  }
  const axes = buckets.map(({ days, priorDays, minutes, ...axis }) => ({
    ...axis,
    days: days.size,
    priorDays: priorDays.size,
    minutes: Number(minutes.toFixed(1)),
  }));
  return {
    axes,
    recordedDays: recordedDays.size,
    gaps: recordedDays.size
      ? axes.filter((axis) => !axis.days).map((axis) => axis.id)
      : [],
  };
}

export function profileDimensions(state: CoachState, day: string) {
  const assessment = assessProfile(state, day);
  const items = new Map(
    assessment.sections.flatMap((section) =>
      section.items.map((item) => [item.id, item] as const),
    ),
  );
  const select = (keys: string[]): AssessmentItem[] =>
    keys.map((key) => items.get(key)!);
  const input = state.plan?.input ?? state.onboarding ?? state.profile;
  return {
    context: assessment.context,
    body: select([
      "heightCm",
      "weightKg",
      "bmi",
      "bodyFatPct",
      "bodyStatus",
      "postureConcerns",
      "health",
      "limitations",
    ]),
    rhythm: select(["schedule", "preferenceMix", "sleepHours", "sleepQuality"]),
    cues: postureCuesFor(input?.postureConcerns),
    capability: capabilityEvidence(state.sessions, day),
  };
}
