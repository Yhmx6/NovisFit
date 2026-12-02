import { useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ListChecks,
  Check,
  ChevronRight,
  ExternalLink,
  HeartPulse,
  NotebookPen,
  Search,
} from "lucide-react";
import auditText from "../docs/知识库审核.md?raw";
import auditUrl from "../docs/知识库审核.md?url&no-inline";
import {
  activities,
  sources,
  knowledgeReview,
  knowledgeVersion,
  type ActivityId,
} from "./knowledge";
import {
  hasSessionActivity,
  preferencesFor,
  proposals,
  localDate,
  type CoachState,
  type Reason,
  type Session,
  type RecoveryFeeling,
  type PreferenceChoice,
} from "./coach";
import {
  feedback,
  feelings,
  nextDay,
  phases,
  shortDate,
  statusNames,
  type Run,
} from "./common";
import { unitLabel } from "./SessionView";
import { CorrectSet } from "./CorrectSet";
import { SessionBlockSummary } from "./SessionBlockQueue";
import { hasAdjustableLesson, plannedDayFor } from "./planning";
import { CalendarExport } from "./CalendarExportPanel";
import { recoveryItem } from "./calendarExport";
import { SessionOutcome } from "./OutcomesPanel";
import { EquipmentVisual } from "./EquipmentVisual";
import { compareEquipmentDifficulty, equipmentCatalog } from "./equipmentCatalog";
import { recoveryImpact } from "./recoveryImpact";
import "./recovery-panel.css";

const adjustOptions: { id: Reason; label: string; preset: string }[] = [
  { id: "time", label: "临时有事", preset: "临时有事/时间紧" },
  { id: "sleep", label: "昨晚没睡好", preset: "熬夜没睡好" },
  { id: "fatigue", label: "今天很累", preset: "感觉特别累" },
  { id: "illness", label: "正在生病", preset: "生病/发热" },
  { id: "pain", label: "受伤或疼痛", preset: "受伤/新发疼痛" },
];

export function AdjustForm({
  day,
  state,
  run,
  done,
}: {
  day: string;
  state: CoachState;
  run: Run;
  done: (message: string) => void;
}) {
  const modern = Number(state.plan?.rulesVersion) >= 3;
  const [selected, setSelected] = useState<Reason[]>(["time"]);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const adjustable = hasAdjustableLesson(state, day);
  const hasActivity = state.sessions.some(
    (s) => s.day === day && hasSessionActivity(s),
  );
  const [choice, setChoice] = useState<"move" | "short" | "skip">(
    hasActivity ? "short" : "move",
  );
  const [date, setDate] = useState(nextDay(day));
  const reason = (
    ["pain", "illness", "fatigue", "sleep", "time"] as Reason[]
  ).find((id) => selected.includes(id));
  const hold = reason === "illness" || reason === "pain";
  const pausesOvernight = hold && state.sessions.some((s) => s.status === "active" && s.day < day);
  const timeChoice = reason === "time";
  const action = hold
    ? "暂停训练"
    : timeChoice
      ? { move: "改期", short: "缩短今天的课", skip: "跳过今天" }[choice]
      : "降低训练量";
  function toggle(id: Reason) {
    setSelected((current) =>
      modern
        ? current.includes(id)
          ? current.filter((x) => x !== id)
          : [...current, id]
        : [id],
    );
  }
  function applyPreset(id: Reason) {
    setSelected((current) => {
      const healthReasons = current.filter((value) => value === "illness" || value === "pain");
      if (!modern) return healthReasons.length ? healthReasons : [id];
      return [...new Set([...healthReasons, id])];
    });
    if (id === "time") setChoice("short");
    requestAnimationFrame(() => confirmRef.current?.focus());
  }
  const onOtherDay = adjustable && choice === "move" && timeChoice;
  const collision =
    onOtherDay &&
    (plannedDayFor(state, date) ||
      state.plan?.pendingSlots?.some((s) => s.date === date));
  function adjustmentNote() {
    if (collision) return "这天已有安排，请选另一天。";
    if (pausesOvernight) return "保存后会暂停进行中的训练，已经做过的练习会保留。";
    if (!adjustable) return hold
      ? "记录后今天暂停训练，下次开练前再确认身体状态。"
      : "保存今日状态，后续课程日期保持原安排。";
    if (hold) return "今天暂停，保留已做内容。明显或持续不适请寻求专业协助。";
    if (onOtherDay) return "把本课移到选定日期，其他课按原日历。";
    if (!timeChoice) return "本次减少训练量，保留熟悉的练习。如有疼痛或生病，请一并选中。";
    return choice === "skip"
      ? "本次按实际完成内容收尾，下次照原安排。"
      : "今天保留短时练习，减少剩余的训练量。";
  }
  return (
    <form
      className="formstack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!reason || collision) return;
        if (
          await run({
            type: "reschedule",
            day,
            reason,
            ...(modern ? { reasons: selected } : {}),
            ...(pausesOvernight ? { pauseOngoing: true as const } : {}),
            ...(onOtherDay ? { toDay: date } : {}),
            ...(adjustable && modern && timeChoice && choice === "skip"
              ? { skip: true as const }
              : {}),
          })
        )
          done(pausesOvernight ? "已暂停进行中的训练" : adjustable ? "今天的安排已更新" : "今天的状态已记录");
      }}
    >
      <p className="lead">
        {shortDate(day)}{adjustable ? "的安排有变化，已经做过的练习会保留。" : "可以在这里记录今天的状态。"}
      </p>
      <fieldset className="adjust-presets">
        <legend>今天状态有变 · 快捷选择</legend>
        <div className="chips">
          {adjustOptions.map((o) => (
            <button key={o.id} type="button" onClick={() => applyPreset(o.id)}>{o.preset}</button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>今天遇到什么情况？{modern && "（可多选）"}</legend>
        <div className="chips">
          {adjustOptions.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={selected.includes(o.id)}
              className={selected.includes(o.id) ? "selected" : ""}
              onClick={() => toggle(o.id)}
            >
              {o.label}
            </button>
          ))}
        </div>
      </fieldset>
      {adjustable && timeChoice && (
        <label>
          怎样调整
          <select
            value={choice}
            onChange={(e) => setChoice(e.target.value as typeof choice)}
          >
            {!hasActivity && <option value="move">换一天再练</option>}
            <option value="short">今天只做精简课</option>
            {modern && (
              <option value="skip">
                {hasActivity ? "现在收尾" : "今天跳过"}
              </option>
            )}
          </select>
        </label>
      )}
      {onOtherDay && (
        <label>
          新训练日期
          <input
            type="date"
            value={date}
            min={nextDay(day)}
            required
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      )}
      {reason && <p className="softnote">{adjustmentNote()}</p>}
      <button ref={confirmRef} className="primary" disabled={!reason || !!collision}>
        确认{adjustable || pausesOvernight ? action : "记录今日状态"}
        <Check size={16} />
      </button>
    </form>
  );
}

