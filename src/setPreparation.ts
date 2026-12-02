import type { CoachCommand, Session } from "./coach.ts";
import { activeSessionBlock, currentStationSets, plannedNextStep } from "./sessionRules.ts";
import { proposeSetTuning } from "./setTuning.ts";

/** 设备、课程和目标都从本课重算。事件只记录针对哪一组做了什么选择。 */
export function nextSetGuidance(session: Session) {
  if (
    session.executionVersion !== 3 ||
    session.status !== "active" ||
    session.stoppedFor ||
    !session.station
  )
    return null;
  const last = currentStationSets(session).at(-1);
  if (!last || session.blockEntrySetId === last.id) return null;
  const next = plannedNextStep(session, true);
  if (next.phase !== "work" || !next.targetReps) return null;
  const restSeconds =
    activeSessionBlock(session)?.restSeconds ??
    session.plannedDay?.items.find((item) => item.kind === last.phase)
      ?.restSeconds ?? 0;
  const allowIncrease =
    session.mode === "normal" &&
    !session.returnedAfterHealthCheck &&
    session.plannedDay?.courseType !== "familiarity";
  const proposal = proposeSetTuning(
    last,
    session.station,
    next.targetReps,
    restSeconds,
    allowIncrease,
  );
  return proposal ? { last, next, restSeconds, proposal } : null;
}

export function prepareNextSet(
  session: Session,
  command: Extract<CoachCommand, { type: "prepareNextSet" }>,
  at: string,
): NonNullable<Session["nextSetPreparation"]> {
  if (session.revision !== command.expectedRevision)
    throw new Error("本课已在其他页面更新，请核对最新一组。");
  const guidance = nextSetGuidance(session);
  if (!guidance || command.setId !== guidance.last.id)
    throw new Error("这组已经结束或器材已更换，请核对最新一组。");
  const previous = session.nextSetPreparation;
  const prepared =
    previous?.setId === command.setId
      ? { ...previous }
      : { setId: command.setId };

  const extend = (seconds: number) => {
    const deadline =
      prepared.restUntil ??
      Date.parse(guidance.last.at) + guidance.restSeconds * 1000;
    prepared.restUntil = Math.max(deadline, Date.parse(at)) + seconds * 1000;
    delete prepared.skipped;
  };
  switch (command.choice) {
    case "accept":
    case "keep":
      if (prepared.decision === command.choice) return prepared;
      if (prepared.decision) throw new Error("这组的微调选择已保存。");
      prepared.decision = command.choice;
      if (command.choice === "accept" && guidance.proposal.extraRestSeconds)
        extend(guidance.proposal.extraRestSeconds);
      break;
    case "extend":
      extend(30);
      break;
    case "ready":
      prepared.skipped = true;
      break;
    default:
      throw new Error("请选择有效的组间操作。");
  }
  return prepared;
}
