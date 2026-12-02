import { hasSessionActivity, type CoachState, type Session } from "./coach.ts";
import type { GoalFocus } from "./planning.ts";

export function sessionFacts(session: Session) {
  let walk = 0, treadmill = 0, cycling = 0;
  for (const row of session.sets) {
    const id = (row.station ?? session.station)?.exerciseId;
    const minutes = row.minutes ?? 0;
    if (id === "walk") walk += minutes;
    if (id === "treadmill-walk") treadmill += minutes;
    if (id === "recumbent-bike") cycling += minutes;
  }
  const timedMinutes = walk + treadmill + cycling;
  const warmupMinutes = session.walkWarmupMinutes ?? 0;
  const work = session.sets.filter(
    (set) => set.phase === "work" && set.reps > 0,
  );
  const trial = session.sets.filter(
    (set) => set.phase === "trial" && set.reps > 0,
  );
  const cardioTarget = session.blocks && session.blocks.length >= 2
    ? session.blocks.reduce((sum, block) => sum + (block.kind === "cardio" ? block.minutes ?? 0 : 0), 0)
    : session.plannedDay?.items
      .filter((item) => item.kind === "walk" || item.kind === "cardio")
      .reduce((sum, item) => sum + item.minutes, 0) ?? 0;
  return {
    ground: warmupMinutes + walk,
    treadmill,
    cycling,
    timedMinutes,
    warmupMinutes,
    cardioTarget,
    work,
    trial,
    active: hasSessionActivity(session),
  };
}

export function practiceResult(session: Session) {
  const facts = sessionFacts(session);
  if (session.stoppedFor)
    return "已及时停止，已做的部分保存在下方。下次安排会参考恢复反馈。";
  if (!facts.active) return "这次没有记下实际练习。";
  if (session.activityOnly)
    return "你确认练过。这段经历计入到馆天数，未记全的重量和次数不参与进阶。";
  if (session.blocks && session.blocks.length >= 2) {
    const completed = session.blocks.filter((block) => session.blockStatuses?.[block.id] === "completed").length;
    const details = [facts.work.length && facts.work.length + " 组正式力量练习", facts.trial.length && facts.trial.length + " 组试做", facts.timedMinutes && facts.timedMinutes + " 分钟有氧"].filter(Boolean);
    return "完成 " + completed + " / " + session.blocks.length + " 项计划动作。" + (details.length ? "本课记录了 " + details.join("、") + "。" : "");
  }
  if (facts.work.length) {
    const target = session.workGoal;
    return (
      "已记录 " +
      facts.work.length +
      " 组正式练习" +
      (target && facts.work.length >= target
        ? "，达到了本堂的正式组数目标。"
        : "。") +
      "下次可结合相同动作的次数、体感与恢复比较。"
    );
  }
  if (facts.timedMinutes && facts.cardioTarget)
    return (
      "主练" +
      (facts.cycling ? "骑行" : "步行") +
      "完成 " +
      facts.timedMinutes +
      " 分钟，本课安排 " +
      facts.cardioTarget +
      " 分钟。"
    );
  if (facts.warmupMinutes && !facts.timedMinutes && !facts.trial.length) {
    const target = session.plannedDay?.items.find(
      (i) => i.kind === "warmup",
    )?.minutes;
    return (
      "实际轻松走了 " +
      facts.warmupMinutes +
      " 分钟。" +
      (target && facts.warmupMinutes >= target
        ? "已达到这次步行目标。"
        : "热身按实际时长保留。")
    );
  }
  if (facts.trial.length)
    return "你完成了试做，并记录了身体感受，已经迈出了熟悉这个动作的一步。";
  return "已记录实际活动。是否更接近长期目标，在连续几周的记录中回看。";
}

export const paceOptions = {
  ground: [
    { label: "3.2–3.9 km/h", met: 2.8 },
    { label: "约 4.0 km/h", met: 3 },
    { label: "4.5–5.5 km/h", met: 3.8 },
  ],
  treadmill: [
    { label: "3.2–3.9 km/h", met: 3.0 },
    { label: "4.0–4.7 km/h", met: 3.5 },
    { label: "4.8–5.5 km/h", met: 3.8 },
  ],
};
// 2024 成人活动代谢当量条目。标准 MET 转化时去除同时间静息的 1 MET。
export function walkingEnergy(
  met: number,
  kg: number,
  minutes: number,
  age: number | null | undefined,
) {
  if (
    !age ||
    age < 19 ||
    age > 59 ||
    !Number.isFinite(kg) ||
    kg <= 0 ||
    kg > 500 ||
    !Number.isFinite(minutes) ||
    minutes <= 0 ||
    !Number.isFinite(met) ||
    met <= 1
  )
    return null;
  return Math.round((((met - 1) * 3.5 * kg) / 200) * minutes);
}

export function weeklyFacts(state: CoachState, day: string) {
  const through = new Date(day + "T12:00:00Z");
  through.setUTCDate(through.getUTCDate() - ((through.getUTCDay() + 6) % 7));
  const first = through.toISOString().slice(0, 10);
  const visits = state.sessions.filter(
    (s) => s.day >= first && s.day <= day && hasSessionActivity(s),
  );
  const dates = new Set(visits.map((s) => s.day));
  const summary = visits.map(sessionFacts);
  return {
    first,
    days: dates.size,
    walk: summary.reduce((n, f) => n + f.ground + f.treadmill, 0),
    cycling: summary.reduce((n, f) => n + f.cycling, 0),
    work: summary.reduce((n, f) => n + f.work.length, 0),
    trial: summary.reduce((n, f) => n + f.trial.length, 0),
    recovered: visits.filter((s) => s.recovery && s.recovery.day <= day).length,
  };
}

export function goalEvidence(goal: GoalFocus | undefined) {
  switch (goal as string | undefined) {
    case "fat-loss":
      return "本周看实际活动天数和有氧分钟；跨周可用相同条件的体重、腰围观察趋势。一次训练无法确认脂肪变化。";
    case "muscle":
      return "本周看各动作的正式组和恢复；跨周比较同一动作、设置和负荷下的次数。一次练完无法测出肌肉增长。";
    case "strength":
      return "比较相同器械、设置和单位下的正式组。试做、换机、使用不同单位的记录分别保留。";
    case "endurance":
      return "记录实际步行或骑行分钟，比较相同运动、相同条件下能否更从容地完成同样时长。";
    case "familiarize":
      return "第一次可以只认识一个训练位置并试做。下一次看看自己能否独立找到它、调好它。";
    default:
      return "按本人设定的目标回看实际到馆天数和练习记录，周期结束时写下最有帮助的变化。";
  }
}
