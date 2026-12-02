import { useState } from "react";
import { shortDate, weekdays } from "./common";
import {
  buildTrainingScheme,
  courseMixText,
  schemeCourseMix,
  type OnboardingDraft,
} from "./planning";
import { frequencyFit, goalProgress } from "./cycleReview";

const slots = {
  morning: "上午",
  afternoon: "下午",
  evening: "晚上",
  flexible: "时段灵活",
};
const intensity = {
  gentle: "轻松起步。计时主练从较短时长开始，力量课先安排一组正式练习。",
  moderate: "按日常活动与器械经验起步。熟练且时间足够时，力量课可安排两组。",
  challenging:
    "计时活动的起步时长稍长。力量课先试做，有独立操作经验且时间足够时安排两组。",
};
const stages = {
  起步: "熟悉动作，把实际完成量和感受记下来。",
  巩固: "重复练过的动作，查看有无可比较的实绩与恢复反馈。",
  复习: "重做已熟悉的活动，周期结束时回看目标和频次是否合适。",
};

export function CycleOutline({ draft }: { draft: OnboardingDraft }) {
  const scheme = buildTrainingScheme(draft);
  const single = scheme.kind === "single";
  const onlyWalkingVisit =
    draft.wizardVersion === 4 &&
    draft.walkFirstVisit &&
    scheme.slots.length === 1;
  const [selection, setSelection] = useState(1);
  const week = Math.max(1, Math.min(selection, scheme.weeks));
  const dates = scheme.slots.filter((s) => s.week === week);
  const daysText = [1, 2, 3, 4, 5, 6, 0]
    .filter((n) => draft.days.includes(n))
    .map((n) => "周" + weekdays[n])
    .join("、");
  return (
    <section
      className="cycle-outline"
      aria-label={single ? "一次体验方案" : "周期训练方案"}
    >
      <dl>
        <div>
          <dt>希望做到</dt>
          <dd>
            {scheme.goal || "目标待确认"}
            {draft.goalStatus === "temporary-confirmed" && "（临时目标）"}
          </dd>
        </div>
        {draft.goalStatement.trim() &&
          draft.goalStatement.trim() !== scheme.goal && (
            <div>
              <dt>你的原话</dt>
              <dd>{draft.goalStatement.trim()}</dd>
            </div>
          )}
        {draft.goalDate && (
          <div>
            <dt>期望达成日期</dt>
            <dd>{draft.goalDate}</dd>
          </div>
        )}
        <div>
          <dt>{single ? "体验日期" : "周期安排"}</dt>
          <dd>
            {single ? (
              scheme.startDate || "日期待定"
            ) : (
              <>
                {scheme.weeks} 周 · 每周 {scheme.frequency} 次{" "}
                {daysText && "（" + daysText + "）"}
                <br />
                {scheme.startDate && scheme.endDate
                  ? scheme.startDate + " 至 " + scheme.endDate
                  : "开始日期待定"}
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>可用时间</dt>
          <dd>
            {scheme.minutes == null
              ? "时长待确认"
              : "每次最多 " + scheme.minutes + " 分钟"}{" "}
            · {slots[draft.timeSlot]}
          </dd>
        </div>
        <div>
          <dt>起步安排</dt>
          <dd>
            {onlyWalkingVisit
              ? "轻松走 " + Math.min(15, scheme.minutes ?? 15) + " 分钟热身。"
              : draft.experience === "returning"
                ? "你提到最近日常活动比以前少。常规计时主练从较短时长起步，力量先试做并从一组正式练习开始。"
                : intensity[draft.intensityPreference ?? "gentle"]}
          </dd>
        </div>
        {draft.renewal?.review && (
          <div>
            <dt>上周期回顾</dt>
            <dd>
              {[
                draft.renewal.review.progress &&
                  "与原目标的距离" +
                    goalProgress[draft.renewal.review.progress],
                draft.renewal.review.frequency &&
                  "每周 " +
                    draft.renewal.previousFrequency +
                    " 次，" +
                    frequencyFit[draft.renewal.review.frequency],
                draft.renewal.review.adjustment,
              ]
                .filter(Boolean)
                .join("。")}
              <small> · {draft.renewal.review.day} 本人填写</small>
            </dd>
          </div>
        )}
      </dl>
      <div className="cycle-week">
        {!single && scheme.weeks > 1 && (
          <label>
            查看每周课程
            <select
              value={week}
              onChange={(e) => setSelection(Number(e.target.value))}
            >
              {Array.from({ length: scheme.weeks }, (_, i) => (
                <option key={i} value={i + 1}>
                  第 {i + 1} 周
                </option>
              ))}
            </select>
          </label>
        )}
        {!single && dates.length > 0 && (
          <p>
            <strong>{dates[0].stage}</strong> · {stages[dates[0].stage]}
            <br />
            {courseMixText(schemeCourseMix(dates))}
          </p>
        )}
        <ol>
          {dates.map((s) => (
            <li key={s.date}>
              <div>
                <time dateTime={s.date}>{shortDate(s.date)}</time> ·{" "}
                <strong>{s.title}</strong>
              </div>
              <p>{s.purpose}</p>
            </li>
          ))}
        </ol>
      </div>
      {scheme.requirements.length > 0 && (
        <p>
          {onlyWalkingVisit
            ? "本次到场只需核对走道是否平坦通畅。"
            : draft.wizardVersion === 4
              ? "到馆后从当堂候选中选一项，再核对眼前这台器械的调节和停止方式。每个训练日可以选择不同的器械。"
              : "到场后按课程核对" +
                scheme.requirements.map((r) => r.label).join("、") +
                "。找不到或不会使用时，可以查看这堂课的替代选择。"}
        </p>
      )}
      {scheme.preferenceNote && <p>{scheme.preferenceNote}</p>}
      <p>
        落实课程前会核对成年情况、当前身体状态和活动限制。体重与体脂可用于观察长期变化，在器械上练多重由当堂试做确认。
      </p>
      {scheme.pending.length > 0 && (
        <div className="cycle-pending">
          <h3>待补信息</h3>
          <ul>
            {scheme.pending.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