export function RecoveryImpactCard({ state, day }: { state: CoachState; day: string }) {
  const impact = recoveryImpact(state, day);
  if (!impact) return null;
  const { title, notes, session } = impact;
  return (
    <section className="paper recovery-impact" aria-labelledby="recovery-impact-title">
      <div className="sectionheading">
        <HeartPulse size={19} aria-hidden="true" />
        <h2 id="recovery-impact-title">最近回访结论</h2>
      </div>
      <p className="muted">{shortDate(session.day)}的训练 · {shortDate(session.recovery.day)}回访 · {feelings[session.recovery.feeling]}</p>
      <h3>{title}</h3>
      {notes.length > 0 && <p>{notes.join("")}</p>}
    </section>
  );
}

export function RecoveryForm({
  session,
  day,
  run,
  done,
}: {
  session: Session;
  day: string;
  run: Run;
  done: () => void;
}) {
  const [feeling, f] = useState<RecoveryFeeling | null>(
      session.recovery?.feeling ?? null,
    ),
    [clearance, clear] = useState(session.recovery?.medicallyCleared ?? false);
  return (
    <form
      className="formstack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          feeling &&
          (await run({
            type: "recovery",
            sessionId: session.id,
            day,
            feeling,
            ...(session.stoppedFor === "urgent" && feeling === "good"
              ? { medicallyCleared: clearance }
              : {}),
          }))
        )
          done();
      }}
    >
      <p className="lead">
        {shortDate(session.day)}训练后，今天活动起来感觉如何？
      </p>
      <div className="choices">
        {(Object.keys(feelings) as RecoveryFeeling[]).map((x) => (
          <label
            className={"radiochoice " + (feeling === x ? "chosen" : "")}
            key={x}
          >
            <input
              type="radio"
              name="recovery"
              checked={feeling === x}
              onChange={() => f(x)}
            />
            {feelings[x]}
          </label>
        ))}
      </div>
      {session.stoppedFor === "urgent" && feeling === "good" && (
        <label className="checkrow">
          <input
            type="checkbox"
            checked={clearance}
            onChange={(e) => clear(e.target.checked)}
          />
          我已经就这次紧急不适获得专业医疗意见，可以恢复活动。没有确认时仅保存感受，继续暂停训练。
        </label>
      )}
      <p className="muted">
        没有酸痛也可以有训练效果。反馈可以更正，依赖这条反馈的建议会重新计算。
      </p>
      <button className="primary" disabled={!feeling}>
        保存回访 <Check size={16} />
      </button>
    </form>
  );
}

