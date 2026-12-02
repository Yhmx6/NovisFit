import { useId, useMemo } from "react";
import type { CoachState } from "./coach";
import type { AssessmentItem } from "./profileAssessment";
import { profileDimensions } from "./profileDimensions";
import "./ProfileDimensionsCard.css";

function SummaryFields({
  title,
  items,
}: {
  title: string;
  items: AssessmentItem[];
}) {
  const filled = items.filter(
    (item) => item.status !== "missing" || item.draftValue !== undefined,
  );
  const missing = items.filter(
    (item) => item.status === "missing" && item.draftValue === undefined,
  );
  return (
    <section>
      <h3>{title}</h3>
      {filled.length > 0 && (
        <dl className="dimension-facts">
          {filled.map((item) => (
            <div key={item.id}>
              <dt>{item.label}</dt>
              <dd>
                {item.value}
                {item.status === "pending" && <small>待核实</small>}
                {item.draftValue !== undefined && (
                  <small>修订草稿 · {item.draftValue}</small>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {missing.length > 0 && (
        <p className="dimension-note">
          待补充 · {missing.map((item) => item.label).join("、")}
        </p>
      )}
    </section>
  );
}

export function ProfileDimensionsCard({
  state,
  day,
}: {
  state: CoachState;
  day: string;
}) {
  const title = useId();
  const { body, rhythm, capability, cues, context } = useMemo(
    () => profileDimensions(state, day),
    [state, day],
  );
  const { axes, recordedDays, gaps } = capability;
  const gapLabels = axes
    .filter((axis) => gaps.includes(axis.id))
    .map((axis) => axis.label);
  return (
    <section className="paper profile-dimensions" aria-labelledby={title}>
      <header>
        <h2 id={title}>NovisFit 三维画像</h2>
        <p className="dimension-note">{context}</p>
      </header>
      <div className="dimension-summaries">
        <div>
          <SummaryFields title="身体与体态" items={body} />
          {cues.length > 0 && (
            <details className="dimension-cues">
              <summary>按你的关注点做动作自检</summary>
              <ul>
                {cues.map((cue) => (
                  <li key={cue}>{cue}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <SummaryFields title="节律与偏好" items={rhythm} />
      </div>
      <section className="dimension-capability">
        <h3>五维能力图谱</h3>
        <p className="dimension-note">
          最近 28 天
          {recordedDays
            ? `有 ${recordedDays} 天记下了具体动作。图条表示各维度占这些练习日的比例。`
            : "还没有已记录的具体动作。每次保存实绩后，这里会更新。"}
        </p>
        <ul className="dimension-axes">
          {axes.map((axis) => {
            const amounts = [
              axis.work > 0 && `${axis.work} 组正式练习`,
              axis.trial > 0 && `${axis.trial} 组试做`,
              axis.warmup > 0 && `${axis.warmup} 组热身`,
              axis.minutes > 0 && `${axis.minutes} 分钟`,
            ].filter(Boolean);
            return (
              <li key={axis.id}>
                <div className="dimension-axis-label">
                  <strong>{axis.label}</strong>
                  <span>
                    {axis.days
                      ? `${axis.days} 天 · ${amounts.join("、")}`
                      : axis.latest
                        ? "本期未覆盖"
                        : "待建立基线"}
                  </span>
                </div>
                <div className="dimension-track" aria-hidden="true">
                  <i
                    style={{
                      width: `${recordedDays ? (100 * axis.days) / recordedDays : 0}%`,
                    }}
                  />
                </div>
                {axis.priorDays > 0 && (
                  <small>
                    前 28 天练过 {axis.priorDays} 天，本期 {axis.days} 天。
                  </small>
                )}
                {!axis.days && axis.latest && (
                  <small>上次记录于 {axis.latest}。</small>
                )}
              </li>
            );
          })}
        </ul>
        {gapLabels.length > 0 && (
          <p className="dimension-gap">
            <strong>待补齐的维度</strong> · {gapLabels.join("、")}
            。今后课表安排到相应动作时，可在练习后记下实绩。
          </p>
        )}
        <details className="dimension-cues">
          <summary>图谱如何统计</summary>
          <p>
            同一维度每天最多计一次，组数和分钟数按实际记录累计。上肢推含胸部辅助动作，上肢拉含屈肘练习。靠墙俯卧撑需要保持身体成一直线，同时计入推和稳定练习。图谱显示练习经历，力量变化请结合多次可比的正式组回看。
          </p>
        </details>
      </section>
    </section>
  );
}
