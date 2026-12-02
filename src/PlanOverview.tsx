import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dayPlan, effectivePlannedDay, type CoachState } from "./coach";
import { activities, equipmentCatalog, timedActivityLabel } from "./knowledge";
import { DayBlockEditor, type SaveDayBlocks } from "./DayBlockEditor";
import { blockDose, totalBlockMinutes } from "./multiExercise";
import { summarize } from "./trainingScheme";
import {
  dateAt,
  feelings,
  nextDay,
  phases,
  shortDate,
  statusNames,
  timeSlotLabels,
  weekdays,
} from "./common";
import {
  plannedDayFor,
  plannedCourseMix,
  courseMixText,
  resolveSchemeEquipment,
  type PlanItem,
  type PlannedDay,
  type TrainingPlan,
} from "./planning";
import "./PlanOverview.css";

export interface PlanOverviewProps {
  plan: TrainingPlan;
  today?: string;
  state?: CoachState;
  onConfirmEquipment?: (date: string) => void;
  onSaveBlocks?: SaveDayBlocks;
  showUpgrade?: boolean;
  onReturnToCycle?: () => void;
}

function dateLabel(date: string) {
  return shortDate(date) + " 周" + weekdays[dateAt(date).getDay()];
}

function itemDose(item: PlanItem) {
  if (!item.reps) return item.minutes + " 分钟";
  return item.sets + " 组 × " + item.reps.join("–") + " 次";
}

