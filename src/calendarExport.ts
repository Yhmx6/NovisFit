import {
  followingDay,
  hasSessionActivity,
  type CoachState,
  type Session,
} from "./coach.ts";
import { plannedDayFor } from "./planning.ts";
export interface CalendarItem {
  key: string;
  date: string;
  minutes: number;
  title: string;
}
export function scheduleItems(
  state: CoachState,
  today: string,
): CalendarItem[] {
  const plan = state.plan;
  if (!plan || plan.mode !== "training") return [];
  const dates = new Set([
    ...plan.days.map((d) => d.date),
    ...(plan.pendingSlots ?? []).map((p) => p.date),
    ...state.changes.flatMap((c) =>
      c.planId === plan.id && c.toDay ? [c.toDay] : [],
    ),
  ]);
  const result: CalendarItem[] = [];
  for (const date of [...dates].sort()) {
    if (
      date < today ||
      state.sessions.some(
        (s) => s.day === date && s.planId === plan.id && s.status !== "active",
      )
    )
      continue;
    if (
      state.changes.some(
        (c) =>
          c.planId === plan.id &&
          c.day === date &&
          (c.skip || c.reason === "pain" || c.reason === "illness"),
      )
    )
      continue;
    const lesson = plannedDayFor(state, date);
    const pending = plan.pendingSlots?.find((p) => p.date === date);
    if (lesson || pending)
      result.push({
        key: plan.id + "-" + (lesson?.originalDate ?? date),
        date,
        minutes: lesson?.budgetMinutes ?? plan.minutes,
        title: lesson ? "NovisFit · 训练安排" : "NovisFit · 到馆核对器材",
      });
  }
  return result;
}
export function recoveryItem(s: Session): CalendarItem | null {
  if (s.status === "active" || s.recovery || !hasSessionActivity(s))
    return null;
  return {
    key: "followup-" + s.id,
    date: followingDay(s.endedDay ?? s.day),
    minutes: 5,
    title: "NovisFit · 训练后回访",
  };
}
function fold(line: string) {
  const encoder = new TextEncoder();
  let result = "",
    octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > 75) {
      result += "\r\n ";
      octets = 1;
    }
    result += char;
    octets += size;
  }
  return result;
}
export async function calendarText(
  items: CalendarItem[],
  clock: string,
  now = new Date(),
) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock))
    throw new Error("请设置有效的提醒时间。");
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NovisFit//Training Calendar//ZH",
    "CALSCALE:GREGORIAN",
  ];
  for (const i of items) {
    const uid = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(i.key),
    );
    const key = Array.from(new Uint8Array(uid))
      .slice(0, 16)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    lines.push(
      "BEGIN:VEVENT",
      // 保持已导入事件的 UID 稳定，确保改期后日历能匹配原事件。
      "UID:" + key + "@firstset.local",
      "DTSTAMP:" + stamp,
      "DTSTART:" +
        i.date.replaceAll("-", "") +
        "T" +
        clock.replace(":", "") +
        "00",
      "DURATION:PT" + Math.max(1, Math.round(i.minutes)) + "M",
      "SUMMARY:" + i.title,
      "CLASS:PRIVATE",
      "DESCRIPTION:打开 NovisFit 查看本机安排。",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:PT0M",
      "DESCRIPTION:" + i.title,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR", "");
  return lines.map(fold).join("\r\n");
}
