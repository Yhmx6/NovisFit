import { useId, useMemo } from "react";
import { ChevronRight } from "lucide-react";
import type { CoachState } from "./coach";
import { activities, type ActivityId } from "./knowledge";
import { growthRoadmap, growthStages } from "./growthRoadmap";
import { buildNextWeekUpgrade } from "./weekUpgrade";
import "./GrowthStageCard.css";

export function GrowthStageCard({
  state,
  day,
  openActivity,
  openUpgrade,
  viewUpgrade,
}: {
  state: CoachState;
  day: string;
  openActivity: (activity: ActivityId) => void;
  openUpgrade: () => void;
  viewUpgrade: () => void;
}) {
  const heading = useId();
  const roadmap = useMemo(() => growthRoadmap(state, day), [state, day]);
  const upgrade = useMemo(
    () => state.plan && buildNextWeekUpgrade(state, day),
    [state, day],
  );
  const { stage, metrics, holdReason, conditions, recommendations } = roadmap;
  const recoveryWeek = upgrade?.canApply && upgrade.strategy === "deload";
  const next = growthStages.find((entry) => entry.stage === roadmap.nextStage);
  return (
    <section className="paper growth-card" aria-labelledby={heading}>
      <h2 id={heading}>四阶段成长路线</h2>
      <ol className="growth-steps" aria-label="四个训练阶段">
        {growthStages.map((entry) => (
          <li
            key={entry.stage}
            aria-current={entry.stage === stage ? "step" : undefined}
            className={entry.stage <= stage ? "growth-reached" : undefined}
          >
            <span className="growth-step-number">{entry.stage}</span>
            <span>{entry.title}</span>
          </li>
        ))}
      </ol>
      <h3>
        第 {stage} 阶段 · {roadmap.title}
      </h3>
      {holdReason ? (
        <p className="growth-hold">
          <strong>{recoveryWeek ? "下周优先恢复" : "暂缓升级"}</strong> · {holdReason}
        </p>
      ) : (
        <p>{roadmap.goal}</p>
      )}
      <p className="growth-evidence">
        已练 {metrics.activeWeeks} 个训练周，到访 {metrics.visitDays} 天，记录了{" "}
        {metrics.workSets} 组正式练习。 累计覆盖 {metrics.coveredAxes}/5
        个维度，有 {metrics.comparableProgressions} 次可比进阶。
      </p>
      {next && (
        <div className="growth-section">
          <h3>进入「{next.title}」的条件</h3>
          <dl className="growth-conditions">
            {conditions.map(({ label, unit, current, required, remaining }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {current} / {required}
                  <span>{remaining ? `还差 ${remaining} ${unit}` : "已达到"}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <div className="growth-section">
        <h3>下周短板补齐建议</h3>
        {recommendations.length ? (
          <>
            <p>按最近 28 天的练习覆盖，可从下面选一项。一次只引入一个变化。</p>
            <ul className="growth-options">
              {recommendations.map((rec) => (
                <li key={rec.axis}>
                  <div>
                    <strong>{rec.axisLabel}</strong>
                    <span>近 28 天练过 {rec.days} 天</span>
                  </div>
                  <p>
                    {rec.equipmentName} · {rec.difficulty} 级上手
                  </p>
                  <p>{rec.note}</p>
                  <button
                    type="button"
                    className="linkbtn"
                    onClick={() => openActivity(rec.activityId)}
                  >
                    查看{activities[rec.activityId].name}要点{" "}
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>
            {
              {
                baseline:
                  "先随当前安排记下一次实际练习。有了近期记录，就能看出哪些维度练得少。",
                balanced:
                  "最近 28 天五个维度的练习天数相同，下周可以延续原计划。",
                unavailable:
                  "当前现场条件下暂时没有合适的补齐动作。可在计划中重新核对器材。",
                hold: recoveryWeek ? "下周建议减少动作和训练量，可预览单动作恢复课表。" :
                  "先按恢复提示休息，解除暂停后再考虑新动作。",
                available: "",
              }[roadmap.recommendationStatus]
            }
          </p>
        )}
      </div>
      {upgrade && (
        <>
          {!upgrade.canApply && upgrade.holdReason && upgrade.holdReason !== holdReason &&
            <p className="growth-hold">{upgrade.holdReason}</p>}
          {(upgrade.canApply || state.plan?.lastUpgrade?.targetWeekStart === upgrade.targetWeekStart) && (
            <div className="growth-upgrade-actions">
              {upgrade.canApply && (
                <button className="primary" type="button" onClick={openUpgrade}>
                  一键生成下周升级课表
                </button>
              )}
              {state.plan?.lastUpgrade?.targetWeekStart === upgrade.targetWeekStart && (
                <button className="linkbtn week-upgrade-link" type="button" onClick={viewUpgrade}>
                  查看已应用的下周课表 <ChevronRight size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
