import { useState } from "react";
import { RestClock, FeelInput } from "./SessionInputs";
import { PlannedSession } from "./PlannedSession";
import { exerciseSessions } from "./blockEvidence";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Dumbbell,
  Footprints,
  OctagonPause,
  TriangleAlert,
} from "lucide-react";
import type { Session, CoachState } from "./coach";
import {
  getNextStep,
  preferencesFor,
  stationReadiness,
  walkWarmupTarget,
  proposals,
} from "./coach";
import { activities } from "./knowledge";
import { feedback, phases, uniqueId, type Run } from "./common";

export function ScopeCheck({
  begin,
  adjust,
  returning = false,
}: {
  begin: () => void;
  adjust: () => void;
  returning?: boolean;
}) {
  const [fit, setFit] = useState(false);
  return (
    <div className="formstack">
      <p className="lead">
        请按今天的身体状态决定是否开始。训练中可以随时休息或收尾。
      </p>
      <div className="notice">
        <TriangleAlert size={19} />
        <div>
          <b>
            {returning
              ? "上次因身体不适暂停，今天恢复了吗？"
              : "开始前，先确认身体状态"}
          </b>
          <p>
            这节体验课适合能自主活动的成年人。若有新发疼痛、正在生病、术后恢复或有活动限制，请先暂停，向合适的专业人员确认。
          </p>
        </div>
      </div>
      <label className="checkrow">
        <input
          type="checkbox"
          checked={fit}
          onChange={(e) => setFit(e.target.checked)}
        />
        我已成年，目前状态适合轻量活动，也没有尚未确认的活动限制。
      </label>
      <button className="primary" disabled={!fit} onClick={begin}>
        开始训练 <ArrowRight size={17} />
      </button>
      <button className="textbtn" onClick={adjust}>
        今天需要调整
      </button>
    </div>
  );
}

export interface SessionViewProps {
  session: Session;
  state: CoachState;
  run: Run;
  done: (summary?: string) => void;
}

export function SessionView(props: SessionViewProps) {
  if (props.session.executionVersion === 3)
    return <PlannedSession key={props.session.id} {...props} />;
  // 旧计划与旧备份回放的会话没有 executionVersion，必须沿用原事件格式续练。
  return <LegacySessionView key={props.session.id} {...props} />;
}

