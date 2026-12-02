import { useState, type FormEvent } from "react";
import { dayPlan, type CoachState } from "./coach";
import { feedback, feelings, shortDate, type Run } from "./common";
import {
  frequencyFit,
  goalProgress,
  reviewPlans,
  type CycleReview,
  type CycleReviewInput,
} from "./cycleReview";
import {
  profileInsights,
  type MachineEvidence,
  type VisitEvidence,
} from "./trainingEvidence";
import type { TrainingPlan } from "./planning";
import { ProfileSummary } from "./PlanWizard";
import "./ProfileInsights.css";

type OpenSession = (sessionId: string) => void;
export interface ProfileInsightsProps {
  state: CoachState;
  day: string;
  run: Run;
  onOpenSession: OpenSession;
  section?: "profile" | "review" | "all";
}

function SessionLink({
  source,
  open,
}: {
  source: VisitEvidence;
  open: OpenSession;
}) {
  return (
    <button
      type="button"
      className="insight-source"
      onClick={() => open(source.sessionId)}
      aria-label={source.day + " 训练记录"}
    >
      {source.day} 记录
    </button>
  );
}

function MachineRecord({
  group,
  open,
}: {
  group: MachineEvidence;
  open: OpenSession;
}) {
  const { station, visits } = group;
  const workVisits = visits.filter((v) => v.work.length);
  const trials = visits.reduce((n, v) => n + v.trials, 0);
  const unit = station.unit === "level" ? "档" : station.unit;
  const recent = workVisits[0];
  const previous = recent && workVisits.find((visit) => visit.day < recent.day);
  const sharedLoad =
    previous &&
    [...recent.work]
      .reverse()
      .find((row) => previous.work.some((other) => other.load === row.load))
      ?.load;
  return (
    <details className="insight-details">
      <summary>
        <strong>{station.label}</strong>
        <span>
          {station.setting || station.label} ·{" "}
          {station.kind === "freeweight" ? "单只 " : ""}
          {unit} · {workVisits.length} 次有正式组
        </span>
      </summary>
      {trials > 0 && <p>另记有 {trials} 组试做。</p>}
      {previous && sharedLoad != null && (
        <p>
          最近两次都使用过 {sharedLoad} {unit}。
          {[previous, recent]
            .map(
              (visit) =>
                shortDate(visit.day) +
                " 实际做了 " +
                visit.work
                  .filter((row) => row.load === sharedLoad)
                  .map((row) => row.reps)
                  .join("、") +
                " 次",
            )
            .join("，")}
          。
        </p>
      )}
      {visits.map((v) => (
        <div className="insight-visit" key={v.sessionId}>
          <SessionLink source={v} open={open} />
          <span>
            {v.work.length
              ? v.work
                  .map(
                    (row) =>
                      `${row.load} ${unit} × ${row.reps} 次（${feedback[row.feel]}${row.pain !== "none" ? "，有不适" : ""}）`,
                  )
                  .join("、")
              : [
                  v.trials && v.trials + " 组试做",
                  v.warmups && v.warmups + " 组器械热身",
                ]
                  .filter(Boolean)
                  .join("、")}
          </span>
        </div>
      ))}
      {station.kind === "machine" && station.increment == null && (
        <p>该机相邻配重档差待确认。</p>
      )}
      {station.kind === "machine" && station.direction !== "resistance" && (
        <p>该机的阻力方向待核对，现有实绩仅供回看。</p>
      )}
    </details>
  );
}

