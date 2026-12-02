import {
  dayPlan,
  needsReturnCheck,
  proposals,
  stationReadiness,
  type CoachState,
  type Session,
} from "./coach.ts";
import { scheduleItems } from "./calendarExport.ts";
import { activities, type ActivityId } from "./knowledge.ts";
import { plannedDayFor } from "./planning.ts";
import { shortDate } from "./common.ts";
import { exerciseSessions } from "./blockEvidence.ts";

type ReviewedSession = Session & { recovery: NonNullable<Session["recovery"]> };

export function recoveryImpact(state: CoachState, day: string) {
  let latest: ReviewedSession | undefined;
  for (const session of state.sessions) {
    const review = session.recovery;
    if (!review || review.day > day || session.status === "active") continue;
    if (
      !latest ||
      review.day > latest.recovery.day ||
      (review.day === latest.recovery.day &&
        (review.recordedOrder ?? 0) >= (latest.recovery.recordedOrder ?? 0))
    )
      latest = { ...session, recovery: review };
  }
  if (!latest) return null;

  const { recovery } = latest;
  const active = state.sessions.find(
    (s) => s.status === "active" && s.day <= day,
  );
  const nextDate = active ? day : scheduleItems(state, day)[0]?.date;
  const today = dayPlan(state, day);
  const targetDay = nextDate ?? day;
  const target = targetDay === day ? today : dayPlan(state, targetDay);
  const mode = active?.mode ?? target.mode;
  const minutes = active?.budgetMinutes ?? target.minutes;
  const next = active
    ? "本课"
    : nextDate
      ? shortDate(nextDate) + "的课"
      : "下一课";
  const lesson =
    active?.plannedDay ?? (nextDate && plannedDayFor(state, nextDate));
  const exercise =
    active?.station?.exerciseId ||
    (lesson &&
      (lesson.items.find((item) => item.kind !== "warmup") ?? lesson.items[0])
        ?.exerciseId);
  const blocks = active?.blocks ?? (lesson ? lesson.blocks : undefined);
  const nextExercises = blocks && blocks.length >= 2
    ? blocks.filter((block) => !active || (active.blockStatuses?.[block.id] ?? "pending") === "pending").map((block) => block.exerciseId)
    : exercise ? [exercise] : [];
  const blocked = nextExercises.map((id) => stationReadiness(state, id, targetDay)).find((result) => !result.canUse);
  const notes: string[] = [];
  let title: string;

  if (today.mode === "rest" && targetDay !== day && target.canStart)
    notes.push(today.message);
  if (!target.canStart) {
    title = nextDate && nextDate !== day ? next + "暂缓训练" : "今天暂停训练";
    notes.push(target.message);
  } else if (blocked) {
    title = next + "先核对恢复情况";
    notes.push(blocked.message);
  } else if (mode === "light" || mode === "short") {
    title = nextDate ? next + "按减量安排" : "今天按轻量安排";
    notes.push("如要练习，时间上限为 " + minutes + " 分钟，可以提前收尾。");
  } else if (!nextDate) {
    title = "暂未安排下一课";
    notes.push("安排下次练习时，再核对当日状态。");
  } else {
    title = next + "维持原安排";
    if (needsReturnCheck(state, targetDay))
      notes.push("开始前需再确认身体已恢复。");
  }
  if (nextDate && !lesson && !active && target.canStart)
    notes.push("到场后先核对这节课的器材。");

  const sourceExercises = new Set(exerciseSessions(latest).map((s) => s.evidenceBlock?.exerciseId ?? s.station?.exerciseId));
  if (latest.walkWarmupMinutes && (!latest.station || (latest.blocks?.length ?? 0) >= 2))
    sourceExercises.add("walk");
  for (const sourceExercise of sourceExercises) {
    if (!sourceExercise || recovery.feeling === "good") continue;
    const sourceReady = stationReadiness(state, sourceExercise, targetDay);
    const name =
      activities[sourceExercise as ActivityId]?.name ??
      latest.station?.label ??
      "这项动作";
    if (sourceReady.sessionId === latest.id) {
      if (recovery.feeling === "sore" && sourceReady.canUse)
        notes.push("下次练" + name + "时，从轻松试做开始。");
      if (recovery.feeling === "pain" && !sourceReady.canUse)
        notes.push(name + "已暂停，恢复后可在这次回访中更新。");
    }
  }
  if (recovery.invalidatedLoadProposal) {
    notes.push("依据这次训练的加重建议已失效。");
  } else if (
    recovery.feeling === "good" &&
    today.canStart &&
    proposals(state, day).some(
      (p) => p.status === "pending" && p.sessionIds.includes(latest.id),
    )
  ) {
    notes.push("同机实绩已满足加重条件，有一条建议等你确认。");
  }
  return { session: latest, title, notes };
}
