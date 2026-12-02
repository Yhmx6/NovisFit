import { activities, type ActivityId } from "./knowledge.ts";
import type {
  CoachState,
  LoggedSet,
  NextStep,
  Reason,
  Session,
  Station,
} from "./coach.ts";

export function comfortableSet(set: LoggedSet): boolean {
  return (
    set.pain === "none" &&
    (set.feel === "easy" || set.feel === "steady") &&
    (set.stability === undefined || set.stability === "steady")
  );
}

export function sameStationSetup(a: Station, b: Station): boolean {
  return (
    a.id === b.id &&
    a.exerciseId === b.exerciseId &&
    a.kind === b.kind &&
    a.unit === b.unit &&
    a.setting.trim() === b.setting.trim() &&
    a.increment === b.increment &&
    a.direction === b.direction
  );
}

export function hasMixedStationSets(session: Session): boolean {
  const current = session.station;
  return (
    !!current &&
    session.sets.some(
      (row) => row.station && !sameStationSetup(row.station, current),
    )
  );
}

export function activeSessionBlock(session: Session) {
  return session.blocks && session.blocks.length >= 2
    ? session.blocks[session.activeBlockIndex ?? 0]
    : undefined;
}

export function currentBlockSets(session: Session) {
  const block = activeSessionBlock(session);
  return block ? session.sets.filter(row => row.blockId === block.id) : session.sets;
}

/** 只看同一动作最后连续使用的设备，返回队列中的旧动作时保留其原有记录。 */
export function currentStationSets(session: Session) {
  const station = session.station;
  if (!station) return [];
  const rows = currentBlockSets(session);
  let start = rows.length;
  while (start > 0) {
    const source = rows[start - 1].station;
    if (source && !sameStationSetup(source, station)) break;
    start--;
  }
  return rows.slice(start);
}

export function mainExercise(session: Session): ActivityId | null {
  const block = activeSessionBlock(session);
  if (block) return block.exerciseId;
  const id = session.plannedDay?.items.find(
    (item) => item.kind !== "warmup",
  )?.exerciseId;
  return id && Object.hasOwn(activities, id) ? (id as ActivityId) : null;
}