function AuditSummary() {
  const rows = auditText
    .split(/\r?\n/)
    .filter(
      (line) => line.startsWith("| ") && /\| [\d,]+ \/ [\d,]+ \|/.test(line),
    )
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((v) => v.trim()),
    );
  return (
    <section className="paper auditbox">
      <div className="sectionheading">
        <ListChecks size={19} />
        <h2>知识库审核</h2>
      </div>
      <p>
        本版含 {Object.keys(activities).length} 张动作卡、{sources.length} 项出处。步行和推胸的编号经 wger 核对，器械操作按各卡所列资料核实。仓库热度核对日期为 2026 年 12 月 1 日。
      </p>
      <details>
        <summary>查看 {rows.length} 个仓库的热度与选用决定</summary>
        <div className="audittable">
          <table>
            <thead>
              <tr>
                <th>项目</th>
                <th>Stars / Forks</th>
                <th>首版决定</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, counts, , decision]) => (
                <tr key={name}>
                  <td>{name}</td>
                  <td>{counts}</td>
                  <td>{decision}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <a href={auditUrl} download="知识库审核.md" className="reportlink">
        下载完整审核报告
      </a>
    </section>
  );
}
export function Library({ open }: { open: (id: ActivityId) => void }) {
  const [query, q] = useState(""),
    [filter, f] = useState("全部");
  const entries = (
    Object.entries(activities) as [ActivityId, typeof activities.walk][]
  ).filter(
    ([id, a]) =>
      (filter === "全部" ||
        filter ===
          (["walk", "chair-rise", "wall-pushup"].includes(id)
            ? "徒手"
            : "器械")) &&
      (a.name + a.equipment + a.intro)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  ).sort(([, a], [, b]) => compareEquipmentDifficulty(a.equipmentId, b.equipmentId));
  return (
    <>
      <div className="filterbar">
        <div className="search">
          <Search size={17} />
          <input
            type="search"
            aria-label="搜索动作"
            value={query}
            onChange={(e) => q(e.target.value)}
            placeholder="搜索动作或器械"
          />
        </div>
        <div className="chips">
          {["全部", "徒手", "器械"].map((x) => (
            <button
              key={x}
              className={x === filter ? "selected" : ""}
              onClick={() => f(x)}
            >
              {x}
            </button>
          ))}
        </div>
      </div>
      <div className="librarylist">
        {entries.map(([id, a]) => (
          <article key={id} className="equipment-library-item" aria-label={a.name}>
            <EquipmentVisual id={a.equipmentId} compact />
            <button type="button" className="libraryrow equipment-library-open" onClick={() => open(id)}>
              <span>
                <strong>{a.name}</strong>
                <small>{a.equipment} · {equipmentCatalog[a.equipmentId].difficultyLabel}</small>
              </span>
              <ChevronRight size={19} />
            </button>
          </article>
        ))}
        {!entries.length && (
          <p className="softnote">没有匹配的动作。试试“步行”或“推胸”。</p>
        )}
      </div>
      <AuditSummary />
      <section className="paper sourcebox">
        <div className="sectionheading">
          <BookOpen size={19} />
          <h2>知识来源</h2>
        </div>
        <p>{knowledgeReview}</p>
        <details>
          <summary>查看本版 {sources.length} 条来源与用途</summary>
          <Sources ids={sources.map((s) => s.id)} />
        </details>
        <p className="muted">知识版本 {knowledgeVersion}</p>
        <details>
          <summary>页面摄影署名</summary>
          <p>
            首页场景照片由 Nenad Stojković（Shixart1985）拍摄，已缩放、转换为
            WebP 并调整显示色调。
            <a
              href="https://commons.wikimedia.org/wiki/File:Workout_equipment_arranged_on_the_floor_in_a_gym_area.jpg"
              target="_blank"
              rel="noreferrer"
            >
              原作品
            </a>{" "}
            ·{" "}
            <a
              href="https://creativecommons.org/licenses/by/2.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY 2.0
            </a>
          </p>
        </details>
      </section>
    </>
  );
}

function Sources({ ids }: { ids: string[] }) {
  return (
    <ul className="sources">
      {sources
        .filter((s) => ids.includes(s.id))
        .map((s) => (
          <li key={s.id}>
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.name}
              <ExternalLink size={12} />
            </a>
            <small>{s.role}</small>
          </li>
        ))}
    </ul>
  );
}

