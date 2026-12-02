import { useId, useState } from "react";
import type { CoachState } from "./coach";
import { dayBlockPlanningContext } from "./dayBlockPlan";
import { activities, type ActivityId } from "./knowledge";
import {
  blockDose,
  blockPresets,
  buildMultiExerciseBlocks,
  totalBlockMinutes,
} from "./multiExercise";
import type { PlannedDay } from "./planning";

export type SaveDayBlocks = (
  day: string,
  ids: ActivityId[],
  expectedRevision?: string,
) => Promise<boolean>;

export function DayBlockEditor({
  state,
  lesson,
  date,
  today,
  onSave,
}: {
  state: CoachState;
  lesson: PlannedDay;
  date: string;
  today: string;
  onSave: SaveDayBlocks;
}) {
  const [draft, setDraft] = useState<{
    ids: ActivityId[];
    revision?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const editorId = useId();
  const context = dayBlockPlanningContext(state, date, today);
  if (!context.allowed) return null;
  const { budgetMinutes, allowedExerciseIds } = context;
  const existing =
    lesson.blocks && lesson.blocks.length >= 2 ? lesson.blocks : [];
  const ids = draft?.ids ?? [];
  let preview: ReturnType<typeof buildMultiExerciseBlocks> = [];
  let feedback = "请选择 2–4 个动作。";
  if (ids.length >= 2) {
    try {
      if (!ids.every((id) => allowedExerciseIds.includes(id)))
        throw new Error("场地或恢复条件已更新，请移除暂不可用的动作。");
      preview = buildMultiExerciseBlocks(ids, budgetMinutes);
      feedback =
        "预计 " + totalBlockMinutes(preview) + " 分钟（含核对、休息和换器材）";
    } catch (e) {
      feedback = e instanceof Error ? e.message : "请重新选择动作。";
    }
  }
  function change(next: ActivityId[]) {
    if (draft) setDraft({ ...draft, ids: next });
  }
  function move(index: number, offset: number) {
    const next = [...ids];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    change(next);
  }
  async function save(next: ActivityId[]) {
    if (!draft || busy) return;
    setBusy(true);
    try {
      if (await onSave(date, next, draft.revision)) setDraft(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="block-editor">
      <button
        type="button"
        className="plan-resolve"
        aria-expanded={!!draft}
        aria-controls={editorId}
        disabled={busy}
        onClick={() =>
          setDraft(
            draft
              ? null
              : {
                  ids: existing.map((b) => b.exerciseId),
                  revision: lesson.blocksRevision,
                },
          )
        }
      >
        编排多动作（2–4 项）
      </button>
      {draft && (
        <fieldset id={editorId} className="block-editor-fields" disabled={busy}>
          <legend>选择本课动作</legend>
          <div className="block-editor-presets" aria-label="预设组合">
            {Object.entries(blockPresets).map(([key, preset]) => (
              <button
                type="button"
                key={key}
                disabled={
                  !preset.exercises.every((id) =>
                    allowedExerciseIds.includes(id),
                  )
                }
                onClick={() => change([...preset.exercises])}
              >
                {preset.title}
              </button>
            ))}
          </div>
          <div className="block-editor-options">
            {allowedExerciseIds.map((id) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={ids.includes(id)}
                  disabled={!ids.includes(id) && ids.length >= 4}
                  onChange={(e) =>
                    change(
                      e.target.checked
                        ? [...ids, id]
                        : ids.filter((item) => item !== id),
                    )
                  }
                />
                {activities[id].name}
              </label>
            ))}
          </div>
          {ids.length > 0 && (
            <ol className="block-editor-order" aria-label="已选动作顺序">
              {ids.map((id, index) => (
                <li key={id}>
                  <div>
                    <strong>
                      {index + 1}. {activities[id].name}
                    </strong>
                    {preview[index] && (
                      <small>{blockDose(preview[index])}</small>
                    )}
                  </div>
                  <div className="block-editor-moves">
                    <button
                      type="button"
                      aria-label={"上移" + activities[id].name}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      上移
                    </button>
                    <button
                      type="button"
                      aria-label={"下移" + activities[id].name}
                      disabled={index === ids.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      下移
                    </button>
                    <button
                      type="button"
                      aria-label={"移除" + activities[id].name}
                      onClick={() => change(ids.filter((item) => item !== id))}
                    >
                      移除
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <p role="status" className="block-editor-budget">
            {feedback} · 本课上限 {budgetMinutes} 分钟
          </p>
          <div className="block-editor-actions">
            <button
              type="button"
              className="primary"
              disabled={!preview.length}
              onClick={() => save(ids)}
            >
              保存动作编排
            </button>
            {existing.length > 0 && (
              <button type="button" onClick={() => save([])}>
                恢复原单动作课
              </button>
            )}
            <button type="button" onClick={() => setDraft(null)}>
              取消
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
