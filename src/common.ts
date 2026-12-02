import type { CoachCommand, CoachState, Session } from "./coach";

export type Run = (
  command: CoachCommand,
  id?: string,
) => Promise<CoachState | null>;
export const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
export const timeSlotLabels = {
  morning: "上午",
  afternoon: "下午",
  evening: "晚上",
  flexible: "时段灵活",
};
export function dateAt(day: string) {
  return new Date(day + "T12:00:00");
}
export function shortDate(day: string) {
  const d = dateAt(day);
  return d.getMonth() + 1 + "月" + d.getDate() + "日";
}
export function nextDay(day: string, steps = 1) {
  const d = dateAt(day);
  d.setDate(d.getDate() + steps);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export const statusNames: Record<Session["status"], string> = {
  active: "进行中",
  finished: "已收尾",
  stopped: "安全停止",
};
export const phases = { trial: "教学试做", warmup: "热身组", work: "正式组" };
export const feedback = {
  easy: "轻松",
  steady: "合适",
  hard: "太难",
  unstable: "不稳定",
  unsure: "说不准",
};
export const feelings = {
  good: "和平时差不多",
  sore: "有些酸，活动正常",
  pain: "新发刺痛或影响活动",
  unwell: "身体不舒服",
};
export function uniqueId() {
  return crypto.randomUUID();
}