export function ActivityDetail({
  id,
  state,
  day,
  run,
}: {
  id: ActivityId;
  state: CoachState;
  day: string;
  run: Run;
}) {
  const a = activities[id];
  const pose = ({"chest-press":"machine-chest-press", "pec-fly":"pec-deck", "leg-extension":"leg-extension"} as Partial<Record<ActivityId,string>>)[id];
  const sourceDetails = (
    <details>
      <summary>查看这张卡的来源</summary>
      <Sources ids={a.sourceIds} />
    </details>
  );
  if (id === "walk") {
    return (
      <div className="formstack">
        <p className="lead">{a.intro}</p>
        {sourceDetails}
      </div>
    );
  }
  const prefs = preferencesFor(state, day).filter((p) => p.exerciseId === id);
  const options: { key: PreferenceChoice; title: string }[] = [
    { key: "today", title: "只换今天" },
    { key: "less", title: "以后少推荐" },
    { key: "learn", title: "我想学，下次教我" },
    { key: "reset", title: "清除选择" },
  ];
  return (
    <div className="formstack">
      <p className="lead">{a.intro}</p>
      {pose && <details className="pose-example"><summary>看动作参考坐姿</summary><figure><img src={"/workout-guide/" + pose + ".svg"} alt={a.name + "的参考坐姿与接触部位"} loading="lazy" /><figcaption>按现场机型核对座椅和握把。插画由 Bryl Lim 整理，<a href="/workout-guide/ATTRIBUTION.md" target="_blank" rel="noreferrer">查看署名与 CC BY-SA 4.0 许可</a>。</figcaption></figure></details>}
      <ol className="steptext">
        {a.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="notice">
        <HeartPulse size={19} />
        <p>{a.stop}</p>
      </div>
      <fieldset>
        <legend>你希望怎样安排这个动作？</legend>
        <div className="chips">
          {options.map((x) => (
            <button
              key={x.key}
              className={
                prefs.some((p) => p.choice === x.key) ? "selected" : ""
              }
              onClick={() =>
                run({ type: "preference", exerciseId: id, choice: x.key, day })
              }
            >
              {x.title}
            </button>
          ))}
        </div>
      </fieldset>
      {sourceDetails}
    </div>
  );
}

function hasWalkWarmup(session: Session) {
  return (session.walkWarmupMinutes ?? 0) > 0;
}

function sessionTitle(session: Session) {
  if ((session.blocks?.length ?? 0) >= 2) return "多动作串行课";
  if (session.activityOnly && !session.station) return "到馆练习";
  if (hasWalkWarmup(session) && !session.sets.length) return "步行热身";
  if (session.station)
    return (
      activities[session.station.exerciseId as ActivityId]?.name ??
      session.station.label
    );
  return "到馆熟悉环境";
}

export function History({
  state,
  day,
  onReview,
  openSession,
}: {
  state: CoachState;
  day: string;
  onReview: (s: Session) => void;
  openSession: (s: Session) => void;
}) {
  return (
    <section className="paper">
      <div className="sectionheading">
        <NotebookPen size={19} />
        <h2>到馆记录</h2>
        <span className="asidecount">{state.sessions.length} 次</span>
      </div>
      {!state.sessions.length ? (
        <div className="empty">
          <NotebookPen size={30} />
          <h3>还没有到馆记录</h3>
          <p>完成一次试做或提前收尾后，这里会留下你的实际记录。</p>
        </div>
      ) : (
        <div>
          {[...state.sessions].reverse().map((s) => (
            <div className="historyrow" key={s.id}>
              <button className="historytitle" onClick={() => openSession(s)}>
                <b>{sessionTitle(s)}</b>
                <small>
                  {shortDate(s.day)} · {statusNames[s.status]}
                  {hasWalkWarmup(s) &&
                    ` · 步行热身 ${s.walkWarmupMinutes} 分钟`}
                  {s.activityOnly && " · 有练习未记全"}
                  {(s.blocks?.length ?? 0) < 2 && s.station?.kind === "machine" && s.sets.length > 0
                    ? ` · 器械 ${s.sets.length} 组`
                    : (s.sets.length > 0 ||
                        (!hasWalkWarmup(s) && !s.activityOnly)) &&
                      ` · ${s.sets.length} 条实绩`}
                </small>
              </button>
              {s.status !== "active" &&
                day >= nextDay(s.endedDay ?? s.day) &&
                hasSessionActivity(s) && (
                  <button className="smallbtn" onClick={() => onReview(s)}>
                    {s.recovery ? "更正回访" : "填写回访"}
                  </button>
                )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
export function SessionDetails({
  state,
  session,
  onResume,
  onReview,
  day,
  run,
}: {
  session: Session;
  state: CoachState;
  onResume: () => void;
  onReview: () => void;
  day: string;
  run: Run;
}) {
  return (
    <div className="formstack">
      <p className="lead">
        {shortDate(session.day)} · {statusNames[session.status]} ·{" "}
        {(session.blocks?.length ?? 0) >= 2 ? "多动作串行课" : session.station?.label ??
          (hasWalkWarmup(session) ? "步行热身" : "尚未选择器械")}
      </p>
      <SessionBlockSummary session={session} />
      {session.sets.length > 0 || hasWalkWarmup(session) ? (
        <ul className="facts">
          {hasWalkWarmup(session) && (
            <li>
              <strong>步行热身</strong>
              <span>{session.walkWarmupMinutes} 分钟</span>
            </li>
          )}
          {session.sets.map((s) => {
            const actual = s.station ?? session.station;
            return (
              <li key={s.id}>
                <strong>
                  {phases[s.phase]}
                  {actual && Number(session.executionVersion) >= 3 && (
                    <small className="set-station">
                      {s.blockId && (activities[actual.exerciseId as ActivityId]?.name ?? actual.exerciseId) + " · "}
                      {actual.label}
                      {actual.setting ? " · " + actual.setting : ""}
                    </small>
                  )}
                </strong>
                <span>
                  {s.minutes
                    ? s.minutes + " 分钟"
                    : s.reps +
                      " 次" +
                      (s.load == null
                        ? actual?.kind === "bodyweight"
                          ? " · 徒手"
                          : " · 负荷未记"
                        : " · " +
                          (actual?.exerciseId === "dumbbell-curl"
                            ? "单只 "
                            : "") +
                          s.load +
                          " " +
                          unitLabel(actual?.unit ?? ""))}{" "}
                  · {feedback[s.feel]}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        !session.activityOnly && <p>没有记入任何训练组。</p>
      )}
      {session.activityOnly && (
        <p className="softnote">
          本人确认练过，部分器械或重量明细未记录。本课不参与加重判断。
        </p>
      )}
      {session.status !== "active" && (
        <SessionOutcome state={state} session={session} />
      )}
      {day < nextDay(session.endedDay ?? session.day) && (
        <CalendarExport
          items={[recoveryItem(session)].filter((i) => i !== null)}
          kind="recovery"
        />
      )}
      <CorrectSet session={session} run={run} />
      {session.status === "active" ? (
        <button className="primary" onClick={onResume}>
          继续这次训练 <ArrowRight size={16} />
        </button>
      ) : (
        <>
          {session.recovery && (
            <p>次日反馈：{feelings[session.recovery.feeling]}</p>
          )}
          {hasSessionActivity(session) &&
            (day >= nextDay(session.endedDay ?? session.day) ? (
              <button className="secondary" onClick={onReview}>
                {session.recovery ? "更正回访" : "记录恢复感受"}
              </button>
            ) : (
              <p className="softnote">
                次日回访在 {shortDate(nextDay(session.endedDay ?? session.day))}{" "}
                开放。
              </p>
            ))}
        </>
      )}
    </div>
  );
}
export function Proposals({ state, run }: { state: CoachState; run: Run }) {
  const list = proposals(state, localDate());
  if (!list.length) return null;
  return (
    <section className="paper">
      <h2>下一课的负荷建议</h2>
      {list.map((p) => (
        <div className="formstack" key={p.id}>
          <b>
            {p.label} · {p.from} → {p.to} {unitLabel(p.unit)}
          </b>
          <p>{p.explanation}</p>
          {p.status === "pending" ? (
            <div className="buttonrow">
              <button
                className="smallbtn"
                onClick={() =>
                  run({
                    type: "decision",
                    proposalId: p.id,
                    decision: "accept",
                  })
                }
              >
                采纳
              </button>
              <button
                className="textbtn"
                onClick={() =>
                  run({
                    type: "decision",
                    proposalId: p.id,
                    decision: "dismiss",
                  })
                }
              >
                先维持
              </button>
            </div>
          ) : (
            <p>
              {p.status === "accepted"
                ? "已采纳"
                : p.status === "dismissed"
                  ? "已选择维持"
                  : "建议已撤回"}{" "}
              {p.status === "accepted" && (
                <button
                  className="textbtn"
                  onClick={() =>
                    run({
                      type: "decision",
                      proposalId: p.id,
                      decision: "undo",
                    })
                  }
                >
                  撤回
                </button>
              )}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}