function PlanDate({
  date,
  day,
  state,
  planId,
  today,
  onSaveBlocks,
}: {
  date: string;
  day?: PlannedDay;
  state?: CoachState;
  planId: string;
  today?: string;
  onSaveBlocks?: SaveDayBlocks;
}) {
  const adjustment = state && dayPlan(state, date);
  const session = state?.sessions.find(
    (s) => s.day === date && s.planId === planId,
  );
  const paused = adjustment?.mode === "rest" || adjustment?.mode === "moved";
  // 已开课的记录沿用当堂快照，后来调整的预算只影响未来课程。
  const lesson = session?.plannedDay ?? day;
  const blockList = session?.blocks ?? lesson?.blocks;
  const blocks = blockList && blockList.length >= 2 ? blockList : undefined;
  const visibleItems = lesson && (!paused || !!session);
  const upgraded = lesson?.upgradeStrategy;
  const minutes = Math.min(
    blocks ? totalBlockMinutes(blocks) : (lesson?.minutes ?? 0),
    session?.budgetMinutes ?? adjustment?.minutes ?? Infinity,
  );
  const recorded =
    session &&
    (blocks
      ? blocks.flatMap((block) => {
          const rows = session.sets.filter(
            (set) =>
              set.blockId === block.id &&
              (block.kind === "cardio" ? (set.minutes ?? 0) > 0 : set.reps > 0),
          );
          if (!rows.length) return [];
          const amount =
            block.kind === "cardio"
              ? Number(
                  rows.reduce((n, set) => n + (set.minutes ?? 0), 0).toFixed(1),
                ) + " 分钟"
              : rows.length + " 组";
          return [block.title + " " + amount];
        })
      : [
          session.walkWarmupMinutes &&
            `步行热身 ${session.walkWarmupMinutes} 分钟`,
          ...(["trial", "warmup", "work"] as const).flatMap((phase) => {
            const rows = session.sets.filter((set) => set.phase === phase);
            if (!rows.length) return [];
            if (session.station?.kind === "cardio") {
              return [
                `${timedActivityLabel(session.station.exerciseId)} ${Number(rows.reduce((sum, set) => sum + (set.minutes ?? 0), 0).toFixed(1))} 分钟`,
              ];
            }
            return [`${phases[phase]} ${rows.length} 组`];
          }),
        ]
    )
      .filter(Boolean)
      .join("、");
  return (
    <article className="plan-date">
      <header className="plan-date-heading">
        <div>
          <p className="plan-date-kicker">
            <time dateTime={date}>{dateLabel(date)}</time>
            {today === date && " · 今天"}
          </p>
          <h4>{blocks && !upgraded ? "多动作串行课" : (lesson?.title ?? "课程已调整")}</h4>
        </div>
        <span>
          {session && statusNames[session.status] + " · "}
          {paused && !session
            ? adjustment?.mode === "moved"
              ? "已改期"
              : "暂停"
            : "预计 " + minutes + " 分钟"}
        </span>
      </header>
      {lesson?.originalDate && lesson.originalDate !== date && (
        <p className="plan-day-note">
          由 {shortDate(lesson.originalDate)} 改到本日
        </p>
      )}
      {adjustment && adjustment.mode !== "normal" && (
        <p className="plan-day-note">{adjustment.message}</p>
      )}
      {session && (
        <p className="plan-day-note">
          实绩 ·{" "}
          {recorded ||
            (session.activityOnly
              ? "本人确认练过，未记动作明细"
              : "尚无已记录动作")}
        </p>
      )}
      {session && visibleItems && <p className="plan-day-note">当堂计划</p>}
      {visibleItems && blocks && (
        <>
          <p className="block-plan-chain">
            {blocks.map((block) => block.title).join(" → ")}
          </p>
          <details className="block-plan-dose">
            <summary>各项训练量</summary>
            <ol className="plan-items">
            {blocks.map((block) => (
              <li key={block.id}>
                <strong>{block.title}</strong>
                <small>{blockDose(block)}</small>
              </li>
            ))}
            </ol>
          </details>
        </>
      )}
      {visibleItems && !blocks && (
        <ol className="plan-items">
          {lesson.items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>
                  {item.kind === "warmup" && item.exerciseId === "walk"
                    ? "轻松走 " + item.minutes + " 分钟热身"
                    : item.title}
                </strong>
                {item.kind !== "warmup" && (
                  <small>
                    {item.note}
                    {item.reps && item.restSeconds > 0
                      ? " · 组后休息 " + item.restSeconds + " 秒"
                      : ""}
                  </small>
                )}
              </div>
              {(item.kind !== "warmup" || item.exerciseId !== "walk") && (
                <span>
                  {itemDose(item)}
                  {item.reps && <small>约 {item.minutes} 分钟</small>}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {visibleItems && !blocks && lesson.progression && (
        <p className="plan-day-note">
          {lesson.progression.applied ? "已满足进阶条件。" : ""}
          {lesson.progression.note}
        </p>
      )}
      {session?.recovery && (
        <p className="plan-day-note">
          恢复回访 · {feelings[session.recovery.feeling]}
        </p>
      )}
      {!session && state && lesson && today && onSaveBlocks && (
        <DayBlockEditor
          key={planId + date}
          state={state}
          lesson={lesson}
          date={date}
          today={today}
          onSave={onSaveBlocks}
        />
      )}
    </article>
  );
}

export function PlanOverview({
  plan,
  today,
  state,
  onConfirmEquipment,
  onSaveBlocks,
  showUpgrade,
  onReturnToCycle,
}: PlanOverviewProps) {
  const single = !plan.lastUpgrade && plan.rulesVersion >= 3 && plan.input.planMode === "single";
  const weeks = Array.from({ length: plan.weeks }, (_, i) => i + 1);
  const current = today
    ? (weeks.find((week) => today <= nextDay(plan.startDate, week * 7 - 1)) ??
      plan.weeks)
    : 1;
  const [selection, setSelection] = useState<{
    planId: string;
    week: number;
  } | null>(null);
  const week = selection?.planId === plan.id ? selection.week : current;
  const appliedWeek = showUpgrade ? plan.lastUpgrade : undefined;
  const start = appliedWeek?.targetWeekStart ?? nextDay(plan.startDate, (week - 1) * 7);
  const end = appliedWeek?.targetWeekEnd ?? (single ? start : nextDay(start, 6));
  const weekHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (appliedWeek) weekHeading.current?.focus();
  }, [appliedWeek?.revision]);
  const dates = new Set(plan.days.map((day) => day.date));
  for (const change of state?.changes ?? []) {
    if (change.planId === plan.id && change.toDay && dates.has(change.day))
      dates.add(change.toDay);
  }
  for (const slot of plan.pendingSlots ?? []) dates.add(slot.date);
  const sorted = [...dates].sort();
  const days = sorted.filter((date) => date >= start && date <= end);
  const extra = sorted.filter(
    (date) => date < plan.startDate || date > plan.endDate,
  );
  const equipment = [
    ...new Set(
      plan.days.flatMap((day) =>
        (day.blocks && day.blocks.length >= 2 ? day.blocks : day.items).map(
          (item) =>
            equipmentCatalog[activities[item.exerciseId].equipmentId].name,
        ),
      ),
    ),
  ].join("、");
  const lessonSnapshots = new Map(
    (state?.sessions ?? [])
      .filter((s) => s.planId === plan.id && s.plannedDay && !s.movedTo)
      .map((s) => [s.plannedDay!.originalDate, s.plannedDay!]),
  );
  const courseMix = plannedCourseMix(
    plan.days.map((day) => lessonSnapshots.get(day.originalDate) ?? day),
  );
  const unresolved = plan.pendingSlots?.length
    ? resolveSchemeEquipment(plan.input, today).days
    : [];
  const siteDetails = new Map(unresolved.map((s) => [s.date, s]));
  const summary =
    plan.rulesVersion === 4 && today && plan.pendingSlots?.length
      ? summarize(
          plan.input,
          plan.days.length,
          plan.pendingSlots.map((slot) =>
            slot.date < today ? { ...slot, closed: true } : slot,
          ),
        )
      : plan.summary;
  const showDate = (date: string) => {
    const pending = plan.pendingSlots?.find((s) => s.date === date);
    if (pending) {
      const latest = siteDetails.get(date);
      const expired = Boolean(pending.closed || (today && date < today));
      const needsChoice =
        plan.rulesVersion === 4 && latest?.choiceRequired && !latest.selected;
      return (
        <article key={date} className="plan-date">
          <header className="plan-date-heading">
            <div>
              <p className="plan-date-kicker">
                <time dateTime={date}>{dateLabel(date)}</time>
              </p>
              <h4>{pending.title}</h4>
            </div>
            <span>
              {expired ? "时段已过" : needsChoice ? "待选择器材" : "待核对器材"}
            </span>
          </header>
          <p className="plan-day-note">
            {expired
              ? "这个时段没有落实课程。"
              : latest?.status === "ready"
                ? "现场条件已填写，待你确认本课。"
                : (latest?.reason ?? pending.reason)}
          </p>
          {onConfirmEquipment && !expired && (
            <button
              className="plan-resolve"
              type="button"
              onClick={() => onConfirmEquipment(date)}
            >
              {needsChoice ? "选择这堂课的器材" : "核对这堂课的器材"}
            </button>
          )}
        </article>
      );
    }
    return (
      <PlanDate
        key={date}
        date={date}
        planId={plan.id}
        state={state}
        today={today}
        onSaveBlocks={onSaveBlocks}
        day={
          (state &&
            (effectivePlannedDay(state, date) ?? plannedDayFor(state, date))) ||
          plan.days.find((day) => day.date === date)
        }
      />
    );
  };
  if (plan.mode === "guidance") {
    return (
      <section className="plan-overview">
        <h3>当前先暂停排课</h3>
        <p>{plan.summary}</p>
      </section>
    );
  }
  return (
    <section
      className="plan-overview"
      aria-label={single ? "一次体验计划" : "周期训练计划"}
    >
      <dl className="plan-facts">
        <div>
          <dt>训练目标</dt>
          <dd>{plan.goal}</dd>
        </div>
        <div>
          <dt>{single ? "体验日期" : "计划周期"}</dt>
          <dd>
            {single ? (
              plan.startDate
            ) : (
              <>
                {plan.weeks} 周 · {plan.startDate.slice(0, 4)} 年{" "}
                {shortDate(plan.startDate)}至
                {plan.startDate.slice(0, 4) !== plan.endDate.slice(0, 4) &&
                  plan.endDate.slice(0, 4) + " 年 "}
                {shortDate(plan.endDate)}
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>可用时间</dt>
          <dd>
            {timeSlotLabels[plan.input.timeSlot]} · 每次最多 {plan.minutes} 分钟
          </dd>
        </div>
        <div>
          <dt>{courseMix.sequential || plan.lastUpgrade ? "课程涉及的场地与器材" : "已核对的场地与器材"}</dt>
          <dd>{equipment}</dd>
        </div>
        {plan.rulesVersion >= 3 && (
          <div>
            <dt>已落实的课型</dt>
            <dd>{courseMixText(courseMix)}</dd>
          </div>
        )}
      </dl>
      <p className="plan-cycle-note">{summary}</p>
      <div className="plan-week-heading">
        <div>
          <h3 ref={weekHeading} tabIndex={appliedWeek ? -1 : undefined}>
            {appliedWeek ? appliedWeek.strategyLabel : single ? "本次体验" : "第 " + week + " 周"}
          </h3>
          {!single && (
            <p>
              {shortDate(start)}至{shortDate(end)}
            </p>
          )}
        </div>
        {appliedWeek ? (
          <button type="button" className="linkbtn week-upgrade-link" onClick={onReturnToCycle}>
            返回周期视图 <ChevronRight size={16} aria-hidden="true" />
          </button>
        ) : weeks.length > 1 && (
          <div className="plan-week-controls" aria-label="选择计划周">
            <button
              type="button"
              aria-label="上一周"
              disabled={week <= 1}
              onClick={() => setSelection({ planId: plan.id, week: week - 1 })}
            >
              <ChevronLeft size={18} />
            </button>
            <select
              aria-label="查看第几周"
              value={week}
              onChange={(e) =>
                setSelection({ planId: plan.id, week: Number(e.target.value) })
              }
            >
              {weeks.map((n) => (
                <option key={n} value={n}>
                  第 {n} 周
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="下一周"
              disabled={week >= plan.weeks}
              onClick={() => setSelection({ planId: plan.id, week: week + 1 })}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
      {days.length ? (
        days.map(showDate)
      ) : (
        <p className="plan-day-note">这周没有安排训练。</p>
      )}
      {!appliedWeek && extra.length > 0 && (
        <div className="plan-extra">
          <h3>改到周期外的课程</h3>
          {extra.map(showDate)}
        </div>
      )}
    </section>
  );
}
