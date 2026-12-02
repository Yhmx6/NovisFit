import type { Session } from "./coach.ts";
import { feedback, phases } from "./common.ts";

export const companionStyles = {
  encouraging: "温和鼓励",
  concise: "专业简洁",
  silent: "静默专注",
} as const;
export type CompanionStyle = keyof typeof companionStyles;

const tips = [
  "放松双手和肩膀，让呼吸慢慢平稳。",
  "口渴的话，可以在休息时小口喝水。",
  "开始下一组前，再核对一下器材和站位。",
];

type CompanionSession = Pick<
  Session,
  | "status"
  | "stoppedFor"
  | "station"
  | "workGoal"
  | "sets"
  | "blocks"
  | "blockStatuses"
>;

export function restCompanion(
  style: CompanionStyle,
  session: CompanionSession,
  setId: string,
  painReported = false,
): { message: string; tip?: string } | null {
  if (
    style === "silent" ||
    painReported ||
    session.status === "stopped" ||
    session.stoppedFor ||
    session.sets.some((set) => set.pain !== "none")
  )
    return null;
  const index = session.sets.findIndex((set) => set.id === setId);
  if (index < 0) return null;
  const set = session.sets[index];
  const station = set.station ?? session.station;
  const amounts = [];
  if (set.minutes != null) amounts.push(set.minutes + " 分钟");
  else amounts.push(set.reps + " 次");
  if (set.load != null && station && station.unit !== "none") {
    const unit = station.unit === "level" ? "档" : station.unit;
    amounts.push(set.load + " " + unit);
  }
  const control = {
    steady: "动作很稳",
    shaky: "动作有点晃",
    unsure: "控制度说不准",
  };
  const facts =
    [
      "本课第 " + (index + 1) + " 组（" + phases[set.phase] + "）",
      amounts.join(" · "),
      "体感" + feedback[set.feel],
      ...(set.stability ? [control[set.stability]] : []),
    ].join("，") + "。";
  if (session.status === "finished") {
    const early =
      session.blocks && session.blocks.length >= 2
        ? session.blocks.some(
            (block) => session.blockStatuses?.[block.id] !== "completed",
          )
        : session.sets.filter((row) => row.phase === "work").length <
          session.workGoal;
    const end = early ? "已提前收尾。" : "本课已收尾。";
    if (style === "encouraging")
      return { message: facts + end + "你完成的练习都已记下，好好休息。" };
    return { message: facts + end };
  }
  const unsteady = set.stability === "shaky" || set.feel === "unstable";
  const response =
    unsteady || set.feel === "hard"
      ? "谢谢你记下真实感受，可以多休息一会儿。"
      : set.phase === "trial"
        ? "这次试做帮你记下了起点，按自己的节奏休息。"
        : "这一组已经记下，慢慢来。";
  return {
    message: style === "concise" ? facts : facts + response,
    tip: unsteady
      ? "等呼吸平稳，重新看一眼这项练习的动作要点。"
      : tips[index % tips.length],
  };
}