const experience = {
  unspecified: "待确认",
  new: "很少专门运动",
  some: "偶尔运动",
  regular: "规律运动",
  returning: "以前经常活动，最近减少了",
};
const preference = {
  unspecified: "待确认",
  cardio: "以有氧为主",
  strength: "以力量练习为主",
  balanced: "两者都想练",
};
function Signals({
  state,
  day,
  open,
}: {
  state: CoachState;
  day: string;
  open: OpenSession;
}) {
  const data = profileInsights(state, day);
  const intake = state.plan?.input ?? state.onboarding;
  const goal = state.plan?.goal ?? intake?.goal ?? state.profile?.goal;
  const recovery = data.recovery[0];
  const currentDay = dayPlan(state, day);
  return (
    <>
      <section className="paper insight-section">
        <h2>你填写的起点</h2>
        <dl className="insight-facts">
          <div>
            <dt>
              {intake?.goalStatus === "temporary-confirmed"
                ? "暂定目标"
                : "训练目标"}
            </dt>
            <dd>{goal || "待填写"}</dd>
          </div>
          <div>
            <dt>运动经验</dt>
            <dd>
              {intake?.experience ? experience[intake.experience] : "待确认"}
            </dd>
          </div>
          <div>
            <dt>训练偏好</dt>
            <dd>
              {intake?.trainingPreference
                ? preference[intake.trainingPreference]
                : "待确认"}
            </dd>
          </div>
        </dl>
        <p className="insight-caption">
          {state.plan
            ? "来源为本周期确认的档案，周期开始于 " +
              state.plan.startDate +
              "。"
            : intake
              ? "来自尚未确认的本机草稿。"
              : state.profile
                ? "来自之前保存的本机档案。"
                : "建立档案后，这里会显示你填写的内容。"}
        </p>
        {intake && <ProfileSummary draft={intake} />}
      </section>
      <section className="paper insight-section">
        <h2>从训练记录看到的变化</h2>
        <p>
          {data.recorded.length
            ? `共 ${data.recorded.length} 次训练留下了实际活动记录。`
            : "还没有实际活动记录，动作表现和训练负荷都待确认。"}
        </p>
        {data.unspecified.length > 0 && (
          <details className="insight-details">
            <summary>
              其中 {data.unspecified.length} 次只确认了练过，动作和组明细待补
            </summary>
            <div className="insight-links">
              {data.unspecified.map((s) => (
                <SessionLink key={s.sessionId} source={s} open={open} />
              ))}
            </div>
          </details>
        )}
        {data.walk.length > 0 && (
          <details className="insight-details">
            <summary>步行 · {data.walk.length} 次填有实际分钟</summary>
            {data.walk.map((s) => (
              <div key={s.sessionId} className="insight-visit">
                <SessionLink source={s} open={open} />
                <span>{s.minutes} 分钟</span>
              </div>
            ))}
          </details>
        )}
        {data.bike.length > 0 && (
          <details className="insight-details">
            <summary>卧式车骑行 · {data.bike.length} 次填有实际分钟</summary>
            {data.bike.map((s) => (
              <div key={s.sessionId} className="insight-visit">
                <SessionLink source={s} open={open} />
                <span>{s.minutes} 分钟</span>
              </div>
            ))}
          </details>
        )}
        {data.machines.map((group) => (
          <MachineRecord key={group.key} group={group} open={open} />
        ))}
        {data.other.length > 0 && (
          <details className="insight-details">
            <summary>其他已记动作</summary>
            {data.other.map((s) => (
              <div key={s.sessionId} className="insight-visit">
                <SessionLink source={s} open={open} />
                <span>{s.label}</span>
              </div>
            ))}
          </details>
        )}
        {data.unidentified.length > 0 && (
          <details className="insight-details">
            <summary>
              另有 {data.unidentified.length} 次器械记录待核对组别、设置或负荷
            </summary>
            <div className="insight-links">
              {data.unidentified.map((s) => (
                <SessionLink key={s.sessionId} source={s} open={open} />
              ))}
            </div>
          </details>
        )}
        <h3>恢复反馈</h3>
        {recovery ? (
          <p>
            最近一次在 {recovery.recoveryDay} 自报「{feelings[recovery.feeling]}
            」。
            <SessionLink source={recovery} open={open} />
          </p>
        ) : (
          <p>尚无已填写的恢复感受。</p>
        )}
        {data.pendingRecovery.length > 0 && (
          <details className="insight-details">
            <summary>{data.pendingRecovery.length} 次已结束的课待回访</summary>
            <div className="insight-links">
              {data.pendingRecovery.map((s) => (
                <SessionLink key={s.sessionId} source={s} open={open} />
              ))}
            </div>
          </details>
        )}
        <h3>负荷依据</h3>
        {data.earned.length ? (
          data.earned.map((p) => (
            <div key={p.id}>
              <p>{p.label} 的两次同设置正式训练达到目标，并已自报恢复良好。</p>
              <div className="insight-links">
                {p.sessionIds.map((id) => {
                  const s = state.sessions.find((x) => x.id === id);
                  return (
                    s && (
                      <SessionLink
                        key={id}
                        source={{ sessionId: id, day: s.day }}
                        open={open}
                      />
                    )
                  );
                })}
              </div>
            </div>
          ))
        ) : (
          <p>
            {currentDay.mode !== "normal" && data.recorded.length
              ? currentDay.message + " 今天不提出加量。"
              : !data.machines.length
                ? "尚无可比较的器械正式组，暂无加量依据。"
                : "目前缺少足够的加量依据。需核对同一台器械、同一设置的正式组、相邻配重档差与恢复反馈。"}
          </p>
        )}
      </section>
    </>
  );
}

