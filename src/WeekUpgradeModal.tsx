import { useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import type { CoachState } from "./coach";
import { dateAt, shortDate, timeSlotLabels, weekdays } from "./common";
import { activities } from "./knowledge";
import type { PlannedDay } from "./planning";
import {
  buildNextWeekUpgrade,
  type NextWeekUpgradeProposal,
} from "./weekUpgrade";
import "./week-upgrade.css";

function exerciseList(lesson: PlannedDay) {
  if (lesson.blocks && lesson.blocks.length >= 2)
    return lesson.blocks.map((block) => block.title).join(" → ");
  const mainItems = lesson.items.filter((item) => item.kind !== "warmup");
  const items = mainItems.length ? mainItems : lesson.items;
  const ids = [...new Set(items.map((item) => item.exerciseId))];
  return ids.map((id) => activities[id].name).join(" → ");
}

export function WeekUpgradeModal({
  snapshot,
  day,
  stale,
  onRefresh,
  onApply,
}: {
  snapshot: CoachState;
  day: string;
  stale: boolean;
  onRefresh: () => void;
  onApply: (
    proposal: NextWeekUpgradeProposal,
    preferDeload: boolean,
  ) => Promise<void>;
}) {
  const [preferDeload, setPreferDeload] = useState(false);
  const [saving, setSaving] = useState(false);
  const proposal = useMemo(
    () => buildNextWeekUpgrade(snapshot, day, { preferDeload }),
    [snapshot, day, preferDeload],
  );
  const slot = snapshot.plan?.input.timeSlot;
  const timeSlotLabel = slot && timeSlotLabels[slot];
  async function apply() {
    if (saving || stale || !proposal.canApply) return;
    setSaving(true);
    try {
      await onApply(proposal, preferDeload);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="week-upgrade-preview">
      <p className="upgrade-period">
        <CalendarDays size={18} aria-hidden="true" />
        {shortDate(proposal.targetWeekStart)}至
        {shortDate(proposal.targetWeekEnd)}
        {timeSlotLabel && " · " + timeSlotLabel}
      </p>
      <fieldset disabled={saving}>
        <legend>选择排课方式</legend>
        <div className="upgrade-modes">
          {[
            { value: false, label: "按推荐升级" },
            { value: true, label: "改用减载恢复周（Deload）" },
          ].map(({ value, label }) => (
            <label key={label}>
              <input
                type="radio"
                name="upgrade-mode"
                checked={preferDeload === value}
                onChange={() => setPreferDeload(value)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <section className="upgrade-basis" aria-label="排课依据">
        <h3 aria-live="polite">{proposal.strategyLabel}</h3>
        {!preferDeload &&
          proposal.canApply &&
          proposal.strategy === "deload" && (
            <p>根据近期恢复记录，系统推荐下周减载。</p>
          )}
        <p>{proposal.focusSummary}</p>
        <ul>
          {proposal.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </section>
      {proposal.days.length > 0 && (
        <ol className="upgrade-days" aria-label="下周训练日">
          {proposal.days.map((lesson) => (
            <li key={lesson.date}>
              <div>
                <time dateTime={lesson.date}>
                  {shortDate(lesson.date)} 周
                  {weekdays[dateAt(lesson.date).getDay()]}
                </time>
                <span>预计 {lesson.minutes} 分钟</span>
              </div>
              <h4>{lesson.title}</h4>
              <p>{exerciseList(lesson)}</p>
            </li>
          ))}
        </ol>
      )}
      {stale ? (
        <div className="upgrade-refresh">
          <p role="status">档案或日期有更新，请先重新核对下周安排。</p>
          <button
            className="secondary"
            type="button"
            disabled={saving}
            onClick={onRefresh}
          >
            刷新预览
          </button>
        </div>
      ) : (
        proposal.holdReason && <p role="status">{proposal.holdReason}</p>
      )}
      <button
        className="primary"
        type="button"
        disabled={saving || stale || !proposal.canApply}
        onClick={() => void apply()}
      >
        {saving ? "正在写入课表…" : "确认应用到下周课表"}
      </button>
    </div>
  );
}
