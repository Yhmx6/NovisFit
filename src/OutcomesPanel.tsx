import { useState } from "react";
import { Activity, ChevronDown } from "lucide-react";
import type { CoachState, Session } from "./coach";
import {
  goalEvidence,
  paceOptions,
  practiceResult,
  sessionFacts,
  walkingEnergy,
  weeklyFacts,
} from "./outcomes";

export function WeekOutcome({
  state,
  day,
}: {
  state: CoachState;
  day: string;
}) {
  const facts = weeklyFacts(state, day);
  const input = state.plan?.input ?? state.onboarding;
  if (!input && !facts.days) return null;
  return (
    <section className="paper week-outcome">
      <div className="sectionheading">
        <Activity size={19} />
        <h2>这一周练得怎样</h2>
      </div>
      {input?.goal && <p className="goal-quote">我的目标 · {input.goal}</p>}
      <dl className="outcome-figures">
        <div>
          <dt>实际练习</dt>
          <dd>
            {facts.days}
            <small> 天</small>
          </dd>
        </div>
        <div>
          <dt>{facts.cycling ? "步行与骑行" : "步行"}</dt>
          <dd>
            {facts.walk + facts.cycling}
            <small> 分钟</small>
          </dd>
        </div>
        <div>
          <dt>正式力量练习</dt>
          <dd>
            {facts.work}
            <small> 组</small>
          </dd>
        </div>
      </dl>
      {facts.cycling > 0 && (
        <small>
          步行 {facts.walk} 分钟 · 骑行 {facts.cycling} 分钟
        </small>
      )}
      <p>{goalEvidence(input?.goalFocus)}</p>
      {facts.trial > 0 && (
        <small>另有 {facts.trial} 组试做，保留作学习记录。</small>
      )}
    </section>
  );
}

function EnergyEstimate({
  state,
  session,
}: {
  state: CoachState;
  session: Session;
}) {
  const facts = sessionFacts(session);
  const [surface, setSurface] = useState<"ground" | "treadmill">(
    facts.ground ? "ground" : "treadmill",
  );
  const plan = [state.plan, ...state.planHistory].find(
    (p) => p && p.id === session.planId,
  );
  const measured = state.measurements
    .filter((row) => row.day <= session.day && row.weightKg != null)
    .sort((a, b) => b.day.localeCompare(a.day))[0];
  const [weight, setWeight] = useState(
    String(measured?.weightKg ?? plan?.input.weightKg ?? ""),
  );
  const [pace, setPace] = useState("");
  const minutes = facts[surface];
  const option = paceOptions[surface].find((p) => p.label === pace);
  const age = plan?.input.age;
  if (!facts.ground && !facts.treadmill) return null;
  const kcal = option
    ? walkingEnergy(option.met, Number(weight), minutes, age)
    : null;
  return (
    <details className="energy-estimate">
      <summary>
        估算这段步行的额外消耗 <ChevronDown size={15} />
      </summary>
      {!age || age < 19 || age > 59 ? (
        <p>
          当前估算使用 19–59
          岁成人资料。这堂课的年龄资料未满足该范围，可直接回看已走的分钟数。
        </p>
      ) : (
        <>
          <p>
            按实际走过的路段估算，仅适用于平路或零坡度跑步机。知道当时速度时再选。
          </p>
          {facts.ground > 0 && facts.treadmill > 0 && (
            <label>
              步行路段
              <select
                value={surface}
                onChange={(e) => {
                  setSurface(e.target.value as typeof surface);
                  setPace("");
                }}
              >
                <option value="ground">平地步行</option>
                <option value="treadmill">跑步机步行</option>
              </select>
            </label>
          )}
          <div className="estimate-fields">
            <label>
              训练时的体重（kg）
              <input
                type="number"
                min="1"
                max="500"
                step="any"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
            </label>
            <label>
              {surface === "ground" ? "平路" : "零坡度跑步机"}速度
              <select value={pace} onChange={(e) => setPace(e.target.value)}>
                <option value="">不清楚</option>
                {paceOptions[surface].map((p) => (
                  <option key={p.label}>{p.label}</option>
                ))}
              </select>
            </label>
          </div>
          {kcal != null && (
            <p className="choice-summary" role="status">
              {minutes} 分钟约额外消耗 {kcal}{" "}
              千卡。已扣除同时间静息消耗，属于人群平均估算。
            </p>
          )}
          <small>
            体重可在这里临时更正。力量组数和运动后的酸胀程度不参与热量换算。
          </small>
        </>
      )}
      <p>
        <a
          href="https://pacompendium.com/walking/"
          target="_blank"
          rel="noreferrer"
        >
          成人活动代谢当量表
        </a>{" "}
        ·{" "}
        <a
          href="https://pacompendium.com/unite-conversions/"
          target="_blank"
          rel="noreferrer"
        >
          换算依据
        </a>
      </p>
    </details>
  );
}

export function SessionOutcome({
  state,
  session,
}: {
  state: CoachState;
  session: Session;
}) {
  return (
    <section className="session-outcome">
      <h3>这堂课达到了什么</h3>
      <p>{practiceResult(session)}</p>
      <EnergyEstimate state={state} session={session} />
    </section>
  );
}
