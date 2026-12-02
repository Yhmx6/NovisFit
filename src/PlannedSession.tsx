import {
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import { Check, OctagonPause } from "lucide-react";
import {
  activities,
  equipmentCatalog,
  sources,
  timedActivityLabel,
  type ActivityId,
} from "./knowledge";
import {
  getNextStep,
  sameStationSetup,
  stationReadiness,
  walkWarmupTarget,
  proposals,
  type CoachCommand,
  type Feel,
  type Session,
  type Station,
  type Unit,
} from "./coach";
import {
  activeSessionBlock,
  currentBlockSets,
  currentStationSets,
  mainExercise,
} from "./sessionRules";
import { exerciseSessions } from "./blockEvidence";
import { blockProgressSummary, nextPendingBlockIndex } from "./multiExercise";
import { SessionBlockQueue, SessionBlockSummary } from "./SessionBlockQueue";
import { nextSetGuidance } from "./setPreparation";
import type { SetStability, SetTuningProposal } from "./setTuning";
import { restCompanion } from "./restCompanion";
import { readCompanionStyle } from "./restPreferences";
import { sessionEquipmentOptions } from "./planning";
import { postureCuesFor } from "./intakePreferences";
import { feedback, phases, uniqueId } from "./common";
import type { SessionViewProps } from "./SessionView";
import { RestClock, FeelInput } from "./SessionInputs";
import { EquipmentVisual } from "./EquipmentVisual";
import "./planned-session.css";

function QuickFill({
  label,
  values,
  onChoose,
}: {
  label: string;
  values: string[];
  onChoose: (value: string) => void;
}) {
  return (
    <div className="station-shortcuts" role="group" aria-label={label}>
      {values.map((value) => (
        <button key={value} type="button" onClick={() => onChoose(value)}>
          {value}
        </button>
      ))}
    </div>
  );
}

function EquipmentCheck({
  activityId,
  recentStation,
  onConfirm,
  pending,
}: {
  activityId: ActivityId;
  recentStation?: Station;
  onConfirm: (station: Station) => void;
  pending: boolean;
}) {
  const card = activities[activityId],
    equipment = equipmentCatalog[card.equipmentId];
  const isMachine = card.loading === "selectorized",
    isFree = card.loading === "freeweight";
  const isTreadmill = activityId === "treadmill-walk";
  const cardioMachine = isTreadmill || activityId === "recumbent-bike";
  const [confirmed, setConfirmed] = useState(false);
  const [location, setLocation] = useState("");
  const [setting, setSetting] = useState("");
  const locationChoices = [
    ...new Set([
      ...(recentStation?.label && recentStation.label.length <= 65
        ? [recentStation.label]
        : []),
      ...[1, 2].map((n) => `本馆 · ${n} 号${isFree ? "架" : "机"}`),
    ]),
  ];
  const settingChoices = [
    ...new Set([
      ...(recentStation?.label === location &&
      recentStation.setting &&
      recentStation.setting.length <= 65
        ? [recentStation.setting]
        : []),
      "座椅 1 档",
      "座椅 2 档",
    ]),
  ];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || pending) return;
    const data = new FormData(event.currentTarget);
    const location = String(data.get("location") ?? "").trim();
    const setting = String(data.get("setting") ?? "").trim();
    if (
      (isMachine && (!location || !setting)) ||
      ((isFree || cardioMachine) && !location)
    )
      return;
    const reproducible = location && (!cardioMachine || setting);
    const station: Station = {
      id:
        activityId + "-" + (reproducible ? location.toLowerCase() : uniqueId()),
      label: location || equipment.name,
      exerciseId: activityId,
      kind: isMachine
        ? "machine"
        : isFree
          ? "freeweight"
          : card.kind === "time"
            ? "cardio"
            : "bodyweight",
      setting: isMachine || cardioMachine ? setting : isFree ? "每只哑铃" : "",
      unit: (data.get("unit") ?? "none") as Unit,
      ...(isMachine || isFree ? { direction: "resistance" as const } : {}),
    };
    const increment = Number(data.get("increment"));
    if (isMachine && increment > 0) station.increment = increment;
    onConfirm(station);
  }
  return (
    <form className="formstack" onSubmit={submit}>
      <h3>确认{equipment.name}</h3>
      <EquipmentVisual id={card.equipmentId} />
      <ul className="steptext">
        {equipment.clues.map((clue) => (
          <li key={clue}>{clue}</li>
        ))}
      </ul>
      {(isMachine || isFree || cardioMachine) && (
        <div className="station-field">
          <label>
            {isFree ? "场馆或哑铃架标识" : "场馆和本机标识"}
            <input
              name="location"
              required
              maxLength={65}
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              placeholder={
                isFree ? "例如：楼下健身房 · A 架" : "例如：楼下健身房 · 03 号"
              }
            />
          </label>
          <QuickFill
            label="快捷填写场馆标识"
            values={locationChoices}
            onChoose={setLocation}
          />
          <small>给同一台器材用同一个名字，换机时请选用不同的标识。</small>
        </div>
      )}
      {isMachine && (
        <div className="station-field">
          <label>
            本机设置
            <input
              name="setting"
              required
              maxLength={65}
              value={setting}
              onChange={(event) => setSetting(event.target.value)}
              placeholder="例如：座椅 3 档；照抄本机设置"
            />
          </label>
          <QuickFill
            label="快捷填写本机设置"
            values={settingChoices}
            onChoose={setSetting}
          />
          <small>按眼前机器的实际刻度点选或填写。</small>
        </div>
      )}
      {cardioMachine && (
        <label>
          {isTreadmill
            ? "本机速度和坡度（选填）"
            : "本车座位和阻力设置（选填）"}
          <input
            name="setting"
            maxLength={65}
            placeholder="按实际标识填写；不确定可留空"
          />
        </label>
      )}
      {!isMachine && !isFree && !cardioMachine && (
        <details>
          <summary>为常用场地留个名字（选填）</summary>
          <label>
            场地标识
            <input
              name="location"
              maxLength={65}
              placeholder="例如：楼下的平地步道"
            />
          </label>
        </details>
      )}
      {(isMachine || isFree) && (
        <label>
          {isFree ? "单只哑铃标注的单位" : "本机负荷单位"}
          <select name="unit" required defaultValue="">
            <option value="" disabled>
              按现场标识选择
            </option>
            <option value="kg">公斤 kg</option>
            <option value="lb">磅 lb</option>
            {isMachine && <option value="level">档位</option>}
          </select>
        </label>
      )}
      {isMachine && (
        <details>
          <summary>记录本机的相邻档差（选填）</summary>
          <label>
            相邻两档相差多少
            <input
              type="number"
              name="increment"
              min="0.01"
              max="1000"
              step="any"
              placeholder="数字和单位不清楚就留空"
            />
          </label>
        </details>
      )}
      <label className="checkrow">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        {equipment.requiresSetup
          ? "我已核对这台器械，知道如何调节、停止和安全离开。"
          : "我已核对眼前的场地或器材，可以安全完成这个动作。"}
      </label>
      <button className="primary" disabled={pending || !confirmed}>
        确认并查看动作
      </button>
    </form>
  );
}