export function plannedNextStep(
  session: Session,
  previewHardTuning = false,
): NextStep {
  const rows = session.plannedDay?.items ?? [];
  const block = activeSessionBlock(session);
  const timed = block
    ? (block.kind === "cardio" ? { exerciseId: block.exerciseId, minutes: block.minutes ?? null } : undefined)
    : rows.find(
    (item) => item.kind === "walk" || item.kind === "cardio",
  );
  const onlyWarmup = rows.find((item) => item.kind === "warmup");
  const trial = block
    ? (block.kind === "strength" && block.requiresTrial !== false ? { reps: [1, 5] as [number, number] } : undefined)
    : rows.find((item) => item.kind === "trial");
  const work = block
    ? (block.kind === "strength" ? { reps: block.reps ?? null } : undefined)
    : rows.find((item) => item.kind === "work");
  const result = (
    phase: NextStep["phase"],
    title: string,
    message: string,
    targetReps: [number, number] | null = null,
    targetMinutes: number | null = null,
  ): NextStep => ({ phase, title, message, targetReps, targetMinutes });
  if (block) {
    if (session.status === "stopped")
      return result("stopped", "训练已停止", "已保留完成的部分，请先休息并及时寻求协助。");
    if (session.status === "finished" || (session.blockStatuses?.[block.id] ?? "pending") !== "pending")
      return result("finish", "这节课可以收尾", "按各项实际完成的部分记录。");
  }
  if (
    !mainExercise(session) &&
    onlyWarmup &&
    session.walkWarmupMinutes === undefined
  )
    return result(
      "work",
      "轻松走 " + onlyWarmup.minutes + " 分钟热身",
      "可以提前结束，按实际完成记录。",
      null,
      onlyWarmup.minutes,
    );
  if (!mainExercise(session))
    return result("finish", "这节课可以收尾", "按实际完成的部分记录。");
  if (!session.station)
    return result(
      "station",
      "核对今天的练习条件",
      "确认眼前的场地或器械后再开始。",
    );
  if (timed) {
    const cycling = timed.exerciseId === "recumbent-bike";
    if (currentBlockSets(session).some((set) => (set.minutes ?? 0) > 0))
      return result(
        block ? "block-complete" : "finish",
        cycling ? "骑行实绩已保存" : "步行实绩已保存",
        block ? "本项的实际分钟已经记录。" : "今天可以收尾了。",
      );
    return result(
      "work",
      cycling ? "用舒服的节奏骑行" : "按舒服的速度步行",
      cycling
        ? "骑了多久就记多久，可以提前结束。"
        : "走了多久就记多久，可以提前结束。",
      null,
      timed.minutes,
    );
  }
  const current = currentStationSets(session);
  const recent = current.at(-1);
  // 控制度可选。太难的正式组在采纳减档或延时后才可继续。
  const reviewHard =
    recent?.phase === "work" &&
    recent.pain === "none" &&
    (recent.stability === undefined || recent.stability === "steady") &&
    (previewHardTuning ||
      (session.nextSetPreparation?.setId === recent.id &&
        session.nextSetPreparation.decision === "accept"));
  if ((recent?.feel === "hard" && !reviewHard) || recent?.feel === "unstable")
    return result(
      "finish",
      "这一组已经足够",
      "你刚才觉得太难或动作不稳。今天先收尾，下次从更容易控制的设置重新试做。",
    );
  if (trial && !current.some((set) => set.phase === "trial"))
    return result(
      "trial",
      "先试做一组",
      session.station.kind === "machine"
        ? "从本机能平稳控制的轻档试做。最低档也吃力就先停，按眼前机器的单位记录。"
        : session.station.kind === "freeweight"
          ? "选两手都能平稳举起并放回的一对轻哑铃，按每只的重量记录。"
          : "先用能稳住的姿势慢慢试做，做完就可以结束今天的练习。",
      trial.reps,
    );
  if (
    work &&
    currentBlockSets(session).filter((set) => set.phase === "work").length < session.workGoal
  )
    return result(
      "work",
      "下一组按感受决定",
      "可以沿用刚才可控的设置。休息够了再做，也可以现在收尾。",
      work.reps,
    );
  return result(
    block ? "block-complete" : "finish",
    "本次计划组已记录",
    block ? "本项安排的组数已完成，可以确认本项。" : "你已经完成这节课安排的练习，今天可以收尾。",
  );
}

export function matchesActivity(
  station: Station,
  activityId: ActivityId,
): boolean {
  if (station.exerciseId !== activityId) return false;
  switch (activities[activityId].loading) {
    case "time":
      return station.kind === "cardio" && station.unit === "none";
    case "bodyweight":
      return station.kind === "bodyweight" && station.unit === "none";
    case "freeweight":
      return (
        station.kind === "freeweight" &&
        (station.unit === "kg" || station.unit === "lb")
      );
    case "selectorized":
      return (
        station.kind === "machine" &&
        station.unit !== "none" &&
        !!station.setting.trim()
      );
  }
}

export function needsReturnCheck(state: CoachState, day: string): boolean {
  if (Number(state.plan?.rulesVersion) < 3 || !state.plan) return false;
  const holds = [
    ...state.changes
      .filter(
        (change) =>
          (change.rulesVersion === 3 || change.rulesVersion === 4) &&
          (change.reason === "illness" || change.reason === "pain"),
      )
      .map((change) => change.day),
    ...state.sessions
      .filter(
        (session) =>
          session.executionVersion === 3 &&
          (session.stoppedFor === "illness" ||
            session.stoppedFor === "local" ||
            session.stoppedFor === "urgent"),
      )
      .map((session) => session.endedDay ?? session.day),
  ]
    .filter((date) => date < day)
    .sort();
  const lastHold = holds.at(-1);
  return (
    !!lastHold &&
    !state.sessions.some(
      (session) =>
        session.returnedAfterHealthCheck &&
        session.day > lastHold &&
        session.day <= day,
    )
  );
}

const reasonPriority: Reason[] = [
  "illness",
  "pain",
  "fatigue",
  "sleep",
  "time",
];
export function adjustmentReasons(reason: Reason, other?: Reason[]): Reason[] {
  if (
    other !== undefined &&
    (!Array.isArray(other) ||
      other.some((value) => !reasonPriority.includes(value)))
  )
    throw new Error("请重新选择本次调整的原因。");
  return reasonPriority.filter(
    (value) => value === reason || other?.includes(value),
  );
}
