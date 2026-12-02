import { useState, type ChangeEvent } from "react";
import { Download, FolderOpen } from "lucide-react";
import {
  archiveLimit,
  compareArchive,
  readArchive,
  type TrainingArchive,
} from "./backup";
import { coachGeneration, exportArchive, restoreArchive } from "./storage";
import { type CoachState, replay } from "./coach";
import { activities, type ActivityId } from "./knowledge";
import { feedback, phases } from "./common";

function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function trainingJournal(state: CoachState) {
  const lines = [
    "NovisFit · 我的训练手册",
    "",
    "训练目标",
    state.plan?.goal ?? state.onboarding?.goal ?? "尚未填写",
    "",
  ];
  for (const plan of [
    ...state.planHistory,
    ...(state.plan ? [state.plan] : []),
  ]) {
    lines.push(
      plan.startDate + " 至 " + plan.endDate + " · " + plan.goal,
      plan.summary,
    );
    for (const lesson of plan.days)
      lines.push(
        lesson.date +
          " " +
          lesson.title +
          " · " +
          (lesson.blocks && lesson.blocks.length >= 2
            ? lesson.blocks.map((block) => block.title).join(" → ")
            : lesson.items.map((i) => i.title).join("、")),
      );
    lines.push("");
  }
  lines.push("实际训练");
  for (const s of state.sessions) {
    lines.push(
      s.day +
        " · " +
        ((s.blocks?.length ?? 0) >= 2 ? "多动作串行课" : s.station?.label ?? "到馆记录") +
        " · " +
        { active: "进行中", finished: "已结束", stopped: "已停止" }[s.status],
    );
    if (s.walkWarmupMinutes)
      lines.push("步行热身 " + s.walkWarmupMinutes + " 分钟");
    for (const set of s.sets) {
      const st = set.station ?? s.station;
      lines.push(
        (set.blockId && st ? (activities[st.exerciseId as ActivityId]?.name ?? st.exerciseId) + " · " : "") +
          (st?.label ?? "") +
          " " +
          (st?.setting ?? "") +
          " · " +
          phases[set.phase] +
          " · " +
          (set.minutes != null ? set.minutes + " 分钟" : set.reps + " 次") +
          (set.load != null
            ? " · " + set.load + " " + (st?.unit === "level" ? "档" : st?.unit)
            : "") +
          " · " +
          feedback[set.feel],
      );
    }
    if (s.recovery)
      lines.push(
        s.recovery.day +
          " 恢复：" +
          { good: "状态良好", sore: "酸胀", pain: "疼痛", unwell: "身体不适" }[
            s.recovery.feeling
          ],
      );
    if (s.activityOnly) lines.push("部分实绩未记全");
    lines.push("");
  }
  for (const p of state.preferences)
    lines.push(
      p.day +
        " · " +
        (activities[p.exerciseId as ActivityId]?.name ?? p.exerciseId) +
        " · " +
        { today: "只换今天", less: "少推荐", learn: "以后想学" }[p.choice],
    );
  return lines.join("\n");
}
export function ArchivePanel({
  state,
  day,
  restored,
}: {
  state: CoachState;
  day: string;
  restored: (state: CoachState) => void;
}) {
  const [incoming, setIncoming] = useState<{
    archive: TrainingArchive;
    comparison: ReturnType<typeof compareArchive>;
    sessions: number;
    generation: number;
  } | null>(null);
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function readFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIncoming(null);
    setMessage("");
    setBusy(true);
    try {
      if (file.size > archiveLimit)
        throw new Error("请选择 8 MB 以内的 NovisFit 备份。");
      const archive = readArchive(await file.text()),
        local = await exportArchive();
      setIncoming({
        archive,
        comparison: compareArchive(local.events, archive.events),
        sessions: replay(archive.events).sessions.length,
        generation: coachGeneration(state),
      });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "读取文件失败。");
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    if (!incoming || busy) return;
    setBusy(true);
    try {
      restored(await restoreArchive(incoming.archive, incoming.generation));
      setIncoming(null);
      setMessage("训练档案已恢复。");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "恢复失败。");
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setMessage("");
    try {
      download(
        new Blob([JSON.stringify(await exportArchive())], {
          type: "application/json",
        }),
        "NovisFit-训练备份-" + day + ".json",
      );
    } catch {
      setMessage("导出失败，请重新打开设置再试。");
    }
  }
  return (
    <section className="paper archive-panel">
      <h2>带走我的记录</h2>
      <p>
        JSON 备份包含个人资料、计划和训练事件。请妥善保管，加密照片单独管理。
      </p>
      <div className="buttonrow">
        <button className="secondary" onClick={() => void save()}>
          <Download size={16} /> 导出备份
        </button>
        <label className="secondary file-action">
          <FolderOpen size={16} /> 读取备份
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={readFile}
          />
        </label>
        <button
          className="linkbtn"
          onClick={() =>
            download(
              new Blob(["\uFEFF", trainingJournal(state)], {
                type: "text/plain;charset=utf-8",
              }),
              "NovisFit-训练手册-" + day + ".txt",
            )
          }
        >
          下载可读手册
        </button>
      </div>
      {incoming && (
        <div className="archive-diff">
          <strong>恢复前核对</strong>
          <p>
            本机 {incoming.comparison.local} 条事件，备份{" "}
            {incoming.comparison.incoming} 条，包含 {incoming.sessions}{" "}
            次到馆记录。两边前 {incoming.comparison.shared} 条一致。
          </p>
          {incoming.comparison.status === "append" ? (
            <button
              className="primary"
              disabled={busy}
              onClick={() => void restore()}
            >
              确认导入新增的{" "}
              {incoming.comparison.incoming - incoming.comparison.shared} 条记录
            </button>
          ) : (
            <p>
              {incoming.comparison.status === "diverged"
                ? "两份档案有不同记录。可在另一个空白浏览器档案恢复这份备份，保留两边记录。"
                : incoming.comparison.status === "same"
                  ? "两份记录完全一致。"
                  : "本机已经包含这份备份的所有记录。"}
            </p>
          )}
          <button className="textbtn" onClick={() => setIncoming(null)}>
            关闭核对
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