const controlChoices: Record<SetStability, string> = {
  steady: "很稳",
  shaky: "有点晃",
  unsure: "说不准",
};

function suggestedTargets(proposal: SetTuningProposal, unit: Unit) {
  const parts: string[] = [];
  if (proposal.suggestedLoad !== undefined)
    parts.push(proposal.suggestedLoad + " " + (unit === "level" ? "档" : unit));
  if (proposal.suggestedReps !== undefined)
    parts.push(proposal.suggestedReps + " 次");
  return parts.join(" · ");
}

function TuningCard({
  proposal,
  targets,
  decision,
  pending,
  onChoose,
  acceptRef,
}: {
  proposal: SetTuningProposal;
  targets: string;
  decision?: "accept" | "keep";
  pending: boolean;
  onChoose: (decision: "accept" | "keep") => void;
  acceptRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <section className="set-tuning" aria-label="NovisFit 下组微调建议">
      <p className="tuning-label">NovisFit 下组微调建议</p>
      {decision === "keep" ? (
        <p role="status">下组保留原目标。</p>
      ) : (
        <>
          <h4>{proposal.headline}</h4>
          <p>{proposal.reason}</p>
          {(targets || proposal.extraRestSeconds) && (
            <p className="tuning-target">
              {targets && "建议目标　" + targets}
              {proposal.extraRestSeconds &&
                "额外休息　" + proposal.extraRestSeconds + " 秒"}
            </p>
          )}
          {decision === "accept" ? (
            <p role="status">已采用。做完后请按实际情况记录。</p>
          ) : (
            <div className="tuning-actions">
              <button
                ref={acceptRef}
                type="button"
                className="primary"
                disabled={pending}
                onClick={() => onChoose("accept")}
              >
                采用建议
              </button>
              <button
                type="button"
                className="secondary"
                disabled={pending}
                onClick={() => onChoose("keep")}
              >
                保持原目标
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ActualSetForm({
  session,
  save,
  pending,
  adopted,
  amountRef,
}: {
  session: Session;
  pending: boolean;
  save: (cmd: CoachCommand) => Promise<boolean>;
  adopted?: SetTuningProposal;
  amountRef: RefObject<HTMLInputElement | null>;
}) {
  const [feel, setFeel] = useState<Feel | null>(null);
  const [stability, setStability] = useState<SetStability>();
  const [loadUnknown, setUnknown] = useState(false);
  const loadRef = useRef<HTMLInputElement>(null);
  const suggestedReps = adopted?.suggestedReps;
  const suggestedLoad = adopted?.suggestedLoad;
  const previousTarget = useRef<{ reps?: number; load?: number }>({});
  // 仅在采用时填入数值，休息计时或切换风格不会覆盖之后的手输。
  useLayoutEffect(() => {
    const amount = amountRef.current,
      load = loadRef.current;
    if (amount && suggestedReps !== undefined)
      amount.value = String(suggestedReps);
    else if (amount?.value === String(previousTarget.current.reps))
      amount.value = "";
    if (load) {
      if (suggestedLoad !== undefined) {
        setUnknown(false);
        load.value = String(suggestedLoad);
      } else if (load.value === String(previousTarget.current.load))
        load.value = "";
    }
    previousTarget.current = { reps: suggestedReps, load: suggestedLoad };
  }, [amountRef, suggestedReps, suggestedLoad]);
  const station = session.station!;
  const card = activities[mainExercise(session)!];
  const timedLabel = timedActivityLabel(station.exerciseId);
  const next = getNextStep(session);
  const timed = card.kind === "time",
    weighted = station.unit !== "none";
  const workSets = currentBlockSets(session).filter(
    (set) => set.phase === "work",
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!feel || pending || (next.phase !== "work" && next.phase !== "trial"))
      return;
    const data = new FormData(event.currentTarget);
    await save({
      type: "set",
      sessionId: session.id,
      setId: uniqueId(),
      expectedStationId: station.id,
      expectedRevision: session.revision,
      phase: next.phase,
      feel,
      ...(!timed && stability ? { stability } : {}),
      pain: "none",
      reps: timed ? 0 : Number(data.get("amount")),
      load: weighted && !loadUnknown ? Number(data.get("load")) : null,
      ...(weighted && loadUnknown ? { loadUnknown: true } : {}),
      ...(timed ? { minutes: Number(data.get("amount")) } : {}),
    });
  }
  return (
    <form className="formstack actual-set-form" onSubmit={submit}>
      <h3>
        {timed
          ? "记录这次" + timedLabel
          : next.phase === "trial"
            ? "记录教学试做"
            : "记录第 " + (workSets.length + 1) + " 组正式练习"}
      </h3>
      <p>{next.message}</p>
      {next.targetReps && (
        <p className="muted">
          本组参考 {next.targetReps.join("–")} 次，以实际完成为准。
        </p>
      )}
      {timed && (
        <p className="muted">
          本次参考 {next.targetMinutes} 分钟，可提前结束。
        </p>
      )}
      <label>
        {timed ? "实际" + timedLabel + "分钟" : "实际完成次数"}
        <input
          type="number"
          name="amount"
          ref={amountRef}
          required
          min={timed ? "0.1" : "1"}
          max={timed ? 1440 : 1000}
          step={timed ? "any" : "1"}
          inputMode={timed ? "decimal" : "numeric"}
          placeholder="填实际值"
        />
      </label>
      {weighted && (
        <>
          <label>
            {card.loading === "freeweight"
              ? "单只哑铃实际重量"
              : "本机实际负荷"}
            （{station.unit === "level" ? "档" : station.unit}）
            <input
              type="number"
              name="load"
              ref={loadRef}
              required={!loadUnknown}
              disabled={loadUnknown}
              min="0.01"
              max="10000"
              step="any"
              inputMode="decimal"
            />
          </label>
          <label className="checkrow">
            <input
              type="checkbox"
              checked={loadUnknown}
              onChange={(e) => setUnknown(e.target.checked)}
            />
            当时没有看清重量，只记次数
          </label>
        </>
      )}
      <FeelInput
        title={timed ? timedLabel + "后感觉怎样？" : "这组感觉怎样？"}
        value={feel}
        onChange={setFeel}
      />
      {!timed && (
        <fieldset aria-label="动作控制度">
          <legend>
            动作控制度 <small className="muted">选填</small>
          </legend>
          <div className="chips">
            {(Object.keys(controlChoices) as SetStability[]).map((choice) => (
              <button
                key={choice}
                type="button"
                aria-pressed={stability === choice}
                className={stability === choice ? "selected" : ""}
                onClick={() =>
                  setStability(stability === choice ? undefined : choice)
                }
              >
                {controlChoices[choice]}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <button className="primary" disabled={!feel || pending}>
        保存实绩
      </button>
    </form>
  );
}

export function PlannedSession(props: SessionViewProps) {
  const { session } = props;
  const block = activeSessionBlock(session);
  const view =
    block && blockProgressSummary(session).pending > 0 ? block.id : undefined;
  const container = useRef<HTMLDivElement>(null);
  const previous = useRef(view);
  useLayoutEffect(() => {
    if (previous.current !== view) {
      container.current?.querySelector<HTMLElement>("section h3")?.focus();
      previous.current = view;
    }
  }, [view]);
  return session.blocks && session.blocks.length >= 2 ? (
    <div ref={container}>
      <SessionExercise key={view ?? "summary"} {...props} />
    </div>
  ) : (
    <SessionExercise {...props} />
  );
}

function SessionExercise({ session, state, run, done }: SessionViewProps) {
  const [pending, setPending] = useState(false);
  const [showStop, setStop] = useState(false);
  const [showReplace, setReplace] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [replacement, setReplacement] = useState<ActivityId | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const acceptRef = useRef<HTMLButtonElement>(null);
  const formGuideRef = useRef<HTMLDetailsElement>(null);
  const breakRef = useRef<HTMLDivElement>(null);
  const id = mainExercise(session),
    card = id ? activities[id] : null;
  const warmup = walkWarmupTarget(session, state);
  const station = session.station;
  const blocks =
    session.blocks && session.blocks.length >= 2 ? session.blocks : undefined;
  const currentIndex = session.activeBlockIndex ?? 0;
  const block = blocks?.[currentIndex];
  const nextIndex = blocks
    ? nextPendingBlockIndex(blocks, session.blockStatuses ?? {}, currentIndex)
    : -1;
  const nextBlock =
    nextIndex !== currentIndex ? blocks?.[nextIndex] : undefined;
  const queueDone = !!blocks && blockProgressSummary(session).pending === 0;
  const recentStation =
    [...state.sessions]
      .reverse()
      .filter((previous) => previous.day <= session.day)
      .flatMap((previous) => [
        previous.station,
        ...Object.values(previous.blockStations ?? {}).reverse(),
      ])
      .find((recorded) => recorded?.exerciseId === id) ?? undefined;
  const next = getNextStep(session, state);
  const readiness = id ? stationReadiness(state, id, session.day) : null;
  const confirmedProfile = state.plan?.input ?? state.profile;
  const postureCues = id
    ? postureCuesFor(confirmedProfile?.postureConcerns, id)
    : [];
  const last = currentStationSets(session).at(-1);
  const guidance = nextSetGuidance(session);
  const preparation =
    guidance?.last.id === session.nextSetPreparation?.setId
      ? session.nextSetPreparation
      : undefined;
  const adopted =
    preparation?.decision === "accept" ? guidance?.proposal : undefined;
  const restUntil = guidance
    ? (preparation?.restUntil ??
      Date.parse(guidance.last.at) + guidance.restSeconds * 1000)
    : 0;
  const targets =
    guidance && station
      ? suggestedTargets(guidance.proposal, station.unit)
      : "";
  const waitingForDecision =
    next.phase === "finish" && !!guidance && !preparation?.decision;
  const range = guidance?.next.targetReps;
  const preview = range ? range.join("–") + " 次" : next.title;
  async function prepare(choice: "accept" | "keep" | "extend" | "ready") {
    if (!guidance) return;
    const ok = await save({
      type: "prepareNextSet",
      sessionId: session.id,
      setId: guidance.last.id,
      expectedRevision: session.revision,
      choice,
    });
    if (!ok) return;
    if (choice === "ready") {
      requestAnimationFrame(() =>
        (amountRef.current ?? acceptRef.current)?.focus(),
      );
    } else if (
      choice === "accept" &&
      guidance.proposal.action === "check-form"
    ) {
      requestAnimationFrame(() =>
        formGuideRef.current?.querySelector("summary")?.focus(),
      );
    }
  }
  async function save(cmd: CoachCommand) {
    if (pending) return false;
    setPending(true);
    try {
      const saved = await run(cmd);
      if (!saved) return false;
      if (cmd.type === "set")
        requestAnimationFrame(() => breakRef.current?.focus());
      if (cmd.type === "finish" || cmd.type === "stop") {
        const closed = saved.sessions.find((s) => s.id === session.id);
        const lastSet = closed?.sets.at(-1);
        if (closed?.status === "stopped") done(getNextStep(closed).message);
        else
          done(
            closed && lastSet
              ? restCompanion(readCompanionStyle(), closed, lastSet.id)?.message
              : undefined,
          );
      }
      if (
        cmd.type === "replaceSessionWithWalk" ||
        cmd.type === "replacePlannedActivity"
      ) {
        setReplace(false);
        setReplacement(null);
      }
      if (cmd.type === "confirmExerciseStation") setSwitching(false);
      return true;
    } finally {
      setPending(false);
    }
  }
  const end = () => save({ type: "finish", sessionId: session.id });
  const selectBlock = (blockId: string, reason: "manual" | "occupied") => {
    void save({
      type: "selectSessionBlock",
      sessionId: session.id,
      blockId,
      expectedRevision: session.revision,
      reason,
    });
  };
  const resolveBlock = (type: "completeSessionBlock" | "skipSessionBlock") => {
    if (block)
      void save({
        type,
        sessionId: session.id,
        blockId: block.id,
        expectedRevision: session.revision,
      });
  };
  if (showStop)
    return (
      <div className="formstack">
        <div className="notice warn">
          <OctagonPause />
          <div>
            <h3>先停下，已记实绩会保留</h3>
            <p>{card?.stop ?? activities.walk.stop}</p>
          </div>
        </div>
        <button
          className="danger"
          disabled={pending}
          onClick={() =>
            save({ type: "stop", sessionId: session.id, pain: "urgent" })
          }
        >
          出现紧急不适，停止并求助
        </button>
        <button
          className="secondary"
          disabled={pending}
          onClick={() =>
            save({ type: "stop", sessionId: session.id, pain: "local" })
          }
        >
          有局部疼痛，停止这次训练
        </button>
        <button className="textbtn" onClick={() => setStop(false)}>
          返回练习
        </button>
      </div>
    );
  const currentId =
    id ??
    (session.plannedDay?.items.some((item) => item.kind === "warmup")
      ? "walk"
      : null);
  const choices =
    !blocks && session.planRulesVersion === 4 && !session.sets.length
      ? sessionEquipmentOptions(state, session).filter(
          (choice) => choice.id !== currentId,
        )
      : [];
  if (showReplace && session.planRulesVersion === 4) {
    const selected = choices.find((choice) => choice.id === replacement);
    return (
      <div className="formstack">
        <h3>今天改做哪一项？</h3>
        <p>只调整这堂课。选好后，重新核对眼前的器材和操作方式。</p>
        <fieldset className="replacement-options">
          <legend>本课的其他选择</legend>
          {choices.map((choice) => {
            const activity = activities[choice.id],
              eq = equipmentCatalog[activity.equipmentId];
            const ready = stationReadiness(state, choice.id, session.day);
            return (
              <div className="replacement-option" key={choice.id}>
                <input
                  type="radio"
                  id={"replacement-" + choice.id}
                  name="replacement"
                  checked={replacement === choice.id}
                  disabled={!choice.timeFits || !ready.canUse}
                  onChange={() => setReplacement(choice.id)}
                />
                <EquipmentVisual id={activity.equipmentId} compact />
                <label htmlFor={"replacement-" + choice.id}>
                  <b>{activity.name}</b>
                  <small>
                    {eq.muscles} · {eq.recognitionCue}
                  </small>
                  {!choice.timeFits && <small>今天剩余时间不足。</small>}
                  {!ready.canUse && <small>{ready.message}</small>}
                </label>
              </div>
            );
          })}
        </fieldset>
        <button
          className="primary"
          disabled={pending || !selected?.timeFits}
          onClick={() =>
            replacement &&
            void save({
              type: "replacePlannedActivity",
              sessionId: session.id,
              activityId: replacement,
              confirmed: true,
              expectedRevision: session.revision,
            })
          }
        >
          确认替换，去核对现场
        </button>
        <button
          className="secondary"
          onClick={() => {
            setReplace(false);
            setReplacement(null);
          }}
        >
          保留原练习
        </button>
        <button
          className="dangertext"
          onClick={() => {
            setReplace(false);
            setStop(true);
          }}
        >
          疼痛或不舒服
        </button>
      </div>
    );
  }
  if (showReplace && id)
    return (
      <div className="formstack">
        <h3>只把今天的{card?.name}换成平地步行？</h3>
        <p>确认后还需要核对现场走道。原周期继续保留这项练习。</p>
        <button
          className="primary"
          disabled={pending}
          onClick={() =>
            save({
              type: "replaceSessionWithWalk",
              sessionId: session.id,
              expectedRevision: session.revision,
              confirmed: true,
            })
          }
        >
          同意本次替换，去核对走道
        </button>
        <button className="secondary" onClick={() => setReplace(false)}>
          保留原练习
        </button>
      </div>
    );
  if (queueDone)
    return (
      <div className="formstack">
        <SessionBlockSummary session={session} />
        <button className="primary" disabled={pending} onClick={end}>
          结束本次训练
        </button>
        <button
          className="dangertext session-stop"
          onClick={() => setStop(true)}
        >
          疼痛或不舒服
        </button>
      </div>
    );
  const queue = blocks && (
    <SessionBlockQueue
      session={session}
      pending={pending}
      canSwitch={next.phase !== "finish" && next.phase !== "stopped"}
      onSelect={selectBlock}
    />
  );
  if (switching && id && station)
    return (
      <div className="formstack">
        {queue}
        <p>
          已记录的组保留原机、原单位。换一台后，先用新的设置试做，正式组仍按本课剩余组数。
        </p>
        <EquipmentCheck
          key={id + "-new-station"}
          activityId={id}
          recentStation={recentStation}
          pending={pending}
          onConfirm={(chosen) =>
            void save({
              type: "confirmExerciseStation",
              sessionId: session.id,
              expectedRevision: session.revision,
              confirmed: true,
              switching: true,
              station: chosen,
            })
          }
        />
        <button
          className="secondary"
          disabled={pending}
          onClick={() => setSwitching(false)}
        >
          保留原器械
        </button>
        <button
          className="dangertext"
          onClick={() => {
            setSwitching(false);
            setStop(true);
          }}
        >
          疼痛或不舒服
        </button>
      </div>
    );
  const warmupAvailable =
    warmup > 0 &&
    !station &&
    (!blocks || !session.sets.length) &&
    session.walkWarmupMinutes === undefined &&
    stationReadiness(state, "walk", session.day).canUse;
  const lastComparable =
    station &&
    [...state.sessions]
      .reverse()
      .filter(
        (previous) => previous.id !== session.id && previous.day <= session.day,
      )
      .flatMap((previous) =>
        [...previous.sets].reverse().filter((row) => {
          const recorded = row.station ?? previous.station;
          return recorded && sameStationSetup(recorded, station);
        }),
      )[0];
  const accepted =
    station &&
    proposals(state, session.day).find((p) => {
      const previous = state.sessions.find((s) => s.id === p.sessionIds[1]);
      return (
        p.status === "accepted" &&
        p.exerciseId === station.exerciseId &&
        p.stationId === station.id &&
        previous &&
        exerciseSessions(previous).some(
          (entry) => entry.station && sameStationSetup(entry.station, station),
        )
      );
    });
  return (
    <div className="formstack">
      {queue}
      <p className="muted">
        {blocks ? "多动作串行课" : session.plannedDay?.title} · 本次时间预算{" "}
        {session.budgetMinutes ?? session.plannedDay?.minutes} 分钟
      </p>
      {warmupAvailable && (
        <details open={!id}>
          <summary>轻松走 {warmup} 分钟热身</summary>
          <form
            className="formstack"
            onSubmit={(e) => {
              e.preventDefault();
              const minutes = Number(
                new FormData(e.currentTarget).get("minutes"),
              );
              void save({
                type: "completeWalkWarmup",
                sessionId: session.id,
                minutes,
              });
            }}
          >
            <label>
              实际热身分钟
              <input
                name="minutes"
                type="number"
                min="0.1"
                max={warmup}
                step="any"
                required
              />
            </label>
            <button className="secondary" disabled={pending}>
              保存实际热身时长
            </button>
          </form>
        </details>
      )}
      {session.walkWarmupMinutes !== undefined && (
        <p className="savedline">
          <Check size={17} />
          已记录走道热身 {session.walkWarmupMinutes} 分钟
        </p>
      )}
      {card &&
        id &&
        !station &&
        (readiness?.canUse ? (
          <EquipmentCheck
            key={id}
            activityId={id}
            recentStation={recentStation}
            pending={pending}
            onConfirm={(chosen) =>
              void save({
                type: "confirmExerciseStation",
                sessionId: session.id,
                expectedRevision: session.revision,
                confirmed: true,
                station: chosen,
              })
            }
          />
        ) : (
          <p className="notice warn">{readiness?.message}</p>
        ))}
      {card && station && (
        <>
          <h3>{card.name}</h3>
          <p className="muted">
            {station.label}
            {station.setting ? " · " + station.setting : ""}
          </p>
          <p>
            {id === "walk" ? "按舒服的速度轻松走，能交谈就好。" : card.intro}
          </p>
          {card.steps.length > 0 && (
            <details
              className="explain"
              ref={formGuideRef}
              open={!last || adopted?.action === "check-form"}
            >
              <summary>怎么做</summary>
              <ol className="steptext">
                {card.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              {postureCues.length > 0 && (
                <>
                  <h4>按你关注的体态自检</h4>
                  <ul className="steptext">
                    {postureCues.map((cue) => (
                      <li key={cue}>{cue}</li>
                    ))}
                  </ul>
                </>
              )}
            </details>
          )}
          <details>
            <summary>停止提示与动作来源</summary>
            <p>{card.stop}</p>
            <ul>
              {sources
                .filter((source) => card.sourceIds.includes(source.id))
                .map((source) => (
                  <li key={source.id}>
                    <a href={source.url} target="_blank" rel="noreferrer">
                      {source.name}
                    </a>
                  </li>
                ))}
            </ul>
          </details>
          {last && (
            <p className="savedline">
              <Check size={17} />
              已保存
              {last.minutes !== undefined
                ? timedActivityLabel(station.exerciseId) +
                  " " +
                  last.minutes +
                  " 分钟"
                : phases[last.phase] + " · " + last.reps + " 次"}{" "}
              · {feedback[last.feel]}
            </p>
          )}
          {guidance && (next.phase !== "finish" || waitingForDecision) && (
            <div className="set-break" ref={breakRef} tabIndex={-1}>
              {(guidance.restSeconds > 0 || !!preparation?.restUntil) && (
                <RestClock
                  key={guidance.last.id}
                  until={restUntil}
                  companion={{
                    session,
                    set: guidance.last,
                    nextTarget: waitingForDecision
                      ? "可先收尾，也可采用下方调整后继续。"
                      : adopted && targets
                        ? targets
                        : preview,
                    durationSeconds:
                      (restUntil - Date.parse(guidance.last.at)) / 1000,
                    skipped: preparation?.skipped ?? false,
                    pending,
                    onExtend: () => void prepare("extend"),
                    onReady: () => void prepare("ready"),
                  }}
                />
              )}
              <TuningCard
                proposal={guidance.proposal}
                targets={targets}
                decision={preparation?.decision}
                pending={pending}
                onChoose={prepare}
                acceptRef={acceptRef}
              />
            </div>
          )}
          {lastComparable && (
            <details>
              <summary>上次同一设置的实绩</summary>
              <p>
                {lastComparable.minutes !== undefined
                  ? lastComparable.minutes + " 分钟"
                  : lastComparable.reps + " 次"}
                {lastComparable.load !== null
                  ? " · " +
                    lastComparable.load +
                    " " +
                    (station.unit === "level" ? "档" : station.unit)
                  : ""}{" "}
                · {feedback[lastComparable.feel]}
              </p>
            </details>
          )}
          {!last && accepted && (
            <p className="softnote">
              你曾采纳这台机器的建议 {accepted.to}{" "}
              {station.unit === "level" ? "档" : station.unit}
              。这次仍按实际设置填写。
            </p>
          )}
          {(next.phase === "work" || next.phase === "trial") && (
            <ActualSetForm
              key={session.station?.id + "-" + session.sets.length}
              session={session}
              pending={pending}
              save={save}
              adopted={adopted}
              amountRef={amountRef}
            />
          )}
          {next.phase === "finish" && !waitingForDecision && (
            <p role="status">
              {next.title}。{next.message}
            </p>
          )}
          {next.phase === "block-complete" && (
            <button
              className="primary"
              disabled={pending}
              onClick={() => resolveBlock("completeSessionBlock")}
            >
              {nextBlock
                ? "完成本项，进入下一项（" + nextBlock.title + "）"
                : "完成最后一项，查看整课实绩"}
            </button>
          )}
          {next.phase !== "finish" &&
            next.phase !== "block-complete" &&
            (station.kind === "machine" ||
              station.kind === "freeweight" ||
              station.exerciseId === "treadmill-walk" ||
              station.exerciseId === "recumbent-bike") && (
              <button
                className="textbtn"
                disabled={pending}
                onClick={() => setSwitching(true)}
              >
                改用另一台同类器械
              </button>
            )}
        </>
      )}
      {!id && !warmupAvailable && <p>本次已有的练习记录会保留，可以收尾。</p>}
      {session.planRulesVersion === 4 &&
        choices.some((choice) => choice.timeFits) && (
          <button
            className="secondary"
            onClick={() => {
              setReplacement(null);
              setReplace(true);
            }}
          >
            这次不方便做，换本课其他器械或活动
          </button>
        )}
      {session.planRulesVersion !== 4 &&
        !blocks &&
        id &&
        id !== "walk" &&
        !session.sets.length &&
        Math.min(15, session.budgetMinutes ?? 0) >
          (session.walkWarmupMinutes ?? 0) && (
          <button className="secondary" onClick={() => setReplace(true)}>
            这次不方便做，查看步行替代
          </button>
        )}
      {block && next.phase !== "finish" && next.phase !== "block-complete" && (
        <button
          className="textbtn"
          disabled={pending}
          onClick={() => resolveBlock("skipSessionBlock")}
        >
          跳过本项
        </button>
      )}
      <button
        className={next.phase === "finish" ? "primary" : "secondary"}
        disabled={pending}
        onClick={end}
      >
        {block ? "今天练到这里，提前收尾" : "结束本次训练"}
      </button>
      {!session.sets.length && (
        <details>
          <summary>练过，但没有记全</summary>
          <p>仅记录本人已练。未知次数或重量留空，次日仍可回访。</p>
          <button
            className="secondary"
            disabled={pending}
            onClick={() =>
              save({
                type: "finish",
                sessionId: session.id,
                activityOnly: true,
              })
            }
          >
            只记练过并收尾
          </button>
        </details>
      )}
      <button className="dangertext session-stop" onClick={() => setStop(true)}>
        疼痛或不舒服
      </button>
    </div>
  );
}
