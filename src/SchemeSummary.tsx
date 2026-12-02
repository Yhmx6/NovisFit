import { shortDate, dateAt, weekdays } from "./common";
import { CycleOutline } from "./CycleOutline";
import { intakeGoals } from "./IntakeFields";
import { activities, equipmentCatalog } from "./knowledge";
import {
  buildTrainingScheme,
  schemeCourseMix,
  courseMixText,
  resolveSchemeEquipment,
  type OnboardingDraft,
} from "./planning";

const times = {
  morning: "上午",
  afternoon: "下午",
  evening: "晚上",
  flexible: "时间灵活",
};
const intensities = {
  gentle: "轻松起步",
  moderate: "适中",
  challenging: "希望有一些挑战",
};
const preferences = {
  cardio: "有氧为主",
  strength: "力量为主",
  balanced: "有氧和力量兼顾",
  unspecified: "按排课方向安排",
};

export function SchemeSummary({
  draft,
  today,
}: {
  draft: OnboardingDraft;
  today?: string;
}) {
  const scheme = buildTrainingScheme(draft);
  const resolved = resolveSchemeEquipment(draft, today);
  const first = resolved.days.find((row) => row.date === resolved.firstDate);
  const duration =
    scheme.minutes == null
      ? "时长待确认"
      : "每次最多 " + scheme.minutes + " 分钟";
  const direction =
    draft.goalStatus === "undecided"
      ? "方向待选择"
      : draft.goalFocus === "custom"
        ? "自定目标 · 通用入门"
        : intakeGoals[draft.goalFocus];
  const statement =
    draft.goalStatement?.trim() ||
    (draft.goalFocus === "custom" && draft.goalStatus === "stated"
      ? draft.goal.trim()
      : "");
  const pref = draft.trainingPreference ?? "unspecified";
  const mix = schemeCourseMix(scheme.slots);
  const total = scheme.slots.length;
  const aerobicShare = total ? Math.round((mix.aerobic / total) * 100) : 0;
  const preferredCount =
    pref === "cardio" ? mix.aerobic : pref === "strength" ? mix.strength : null;
  const conflict =
    preferredCount != null && total > 0 && preferredCount <= total / 2;
  return (
    <section className="scheme-summary" aria-label="训练方案摘要">
      <div className="scheme-goal">
        <span>排课方向</span>
        <h3>{direction}</h3>
        {statement && (
          <p className="scheme-statement">
            <strong>你写的目标</strong>
            {statement}
          </p>
        )}
        {draft.goalStatus === "temporary-confirmed" && (
          <p className="scheme-statement">
            <strong>你确认的临时目标</strong>
            {scheme.goal}
          </p>
        )}
      </div>
      <dl className="scheme-facts">
        <div>
          <dt>训练安排</dt>
          <dd>
            {scheme.kind === "single"
              ? "先试一次"
              : scheme.weeks + " 周 · 每周 " + scheme.frequency + " 次"}
          </dd>
        </div>
        {scheme.slots.length > 0 && (
          <div>
            <dt>拟定课型</dt>
            <dd>
              {courseMixText(mix)}
              {scheme.kind === "cycle" && (
                <small className="scheme-share">
                  按堂数计算，有氧占 {aerobicShare}%
                </small>
              )}
            </dd>
          </div>
        )}
        {scheme.startDate && (
          <div>
            <dt>{scheme.kind === "single" ? "训练日期" : "周期日期"}</dt>
            <dd>
              {scheme.startDate}
              {scheme.kind !== "single" && scheme.endDate
                ? " 至 " + scheme.endDate
                : ""}
            </dd>
          </div>
        )}
        <div>
          <dt>时间预算</dt>
          <dd>
            {duration} · {times[draft.timeSlot]}
          </dd>
        </div>
        <div>
          <dt>起步强度</dt>
          <dd>{intensities[draft.intensityPreference ?? "gentle"]}</dd>
        </div>
        {pref !== "unspecified" && (
          <div>
            <dt>你选的训练形式</dt>
            <dd>{preferences[pref]}</dd>
          </div>
        )}
      </dl>
      {scheme.preferenceNote ? (
        <p className="scheme-explanation">{scheme.preferenceNote}</p>
      ) : (
        conflict && (
          <p className="scheme-explanation">
            你想以{pref === "cardio" ? "有氧" : "力量"}为主。按当前方向和日期，
            {total} 堂里有 {preferredCount}{" "}
            堂属于这个类型。可以回到上一步调整排课方向、可用星期或训练形式。
          </p>
        )
      )}
      {first && (
        <div className="scheme-first">
          <span>
            第一堂 · {shortDate(first.date)}（周
            {weekdays[dateAt(first.date).getDay()]}）
          </span>
          <h3>{first.title}</h3>
          <p>{first.purpose}</p>
          {draft.wizardVersion === 4 && first.choiceRequired && (
            <p>
              <strong>本堂候选机器</strong>
              {first.machineOptions
                .map((id) => equipmentCatalog[activities[id].equipmentId].name)
                .join("、")}
              ，到馆后选其中一台。
            </p>
          )}
          {!first.timeFits && (
            <p className="equipment-notice">
              {draft.wizardVersion === 4
                ? "本堂时间不足以完成力量练习的现场核对和试做。"
                : first.reason}{" "}
              可以增加可用时间，或在下一步仅为这一次选择较短的活动。
            </p>
          )}
          <p>
            <strong>拟练内容</strong>
            {first.primary === "walk" && first.focus === "familiarity"
              ? "轻松走 " + Math.min(15, scheme.minutes ?? 15) + " 分钟热身"
              : first.choiceRequired && draft.wizardVersion === 4
                ? activities[first.primary].kind === "time"
                  ? "从能轻松交谈的节奏开始，记录实际活动分钟"
                  : "选好机器、核实会用后，先用可控制的轻量试做 1 组"
                : activities[first.primary].kind === "time"
                  ? activities[first.primary].name + "，保持能轻松交谈的步速"
                  : activities[first.primary].name +
                    "，先用可控制的轻量试做 1 组"}
            。
          </p>
          <p>
            <strong>完成标准</strong>
            {activities[first.primary].kind === "time"
              ? "记录实际活动的分钟，累了可以提前结束。"
              : "试做后记录实际次数和感受。无法控制或有不适时先停止。"}
          </p>
        </div>
      )}
      {scheme.kind !== "single" && scheme.slots.length > 0 && (
        <details className="scheme-calendar">
          <summary>查看各周安排（共 {scheme.slots.length} 堂）</summary>
          <CycleOutline draft={draft} />
        </details>
      )}
      {scheme.pending.length > 0 && (
        <div className="cycle-pending">
          <h3>方案还需要补充</h3>
          <ul>
            {scheme.pending.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