function ReviewForm({
  plan,
  review,
  run,
  done,
}: {
  plan: TrainingPlan;
  review?: CycleReview;
  run: Run;
  done: () => void;
}) {
  const [input, setInput] = useState<CycleReviewInput>(() =>
    review
      ? {
          progress: review.progress,
          frequency: review.frequency,
          adjustment: review.adjustment,
        }
      : { progress: null, frequency: null, adjustment: "" },
  );
  const [base] = useState(review?.revision ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const saved = await run({
        type: "saveCycleReview",
        planId: plan.id,
        review: input,
        expectedRevision: base,
      });
      if (saved) done();
      else setError("这次没有保存。请核对页面提示后重试。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "回顾未保存，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="formstack insight-review-form" onSubmit={save}>
      <label>
        相比周期开始时，你更接近这个目标了吗？
        <select
          value={input.progress ?? ""}
          onChange={(e) =>
            setInput({
              ...input,
              progress:
                (e.target.value as CycleReviewInput["progress"]) || null,
            })
          }
        >
          <option value="">待填写</option>
          {Object.entries(goalProgress).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        原定的训练频次适合你吗？
        <select
          value={input.frequency ?? ""}
          onChange={(e) =>
            setInput({
              ...input,
              frequency:
                (e.target.value as CycleReviewInput["frequency"]) || null,
            })
          }
        >
          <option value="">待填写</option>
          {Object.entries(frequencyFit).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        下个周期最想调整的一件事（选填）
        <textarea
          rows={2}
          maxLength={240}
          value={input.adjustment}
          onChange={(e) => setInput({ ...input, adjustment: e.target.value })}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="buttonrow">
        <button
          className="primary"
          disabled={
            busy ||
            (!input.progress && !input.frequency && !input.adjustment.trim())
          }
        >
          保存回顾
        </button>
        <button className="secondary" type="button" onClick={done}>
          取消
        </button>
      </div>
    </form>
  );
}

function Reviews({
  state,
  day,
  run,
}: Pick<ProfileInsightsProps, "state" | "day" | "run">) {
  const plans = reviewPlans(state);
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState(false);
  const plan =
    plans.find((p) => p.id === selected) ??
    plans.find((p) => p.endDate <= day && !state.cycleReviews?.[p.id]) ??
    plans[0];
  const review = plan && state.cycleReviews?.[plan.id];
  return (
    <section className="paper insight-section">
      <h2>周期回顾</h2>
      {!plan ? (
        <p>确认训练计划后，这里会保留当时的目标和频次。</p>
      ) : (
        <>
          {plans.length > 1 && (
            <label className="insight-plan-switch">
              选择训练周期
              <select
                value={plan.id}
                onChange={(e) => {
                  setEditing(false);
                  setSelected(e.target.value);
                }}
              >
                {plans.map((p, i) => (
                  <option key={p.id} value={p.id}>
                    {p.startDate} 至 {p.endDate} · {p.goal}
                    {plans.some(
                      (other) =>
                        other.id !== p.id &&
                        other.startDate === p.startDate &&
                        other.endDate === p.endDate &&
                        other.goal === p.goal,
                    )
                      ? " · 版本 " + (plans.length - i)
                      : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p>
            {plan.startDate} 至 {plan.endDate} · 原定每周 {plan.frequency}{" "}
            个时段
          </p>
          <p className="insight-goal">
            当时的目标 · <strong>{plan.goal}</strong>
          </p>
          {plan.input.goalStatement &&
            plan.input.goalStatement !== plan.goal && (
              <p>你当时写下「{plan.input.goalStatement}」</p>
            )}
          {plan.input.goalDate && (
            <p className="insight-caption">
              当时写下的目标日期为 {plan.input.goalDate}。
            </p>
          )}
          {day < plan.endDate ? (
            <p className="insight-caption">
              {shortDate(plan.endDate)}起可以记录这一周期的感受。
            </p>
          ) : editing ? (
            <ReviewForm
              key={plan.id}
              plan={plan}
              review={review}
              run={run}
              done={() => setEditing(false)}
            />
          ) : (
            <>
              {review && (
                <>
                  <p className="insight-caption">{review.day} 本人填写</p>
                  <dl className="insight-facts">
                    <div>
                      <dt>接近目标了吗</dt>
                      <dd>
                        {review.progress
                          ? goalProgress[review.progress]
                          : "待填写"}
                      </dd>
                    </div>
                    <div>
                      <dt>频次合适吗</dt>
                      <dd>
                        {review.frequency
                          ? frequencyFit[review.frequency]
                          : "待填写"}
                      </dd>
                    </div>
                    <div>
                      <dt>下次想调整</dt>
                      <dd>{review.adjustment || "待填写"}</dd>
                    </div>
                  </dl>
                </>
              )}
              <button
                className="smallbtn"
                type="button"
                onClick={() => {
                  setSelected(plan.id);
                  setEditing(true);
                }}
              >
                {review ? "修改周期回顾" : "填写周期回顾"}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}

export function ProfileInsights({
  state,
  day,
  run,
  onOpenSession,
  section = "all",
}: ProfileInsightsProps) {
  return (
    <div className="profile-insights">
      {section !== "review" && (
        <Signals state={state} day={day} open={onOpenSession} />
      )}
      {section !== "profile" && <Reviews state={state} day={day} run={run} />}
    </div>
  );
}