/** 仅供未版本化的历史会话使用。新课的跟练功能统一放在 PlannedSession。 */
function LegacySessionView({
  session,
  state,
  run,
  done,
}: {
  session: Session;
  state: CoachState;
  run: Run;
  done: () => void;
}) {
  const [machine, setMachine] = useState(false),
    [site, setSite] = useState(""),
    [setting, setSetting] = useState(""),
    [unit, setUnit] = useState<"kg" | "lb" | "level">("kg"),
    [confirm, setConfirm] = useState(false),
    [increment, setIncrement] = useState("");
  const [phase, setPhase] = useState<"trial" | "warmup" | "work">(() =>
      session.sets.length && getNextStep(session, state).phase === "work"
        ? "work"
        : "trial",
    ),
    [amount, setAmount] = useState(""),
    [weight, setWeight] = useState(""),
    [feel, setFeel] = useState<keyof typeof feedback | null>(null);
  const [pending, setPending] = useState(false),
    [stop, setStop] = useState(false);
  const next = getNextStep(session, state);
  const station = session.station;
  const activity = activities["chest-press"];
  const walking = station?.exerciseId === "walk";
  const scheduled = session.plannedDay;
  const scheduledWarmup = scheduled?.items.find(
    (item) => item.kind === "warmup",
  );
  const scheduledTrial = scheduled?.items.find((item) => item.kind === "trial");
  const scheduledWork = scheduled?.items.find((item) => item.kind === "work");
  const allowMachine =
    !scheduled ||
    scheduled.items.some((item) => item.exerciseId === "chest-press");
  const allowWarmup = !scheduled || !!scheduledWarmup;
  const warmupTarget = walkWarmupTarget(session, state);
  const [actualMinutes, setActualMinutes] = useState("");
  const recent = session.sets.at(-1);
  const restSeconds =
    recent?.phase === "work"
      ? scheduledWork?.restSeconds
      : scheduledTrial?.restSeconds;
  const rest = recent ? Date.parse(recent.at) + (restSeconds ?? 60) * 1000 : 0;
  const sameMachine = (a: Session["station"]) =>
    !!a &&
    !!station &&
    a.exerciseId === station.exerciseId &&
    a.id === station.id &&
    a.setting === station.setting &&
    a.unit === station.unit;
  const history = state.sessions.flatMap(exerciseSessions);
  const accepted = proposals(state, session.day).find(
    (p) =>
      p.status === "accepted" &&
      p.exerciseId === station?.exerciseId &&
      p.stationId === station?.id &&
      history.some((s) => s.id === p.sessionIds[1] && sameMachine(s.station)),
  );
  const previous = [...history]
    .reverse()
    .find((s) => s.id !== session.id && sameMachine(s.station) && s.sets.length)
    ?.sets.at(-1);
  const walkReady = stationReadiness(state, "walk", session.day),
    pressReady = stationReadiness(state, "chest-press", session.day);
  const prefer = preferencesFor(state, session.day);
  const skipWalk = prefer.some(
    (p) =>
      p.exerciseId === "walk" && (p.choice === "today" || p.choice === "less"),
  );
  const skipMachine = prefer.some(
    (p) =>
      p.exerciseId === "chest-press" &&
      (p.choice === "today" || p.choice === "less"),
  );
  async function saveStation() {
    if (pending) return;
    setPending(true);
    const chosen = {
      id: "machine-" + site.trim().toLowerCase(),
      label: site.trim(),
      exerciseId: "chest-press",
      kind: "machine" as const,
      setting: setting.trim(),
      unit,
      direction: "resistance" as const,
      ...(Number(increment) > 0 ? { increment: Number(increment) } : {}),
    };
    await run({ type: "station", sessionId: session.id, station: chosen });
    setPending(false);
  }
  async function completeWarmup(minutes: number) {
    if (pending) return;
    setPending(true);
    await run({ type: "completeWalkWarmup", sessionId: session.id, minutes });
    setPending(false);
  }
  async function record() {
    if (pending || !feel || !amount || !weight.trim()) return;
    setPending(true);
    const saved = await run({
      type: "set",
      sessionId: session.id,
      setId: uniqueId(),
      expectedStationId: station!.id,
      phase,
      reps: Number(amount),
      load: Number(weight),
      feel,
      pain: "none",
    });
    if (saved) {
      setAmount("");
      setWeight("");
      setFeel(null);
      const updated = saved.sessions.find((s) => s.id === session.id)!;
      setPhase(getNextStep(updated, saved).phase === "work" ? "work" : "trial");
    }
    setPending(false);
  }
  async function finish(activityOnly = false) {
    if (pending) return;
    setPending(true);
    if (
      await run({
        type: "finish",
        sessionId: session.id,
        ...(activityOnly ? { activityOnly: true } : {}),
      })
    )
      done();
    setPending(false);
  }
  async function stopFor(pain: "local" | "urgent") {
    if (pending) return;
    setPending(true);
    if (await run({ type: "stop", sessionId: session.id, pain })) done();
    setPending(false);
  }
  const partialLog = allowMachine && (
    <details className="partial-log">
      <summary>练过了，但没记清器械或重量</summary>
      <p>这次练习可以回访。缺少明细的练习只记到馆，不作为加重依据。</p>
      <button
        className="smallbtn"
        disabled={pending}
        onClick={() => finish(true)}
      >
        记录练过并收尾
      </button>
    </details>
  );
  if (stop)
    return (
      <div className="formstack">
        <div className="notice warn">
          <OctagonPause />
          <div>
            <b>先停下，必要时请现场人员帮忙。</b>
            <p>
              出现胸部压迫、异常明显气短或快要晕倒，请立即向现场人员求助并联系当地急救。已记录的训练会保留。
            </p>
          </div>
        </div>
        <button className="secondary" onClick={() => stopFor("local")}>
          有局部疼痛，停止这次训练
        </button>
        <button className="danger" onClick={() => stopFor("urgent")}>
          出现紧急不适，停止并求助
        </button>
        <button className="textbtn" onClick={() => setStop(false)}>
          返回训练
        </button>
      </div>
    );
  if (walking && session.sets.length) {
    const minutes = session.sets.reduce(
      (sum, set) => sum + (set.minutes ?? 0),
      0,
    );
    return (
      <div className="formstack">
        <div className="savedline">
          <Check size={17} />
          已记录步行 {Number(minutes.toFixed(1))} 分钟
        </div>
        <button className="primary" disabled={pending} onClick={() => finish()}>
          结束本次训练
        </button>
        <button className="dangertext" onClick={() => setStop(true)}>
          疼痛或不舒服
        </button>
      </div>
    );
  }
  if (!station || walking)
    return (
      <div className="formstack">
        {scheduled && allowMachine && (
          <p className="lead">
            {scheduled.title} · 预计{" "}
            {Math.min(
              scheduled.minutes,
              session.budgetMinutes ?? scheduled.minutes,
            )}{" "}
            分钟
          </p>
        )}
        {!machine ? (
          <>
            {session.walkWarmupMinutes ? (
              <div className="savedline">
                <Check size={17} />
                已记录步行热身 {session.walkWarmupMinutes} 分钟
              </div>
            ) : !allowWarmup ? null : walkReady.canUse ? (
              !skipWalk ? (
                <>
                  <div className="choice-summary">
                    <Footprints />
                    <h3>轻松走 {warmupTarget} 分钟热身</h3>
                  </div>
                  <button
                    className="primary"
                    onClick={() => completeWarmup(warmupTarget)}
                    disabled={pending}
                  >
                    已走完 {warmupTarget} 分钟 <Check size={16} />
                  </button>
                  <details>
                    <summary>提前结束热身</summary>
                    <form
                      className="fields"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void completeWarmup(Number(actualMinutes));
                      }}
                    >
                      <label>
                        实际分钟
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0.1"
                          max={warmupTarget}
                          step="0.1"
                          required
                          value={actualMinutes}
                          onChange={(e) => setActualMinutes(e.target.value)}
                        />
                      </label>
                      <button
                        className="smallbtn"
                        disabled={pending || !actualMinutes}
                      >
                        保存时长
                      </button>
                    </form>
                  </details>
                </>
              ) : (
                <details>
                  <summary>已按你的选择收起热身</summary>
                  <button
                    className="textbtn"
                    disabled={pending}
                    onClick={() => completeWarmup(warmupTarget)}
                  >
                    我已轻松走完 {warmupTarget} 分钟
                  </button>
                </details>
              )
            ) : (
              <p className="softnote">{walkReady.message}</p>
            )}
            {allowMachine && !skipMachine && pressReady.canUse && (
              <button
                className={allowWarmup ? "secondary" : "primary"}
                onClick={() => setMachine(true)}
              >
                <Dumbbell size={17} />{" "}
                {session.walkWarmupMinutes
                  ? "继续器械训练"
                  : allowWarmup
                    ? "直接练器械"
                    : "核对推胸机"}
              </button>
            )}
            {allowMachine && !pressReady.canUse && (
              <p className="softnote">{pressReady.message}</p>
            )}
            {allowMachine && skipMachine && pressReady.canUse && (
              <details>
                <summary>其他可选方式</summary>
                <button className="textbtn" onClick={() => setMachine(true)}>
                  这次主动选择推胸机
                </button>
              </details>
            )}
          </>
        ) : (
          <>
            <div className="choice-summary">
              <Dumbbell />
              <div>
                <h3>确认配重式坐姿推胸机</h3>
                <p>
                  对照机身上的 Chest Press
                  或“推胸”字样。认不出或不会调时，可以询问现场人员。
                </p>
              </div>
            </div>
            <label>
              场馆和机器标识
              <input
                placeholder="例如：楼下健身房 · 推胸 03"
                maxLength={65}
                value={site}
                onChange={(e) => setSite(e.target.value)}
              />
            </label>
            <div className="fields">
              <label>
                本机设置
                <input
                  placeholder="例如：座椅 3 档"
                  maxLength={65}
                  value={setting}
                  onChange={(e) => setSetting(e.target.value)}
                />
              </label>
              <label>
                配重单位
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as typeof unit)}
                >
                  <option value="kg">公斤 kg</option>
                  <option value="lb">磅 lb</option>
                  <option value="level">档位</option>
                </select>
              </label>
            </div>
            <details>
              <summary>选填：记录相邻配重档差，用于以后比较</summary>
              <label>
                本机同单位下，相邻两档相差多少？
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  placeholder="看不准就留空"
                  value={increment}
                  onChange={(e) => setIncrement(e.target.value)}
                />
              </label>
            </details>
            <label className="checkrow">
              <input
                type="checkbox"
                checked={confirm}
                onChange={(e) => setConfirm(e.target.checked)}
              />
              我已在现场核对器械，知道怎样调整、停止和安全离开。
            </label>
            <button
              className="primary"
              disabled={!site.trim() || !setting.trim() || !confirm || pending}
              onClick={saveStation}
            >
              确认这台器械 <Check size={16} />
            </button>
            <button className="secondary" onClick={() => setMachine(false)}>
              {session.walkWarmupMinutes || !allowWarmup
                ? "返回"
                : "换成步行热身"}
            </button>
          </>
        )}
        <button
          className={
            session.walkWarmupMinutes && !allowMachine ? "primary" : "textbtn"
          }
          disabled={pending}
          onClick={() => finish()}
        >
          结束本次训练
        </button>
        {partialLog}
        <button className="dangertext" onClick={() => setStop(true)}>
          疼痛或不舒服
        </button>
      </div>
    );
  return (
    <div className="formstack">
      <div className="choice-summary">
        <Dumbbell />
        <div>
          <h3>{activity.name}</h3>
          <p>
            {station.label} · {station.setting}
          </p>
        </div>
      </div>
      <p>{activity.intro}</p>
      <details className="explain" open={!session.sets.length}>
        <summary>
          怎么做 <ChevronDown size={16} />
        </summary>
        <ol>
          {activity.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </details>
      {recent && (
        <div className="savedline">
          <Check size={16} />
          已保存{phases[recent.phase]} · {recent.reps} 次。
          {recent.phase === "trial" ? "试做已完成，可以收尾。" : ""}
        </div>
      )}
      {rest > 0 && <RestClock until={rest} />}
      <div className="softnote">
        <b>{next.title}</b>
        <p>{next.message}</p>
        {scheduledWork && (
          <p>
            本次正式组已记{" "}
            {session.sets.filter((set) => set.phase === "work").length} /{" "}
            {session.workGoal} 组。
          </p>
        )}
        {next.targetReps && (
          <p>本组参考：{next.targetReps.join("–")} 次，按感受停止。</p>
        )}
        {previous && (
          <p>
            上次实际：
            {previous.reps} 次 · {previous.load} {unitLabel(station.unit)}
          </p>
        )}
        {!previous && <p>上次实际：暂无可比记录</p>}
        {accepted && (
          <p>
            已采纳本机建议：{accepted.to} {unitLabel(accepted.unit)}
            ，实际设置仍须现场确认。
          </p>
        )}
      </div>
      {next.phase !== "finish" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void record();
          }}
          className="formstack"
        >
          <fieldset>
            <legend>这次记录</legend>
            <div className="chips">
              {(Object.keys(phases) as (keyof typeof phases)[])
                .filter(
                  (k) =>
                    !scheduled ||
                    (k === "trial"
                      ? !!scheduledTrial
                      : k === "work" &&
                        !!scheduledWork &&
                        next.phase === "work"),
                )
                .map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={phase === k ? "selected" : ""}
                    aria-pressed={phase === k}
                    onClick={() => setPhase(k)}
                  >
                    {phases[k]}
                  </button>
                ))}
            </div>
          </fieldset>
          <div className="fields">
            <label>
              实际完成次数
              <input
                required
                type="number"
                inputMode="numeric"
                min="1"
                max="150"
                step="1"
                value={amount}
                placeholder="填实际值"
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label>
              实际负荷（{unitLabel(station.unit)}）
              <input
                required
                type="number"
                inputMode="decimal"
                min="0.01"
                max="1000"
                step="any"
                placeholder="看本机标识"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
            </label>
          </div>
          <FeelInput title="这组感觉如何？" value={feel} onChange={setFeel} />
          <button className="primary" disabled={!feel || pending}>
            保存实绩 <Check size={16} />
          </button>
        </form>
      )}
      <div className="buttonrow">
        <button
          className="secondary"
          disabled={pending}
          onClick={() => finish()}
        >
          结束本次训练
        </button>
        <button className="dangertext" onClick={() => setStop(true)}>
          疼痛或不舒服
        </button>
      </div>
      {partialLog}
    </div>
  );
}
export function unitLabel(u: string) {
  return (
    (
      { kg: "kg", lb: "lb", level: "档", none: "徒手" } as Record<
        string,
        string
      >
    )[u] ?? u
  );
}
