import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  Terminal,
  Dumbbell,
  Footprints,
  HeartPulse,
  House,
  LayoutGrid,
  ListChecks,
  NotebookPen,
  Pencil,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import {
  dayPlan,
  effectivePlannedDay,
  emptyState,
  urgentNeedsClearance,
  followingDay,
  hasSessionActivity,
  needsReturnCheck,
  localDate,
  preferencesFor,
  type CoachCommand,
  type CoachState,
} from "./coach";
import {
  coachGeneration,
  dispatch,
  loadCoach,
  loadCoachGeneration,
  resetCoach,
  subscribeCoach,
} from "./storage";
import { activities, type ActivityId } from "./knowledge";
import { prepareOffline } from "./offline";
import {
  dateAt,
  nextDay,
  shortDate,
  uniqueId,
  weekdays,
  type Run,
} from "./common";
import { Modal } from "./Modal";
import { ScopeCheck, SessionView } from "./SessionView";
import { PlanWizard } from "./PlanWizard";
import { CycleOutline } from "./CycleOutline";
import { PlanOverview } from "./PlanOverview";
import { ProfileInsights } from "./ProfileInsights";
import { MeasurementsPanel } from "./MeasurementsPanel";
import { AssessmentPanel } from "./AssessmentPanel";
import { assessProfile } from "./profileAssessment";
import {
  plannedDayFor,
  resumeOnboardingDraft,
  isSchemeConfirmed,
} from "./planning";
import { ArchivePanel } from "./ArchivePanel";
import { ProgressHistory } from "./ProgressHistory";
import { WeekOutcome } from "./OutcomesPanel";
import { PhotoJournal } from "./PhotoJournal";
import { CalendarExport } from "./CalendarExportPanel";
import { scheduleItems } from "./calendarExport";
import { AskCoach } from "./AskCoach";
import "./experience.css";
import {
  ActivityDetail,
  AdjustForm,
  History,
  Library,
  Proposals,
  RecoveryForm,
  SessionDetails,
} from "./Panels";

type Page =
  | "today"
  | "plan"
  | "intake"
  | "welcome"
  | "console"
  | "history"
  | "knowledge"
  | "profile";
type Overlay =
  | { kind: "reset"; generation: number }
  | { kind: "scope"; planId: string; day: string }
  | { kind: "session" | "adjust" | "tip" | "coach" }
  | { kind: "activity"; id: ActivityId }
  | { kind: "recovery" | "details"; id: string };
const nav = [
  { key: "today", name: "今日训练", mobileName: "今日", icon: House },
  { key: "plan", name: "我的计划", mobileName: "计划", icon: CalendarDays },
  { key: "history", name: "训练记录", mobileName: "记录", icon: ClipboardList },
  { key: "knowledge", name: "动作与知识", mobileName: "知识", icon: BookOpen },
  { key: "profile", name: "我的画像", mobileName: "画像", icon: UserRound },
  { key: "console", name: "控制台", mobileName: "控制台", icon: LayoutGrid },
] as const;
function fromHash(): Page {
  const id = location.hash.slice(1).split("/")[0];
  return id === "plan" ||
    id === "intake" ||
    id === "welcome" ||
    id === "profile" ||
    id === "console" ||
    id === "history" ||
    id === "knowledge"
    ? id
    : "today";
}
function calendarLabel(state: CoachState, day: string) {
  const sess = state.sessions.filter((s) => s.day === day);
  if (sess.length)
    return sess.some((s) => s.status === "active") ? "训练中" : "已到馆";
  const plan = dayPlan(state, day);
  if (plan.mode === "moved") return "已改期";
  if (state.plan?.pendingSlots?.some((s) => s.date === day))
    return "待确认器材";
  if (plannedDayFor(state, day)) {
    if (!plan.canStart) return "暂停";
    return state.changes.some(
      (c) => c.planId === state.plan?.id && c.toDay === day,
    )
      ? "改期训练"
      : "训练日";
  }
  if (!state.plan || day < state.plan.startDate || day > state.plan.endDate)
    return "尚未安排";
  return "休息日";
}
function Schedule({
  state,
  day,
  onEdit,
}: {
  state: CoachState;
  day: string;
  onEdit: () => void;
}) {
  const [selected, sel] = useState(day);
  const first = nextDay(day, -((dateAt(day).getDay() + 6) % 7));
  const count = new Set(
    state.sessions
      .filter(
        (s) =>
          hasSessionActivity(s) && s.day >= first && s.day <= nextDay(first, 6),
      )
      .map((s) => s.day),
  ).size;
  return (
    <section className="paper schedule">
      <div className="sectionheading">
        <CalendarDays size={20} />
        <h2>本周安排</h2>
        <button className="linkbtn push" onClick={onEdit}>
          查看计划 <ChevronRight size={13} />
        </button>
      </div>
      <div className="weekmonth">
        {dateAt(day).getMonth() + 1} 月 <span>/</span> {shortDate(first)} —{" "}
        {shortDate(nextDay(first, 6))}
      </div>
      <div className="weekstrip">
        {Array.from({ length: 7 }, (_, i) => {
          const d = nextDay(first, i);
          const label = calendarLabel(state, d);
          return (
            <button
              key={d}
              className={selected === d ? "chosen" : ""}
              aria-pressed={selected === d}
              aria-label={shortDate(d) + " " + label}
              onClick={() => sel(d)}
            >
              <small>{weekdays[dateAt(d).getDay()]}</small>
              <b>{dateAt(d).getDate()}</b>
              <i
                className={
                  label === "训练日" ||
                  label === "已到馆" ||
                  label === "改期训练"
                    ? "planned"
                    : ""
                }
              />
            </button>
          );
        })}
      </div>
      <div className="calinfo">
        <div>
          <span className="statusdot" />
          <b>{selected === day ? "今天" : shortDate(selected)}</b>
        </div>
        <span>{calendarLabel(state, selected)}</span>
      </div>
      <div className="weekfoot">
        <Footprints size={15} />
        本周已到馆 <strong>{count}</strong> 天
      </div>
    </section>
  );
}
export default function App() {
  const [state, setState] = useState<CoachState>(emptyState),
    [loaded, load] = useState(false),
    [offline, off] = useState(false),
    [requestedPage, setPage] = useState<Page>(fromHash),
    [overlay, show] = useState<Overlay | null>(null),
    [day, setDay] = useState(localDate),
    [error, setError] = useState(""),
    [note, setNote] = useState("");
  const saving = useRef(false);
  const latest = useRef<CoachState | null>(null);
  const generation = coachGeneration(state);
  const [resetting, setResetting] = useState(false);
  const [updated,setUpdated]=useState(false);
  useEffect(()=>{
    const workers=navigator.serviceWorker;if(!workers)return;
    let previous=workers.controller;
    const changed=()=>{if(previous&&workers.controller!==previous)setUpdated(true);previous=workers.controller;};
    workers.addEventListener("controllerchange",changed);
    return ()=>workers.removeEventListener("controllerchange",changed);
  },[]);
  const acceptSnapshot = useCallback((value: CoachState, didReset = false) => {
    const previous = latest.current;
    const version = coachGeneration(value);
    if (previous) {
      const previousVersion = coachGeneration(previous);
      if (version < previousVersion) return null;
      if (
        version === previousVersion &&
        value.seen.length < previous.seen.length
      )
        return previous;
    }
    if (didReset || (previous && version > coachGeneration(previous))) {
      show(null);
      setError("");
      setPage("intake");
      window.history.replaceState(null, "", "#intake");
      window.scrollTo({ top: 0 });
      setNote("测试数据已重置，可以重新建档");
    }
    latest.current = value;
    setState(value);
    return value;
  }, []);
  const active = state.sessions.find((s) => s.status === "active");
  const page: Page =
    requestedPage === "today" && !state.plan && !active
      ? "intake"
      : requestedPage === "plan" && !state.plan
        ? "intake"
        : requestedPage === "welcome" && state.plan
          ? "plan"
          : requestedPage;
  const navPage = page === "intake" || page === "welcome" ? "plan" : page;
  const welcomeDraft =
    page === "welcome" && state.onboarding
      ? resumeOnboardingDraft(state.onboarding)
      : null;
  const last = [...state.sessions]
    .reverse()
    .find((s) => s.day === day && s.status !== "active");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let ok = true;
    let request = 0;
    async function read() {
      const n = ++request;
      try {
        const v = await loadCoach();
        if (ok && n === request) {
          acceptSnapshot(v);
          load(true);
        }
      } catch (e) {
        if (ok) setError(e instanceof Error ? e.message : "无法读取本机记录。");
      }
    }
    void read();
    const sub = subscribeCoach(read);
    const refresh = () => {
      setDay(localDate());
      void read();
    };
    const onHash = () => {
      setPage(fromHash());
      show(null);
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("hashchange", onHash);
    const timer = setInterval(() => setDay(localDate()), 30000);
    return () => {
      ok = false;
      sub();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("hashchange", onHash);
      clearInterval(timer);
    };
  }, [retry, acceptSnapshot]);
  useEffect(() => {
    let ok = true;
    prepareOffline()
      .then((v) => {
        if (ok) off(v);
      })
      .catch(() => {});
    return () => {
      ok = false;
    };
  }, []);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(""), 4200);
    return () => clearTimeout(id);
  }, [note]);
  const navigate = (to: Page) => {
    show(null);
    setPage(to);
    location.hash = to;
    window.scrollTo({ top: 0 });
  };
  const run: Run = useCallback(
    async (cmd: CoachCommand, id?: string) => {
      if (saving.current) return null;
      saving.current = true;
      setError("");
      try {
        const v = await dispatch(cmd, id, generation);
        return acceptSnapshot(v);
      } catch (e) {
        if (latest.current && coachGeneration(latest.current) === generation) {
          setError(e instanceof Error ? e.message : "保存失败，请再试一次。");
        }
        return null;
      } finally {
        saving.current = false;
      }
    },
    [generation, acceptSnapshot],
  );
  async function openReset() {
    try {
      const expected = loaded ? generation : await loadCoachGeneration();
      setError("");
      show({ kind: "reset", generation: expected });
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法打开本机档案。");
    }
  }
  async function confirmReset(expected: number) {
    if (resetting) return;
    setResetting(true);
    setError("");
    try {
      acceptSnapshot(await resetCoach(expected), true);
      load(true);
    } catch (e) {
      if (!latest.current || coachGeneration(latest.current) === expected) {
        setError(e instanceof Error ? e.message : "重置未完成，请重试。");
      }
    } finally {
      setResetting(false);
    }
  }
  const close = () => {
    if (overlay?.kind === "reset" && resetting) return;
    show(null);
    setError("");
  };
  const plan = dayPlan(state, day);
  const scheduled = plannedDayFor(state, day);
  const routine = active?.plannedDay ?? effectivePlannedDay(state, day);
  const hasMachine =
    routine?.items.some((item) =>
      ["selectorized", "freeweight"].includes(
        activities[item.exerciseId].loading,
      ),
    ) ?? Boolean(active?.station?.kind === "machine");
  const mainActivityId =
    routine?.items.find(
      (i) => i.kind === "work" || i.kind === "walk" || i.kind === "cardio" || i.kind === "trial",
    )?.exerciseId ?? routine?.items[0]?.exerciseId;
  const siteLabel = mainActivityId
    ? activities[mainActivityId].equipment
    : "现场条件已确认";
  const courseSteps = (routine?.items ?? []).map((item) => ({
    icon:
      activities[item.exerciseId].equipmentId === "walk"
        ? Footprints
        : activities[item.exerciseId].kind === "time"
          ? Clock3
          : Dumbbell,
    title: item.title,
    desc:
      item.kind === "warmup" && item.exerciseId === "walk"
        ? "轻松走 " + item.minutes + " 分钟热身。"
        : item.kind === "work" && item.reps
          ? item.sets + " 组，每组 " + item.reps.join("–") + " 次。" + item.note
          : item.note,
  }));
  courseSteps.push({
    icon: NotebookPen,
    title: "训练收尾",
    desc: "保存今天实际完成的练习。",
  });
  const pendingToday = state.plan?.pendingSlots?.find(
    (slot) => slot.date === day,
  );
  const pendingDate =
    page === "intake"
      ? /^#intake\/(\d{4}-\d{2}-\d{2})$/.exec(location.hash)?.[1]
      : undefined;
  const openEquipment = (date: string) => {
    show(null);
    location.hash = "intake/" + date;
    setPage("intake");
    window.scrollTo({ top: 0 });
  };
  const nextTraining =
    state.plan &&
    [
      ...new Set([
        ...state.plan.days.map((lesson) => lesson.date),
        ...state.changes.flatMap((change) =>
          change.planId === state.plan?.id && change.toDay
            ? [change.toDay]
            : [],
        ),
      ]),
    ]
      .sort()
      .find((date) => date > day && plannedDayFor(state, date));
  const revisePlan = () => navigate("intake");
  const offSchedule = !active && !last && !scheduled;
  const planExpired =
    state.plan?.mode === "training" &&
    day > state.plan.endDate &&
    !nextTraining &&
    !scheduled;
  const begin = () => {
    setError("");
    if (active) {
      show({ kind: "session" });
      return;
    }
    if (last) {
      show({ kind: "details", id: last.id });
      return;
    }
    if (pendingToday && !scheduled) {
      openEquipment(day);
      return;
    }
    if (offSchedule) {
      navigate(planExpired ? "intake" : "plan");
      return;
    }
    if (!plan.canStart) {
      show({ kind: "adjust" });
      return;
    }
    if (state.plan) show({ kind: "scope", planId: state.plan.id, day });
  };
  const due = [...state.sessions]
    .reverse()
    .filter(
      (s) =>
        s.status !== "active" &&
        hasSessionActivity(s) &&
        !s.recovery &&
        day >= followingDay(s.endedDay ?? s.day),
    );
  const pendingRecovery = state.sessions.find(
    (s) =>
      day >= followingDay(s.endedDay ?? s.day) &&
      (urgentNeedsClearance(s, day) ||
        (s.recovery &&
          (s.recovery.feeling === "pain" || s.recovery.feeling === "unwell") &&
          s.recovery.day <= day)),
  );
  const review = due[0] ?? (!plan.canStart ? pendingRecovery : undefined);
  const detail =
    overlay && "id" in overlay
      ? state.sessions.find((s) => s.id === overlay.id)
      : undefined;
  const title =
    page === "console"
      ? "控制台"
      : page === "intake"
        ? state.plan
          ? "调整训练计划"
          : "制定我的训练计划"
        : nav.find((n) => n.key === navPage)!.name;
  const d = dateAt(day);
  const name = state.profile?.name || state.onboarding?.name || "我的档案";
  const followup = preferencesFor(state, day).find(
    (p) => p.choice === "learn" && p.day < day && p.exerciseId in activities,
  );
  const canLearn =
    !!followup &&
    plan.mode === "normal" &&
    state.sessions.some(
      (s) =>
        s.recovery?.feeling === "good" &&
        s.sets.some((t) => t.feel === "steady" || t.feel === "easy"),
    );
  function dayCard() {
    if (active)
      return {
        title: "继续这次训练",
        action: "继续训练",
        description: "从保存的位置继续，之前的实绩都在。",
        status: "训练进行中",
      };
    if (last)
      return {
        title: "今天的练习已收好",
        action: "查看本次记录",
        description: "完成的动作和感受已经保存在这台设备。",
        status: "本次已收尾",
      };
    if (state.plan?.mode === "guidance")
      return {
        title: "暂未安排自主训练",
        action: "查看我的计划",
        description: state.plan.summary,
        status: "当前安排",
      };
    if (pendingToday && !scheduled)
      return {
        title: "这堂课还差现场确认",
        action: "核对本课器材",
        description: pendingToday.reason,
        status: "方案已确认",
      };
    if (planExpired)
      return {
        title: "这一轮计划已结束",
        action: "安排下个周期",
        description: "可以沿用已有画像，再选下一轮的日期和器械。",
        status: "周期结束",
      };
    if (offSchedule)
      return {
        title: plan.mode === "moved" ? "今天的训练已改期" : "今天没有安排训练",
        action: "查看我的计划",
        description: nextTraining
          ? `下次训练安排在 ${shortDate(nextTraining)}。`
          : "在「我的计划」查看周期安排。",
        status: "周期安排",
      };
    if (!plan.canStart)
      return {
        title: "今天先歇一歇",
        action: "查看安排",
        description: plan.message,
        status: "计划已调整",
      };
    return {
      title: scheduled?.title ?? "今天的入门课",
      action: state.sessions.length ? "开始本次训练" : "开始今天的首课",
      description:
        plan.mode === "normal"
          ? `这节课围绕你的目标「${state.profile?.goal}」安排。`
          : plan.message,
      status: "已确认的训练计划",
    };
  }
  const hero = dayCard();
  let modalTitle = "";
  if (overlay) {
    switch (overlay.kind) {
      case "reset":
        modalTitle = "重置本机测试数据？";
        break;
      case "coach":
        modalTitle = "问教练";
        break;
      case "scope":
        modalTitle = "准备开始";
        break;
      case "session":
        modalTitle = "当堂训练";
        break;
      case "adjust":
        modalTitle = "调整今天的安排";
        break;
      case "activity":
        modalTitle = activities[overlay.id].name;
        break;
      case "tip":
        modalTitle = "试做组也算完成首课吗？";
        break;
      case "details":
        modalTitle = "本次训练记录";
        break;
      case "recovery":
        modalTitle = "训练后回访";
        break;
    }
  }
  return (
    <div className="shell" key={generation}>
      <a
        className="skiplink"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        跳到内容
      </a>
      <aside className="sidebar">
        <a
          href="#today"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            navigate("today");
          }}
        >
          <img src="/mark.svg" alt="" />
          <span>
            <b>初练</b>
            <small>FIRST SET</small>
          </span>
        </a>
        <nav aria-label="主导航">
          {nav
            .filter((n) => n.key !== "profile")
            .map((n) => (
              <button
                key={n.key}
                aria-current={navPage === n.key ? "page" : undefined}
                className={navPage === n.key ? "navitem current" : "navitem"}
                onClick={() => navigate(n.key)}
              >
                <n.icon size={19} />
                {n.name}
                {navPage === n.key && <i />}
              </button>
            ))}
        </nav>
        <div className="sidebottom">
          <button
            className="userbtn"
            aria-label="我的画像"
            aria-current={page === "profile" ? "page" : undefined}
            onClick={() => navigate("profile")}
          >
            <span className="avatar">
              <UserRound size={18} />
            </span>
            <span>
              <b>{name}</b>
              <small>我的画像</small>
            </span>
            <ChevronRight size={15} />
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span className="breadcrumb">
            <LayoutGrid size={15} />
            训练空间 <span>/</span> <b>{title}</b>
          </span>
          <span className="mobilebrand">
            <img src="/mark.svg" alt="" />
            初练
          </span>
          <div className="topbar-tools">
            <button
              className="console-link coach-link"
              onClick={() => show({ kind: "coach" })}
            >
              <CircleHelp size={16} /> 问教练
            </button>
            <a
              href="#console"
              className="console-link"
              aria-current={page === "console" ? "page" : undefined}
            >
              <LayoutGrid size={16} />
              控制台
            </a>
            <div className="localstatus">
              <i />{" "}
              {offline
                ? "已就绪 · 可离线使用"
                : loaded
                  ? "本机模式"
                  : "正在读取档案"}
            </div>
          </div>
        </header>
        <main id="main" tabIndex={-1}>
          <div className="pagehead">
            <div>
              <h1>{title}</h1>
              <p>
                {page === "console"
                  ? "核对本机用户画像、指标评估和数据来源。"
                  : page === "intake"
                    ? "先填写个人情况、选定目标与时间，确认方案后再到馆核对器材。"
                    : page === "plan"
                      ? state.plan?.mode === "guidance"
                        ? "已保存你的画像、目标和现场条件。"
                        : "这里是你已经确认的周期安排。"
                      : page === "profile"
                        ? "查看自己的目标、实际练习和周期回顾。"
                        : page === "welcome"
                          ? "你的训练空间"
                          : page === "today"
                            ? d.getFullYear() +
                              " 年 " +
                              (d.getMonth() + 1) +
                              " 月 " +
                              d.getDate() +
                              " 日，星期" +
                              weekdays[d.getDay()]
                            : page === "history"
                              ? "查看真实完成的训练，记录次日的恢复感受。"
                              : "查看首课可用的动作、器械和每条提示的依据。"}
              </p>
            </div>
            {page === "today" && (active || scheduled) && (
              <button
                className="outlinebtn"
                onClick={() => show({ kind: "adjust" })}
              >
                <SlidersHorizontal size={16} /> 调整安排
              </button>
            )}
            {page === "console" && (
              <button
                className="outlinebtn reset-data"
                onClick={() => void openReset()}
              >
                <RotateCcw size={15} />
                重置测试数据
              </button>
            )}
            {page === "plan" && state.plan && (
              <button className="outlinebtn" onClick={revisePlan}>
                <Pencil size={15} />
                {state.onboarding ? "继续修改" : "修改计划"}
              </button>
            )}
            {page === "profile" && (
              <button className="outlinebtn" onClick={revisePlan}>
                <Pencil size={15} />{" "}
                {state.onboarding
                  ? "继续建档"
                  : state.plan
                    ? "修改资料"
                    : "建立画像"}
              </button>
            )}
          </div>
          {error && !overlay && (
            <div className="err" role="alert">
              {error}{" "}
              <button
                onClick={() => {
                  setError("");
                  setRetry((x) => x + 1);
                }}
              >
                重新读取
              </button>
            </div>
          )}
          {!loaded ? (
            <p className="muted" role="status">
              正在打开本机档案…
            </p>
          ) : page === "console" ? (
            <>
              <AssessmentPanel state={state} day={day} />
              <ArchivePanel
                state={state}
                day={day}
                restored={(s) => {
                  acceptSnapshot(s);
                  setNote("备份已导入");
                }}
              />
              <div className="console-actions">
                <button className="secondary" onClick={revisePlan}>
                  {state.onboarding
                    ? "继续建档"
                    : state.plan
                      ? "查看建档资料"
                      : "开始建档"}{" "}
                  <ArrowRight size={15} />
                </button>
                <button className="linkbtn" onClick={() => navigate("profile")}>
                  查看测量和训练记录 <ChevronRight size={15} />
                </button>
                <button
                  className="linkbtn"
                  onClick={() => {
                    const assessment = assessProfile(state, day);
                    console.table(
                      assessment.sections.flatMap((section) =>
                        section.items.map((item) => ({
                          类别: section.title,
                          指标: item.label,
                          当前值: item.value,
                          状态: {
                            recorded: "已记录",
                            pending: "待核实",
                            missing: "未提供",
                          }[item.status],
                          已确认: item.confirmedValue ?? "",
                          草稿: item.draftValue ?? "",
                          评估: item.meaning,
                          变化: item.change ?? "",
                          来源: item.source,
                        })),
                      ),
                    );
                    setNote("已输出到浏览器的开发者控制台");
                  }}
                >
                  <Terminal size={15} /> 输出到浏览器控制台
                </button>
              </div>
            </>
          ) : page === "intake" ? (
            <PlanWizard
              key={
                pendingDate ? state.plan?.id + "-site-" + pendingDate : "intake"
              }
              pendingPlanDate={pendingDate}
              state={state}
              today={day}
              run={run}
              onExit={() => navigate(state.plan ? "plan" : "welcome")}
              onConfirmed={(confirmed) => {
                navigate("plan");
                setNote(
                  confirmed.mode === "guidance"
                    ? "资料已保存，暂缓排课"
                    : "训练计划已确认",
                );
              }}
            />
          ) : page === "profile" ? (
            <div className="profile-page">
              <WeekOutcome state={state} day={day} />
              <ProgressHistory state={state} day={day} />
              <ProfileInsights
                state={state}
                day={day}
                run={run}
                onOpenSession={(id) => show({ kind: "details", id })}
              />
              <MeasurementsPanel state={state} day={day} run={run} />
              <PhotoJournal day={day} generation={generation} />
            </div>
          ) : page === "welcome" ? (
            <section className="paper plan-welcome">
              <h2>
                {welcomeDraft && isSchemeConfirmed(welcomeDraft)
                  ? "方案已确认，到馆后继续"
                  : welcomeDraft
                    ? "下次从这里继续"
                    : "建立你的第一份训练计划"}
              </h2>
              {welcomeDraft && isSchemeConfirmed(welcomeDraft) ? (
                <CycleOutline draft={welcomeDraft} />
              ) : (
                <p>
                  {welcomeDraft
                    ? `已保存到第 ${welcomeDraft.step} 步，共 4 步。`
                    : "先填个人情况和可用时间，确认方案后按图核对本次需要的器材。"}
                </p>
              )}
              <button className="primary" onClick={() => navigate("intake")}>
                {welcomeDraft
                  ? [
                      "继续填写个人情况",
                      "继续确认目标和时间",
                      "继续确认训练方案",
                      "继续确认现场条件",
                    ][welcomeDraft.step - 1]
                  : "开始建档"}
                <ArrowRight size={16} />
              </button>
            </section>
          ) : page === "plan" && state.plan ? (
            <>
              <PlanOverview
                plan={state.plan}
                today={day}
                state={state}
                onConfirmEquipment={openEquipment}
              />
              <CalendarExport
                items={scheduleItems(state, day)}
                kind="plan"
                initialTime={
                  state.plan.input.timeSlot === "evening"
                    ? "19:00"
                    : state.plan.input.timeSlot === "afternoon"
                      ? "15:00"
                      : "09:00"
                }
              />
              <div className="plan-actions">
                {planExpired && (
                  <button className="primary" onClick={revisePlan}>
                    安排下个周期 <ArrowRight size={16} />
                  </button>
                )}
                {state.plan.rulesVersion >= 3 &&
                  !planExpired &&
                  !active &&
                  !last &&
                  scheduled &&
                  plan.canStart && (
                    <button className="primary" onClick={begin}>
                      开始今天的训练 <ArrowRight size={16} />
                    </button>
                  )}
                <button
                  className={
                    planExpired || (scheduled && plan.canStart)
                      ? "secondary"
                      : "primary"
                  }
                  onClick={() =>
                    navigate(
                      state.plan?.mode === "guidance" ? "knowledge" : "today",
                    )
                  }
                >
                  {state.plan.mode === "guidance"
                    ? "查看动作与知识"
                    : "查看今日训练"}{" "}
                  <ArrowRight size={16} />
                </button>
                <button
                  className="secondary"
                  onClick={() => navigate("profile")}
                >
                  我的画像与回顾 <ChevronRight size={16} />
                </button>
              </div>
            </>
          ) : page === "today" ? (
            <>
              {review && (
                <button
                  className="reviewbanner"
                  onClick={() => show({ kind: "recovery", id: review.id })}
                >
                  <HeartPulse size={21} />
                  <span>
                    <b>{due.length ? "今天的恢复回访" : "更新恢复情况"}</b>
                    <small>
                      回顾{shortDate(review.day)}的练习，调整下一课。
                    </small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              )}
              <section className="hero">
                <div className="heroimage" />
                <div className="herocontent">
                  <div className="hero-type">
                    <span className="rundot" /> {hero.status}
                  </div>
                  <h2>{hero.title}</h2>
                  <p>{hero.description}</p>
                  {!offSchedule && !last && (active || plan.canStart) && (
                    <div className="herotags">
                      <span>
                        {hasMachine ||
                        (mainActivityId &&
                          activities[mainActivityId].equipmentId !== "walk") ? (
                          <>
                            <Dumbbell size={16} />
                            {siteLabel}
                          </>
                        ) : (
                          <>
                            <Footprints size={16} />
                            {siteLabel}
                          </>
                        )}
                      </span>
                      <span>
                        <Clock3 size={16} />
                        最多 {active?.budgetMinutes ?? plan.minutes} 分钟
                      </span>
                    </div>
                  )}
                  <button
                    className="herobtn"
                    disabled={!loaded}
                    onClick={begin}
                  >
                    {hero.action}
                    <ArrowRight size={17} />
                  </button>
                </div>
              </section>
              <div className="dashboardgrid">
                {(active || (scheduled && plan.canStart && !last)) && (
                  <section className="paper flow">
                    <div className="sectionheading">
                      <ListChecks size={21} />
                      <h2>本次训练流程</h2>
                    </div>
                    <ol>
                      {courseSteps.map((s, i) => (
                        <li key={s.title}>
                          <span className="order">{"0" + (i + 1)}</span>
                          <div>
                            <h3>{s.title}</h3>
                            <p>{s.desc}</p>
                          </div>
                          <s.icon size={20} />
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
                <div className="rightstack">
                  <Schedule
                    day={day}
                    state={state}
                    onEdit={() => navigate("plan")}
                  />
                  {hasMachine && (
                    <button
                      className="tipcard"
                      onClick={() => show({ kind: "tip" })}
                    >
                      <div>
                        <span>
                          <BookOpen size={15} />
                          教练手记
                        </span>
                        <b>试做组也算完成首课吗？</b>
                      </div>
                      <ArrowDownRight size={21} />
                    </button>
                  )}
                </div>
              </div>
              {canLearn && followup && (
                <button
                  className="reviewbanner"
                  onClick={() =>
                    show({
                      kind: "activity",
                      id: followup.exerciseId as ActivityId,
                    })
                  }
                >
                  <BookOpen size={20} />
                  <span>
                    你曾想学「
                    {activities[followup.exerciseId as ActivityId].name}
                    」，现在了解一下
                  </span>
                  <ChevronRight size={18} />
                </button>
              )}
              <Proposals state={state} run={run} />
            </>
          ) : page === "knowledge" ? (
            <Library open={(id) => show({ kind: "activity", id })} />
          ) : (
            <>
              <History
                state={state}
                day={day}
                onReview={(s) => show({ kind: "recovery", id: s.id })}
                openSession={(s) => show({ kind: "details", id: s.id })}
              />
              <Proposals state={state} run={run} />
            </>
          )}
          {updated && <p className="release-update">新版已准备好。保存当前步骤后，<button className="linkbtn" onClick={()=>location.reload()}>重新载入新版</button></p>}
          <footer className="pagefoot">
            <ShieldCheck size={14} />
            {offline ? "已就绪 · 可离线训练" : "训练记录保存在本机"}{" "}
            <span>初练 · First Set</span>
          </footer>
        </main>
      </div>
      <nav className="bottomnav" aria-label="移动导航">
        {nav.map((n) => (
          <button
            key={n.key}
            className={navPage === n.key ? "selected" : ""}
            aria-current={navPage === n.key ? "page" : undefined}
            aria-label={n.name}
            onClick={() => navigate(n.key)}
          >
            <n.icon size={19} />
            {n.mobileName}
          </button>
        ))}
      </nav>
      {overlay && (
        <Modal title={modalTitle} close={close}>
          {error && (
            <div className="err" role="alert">
              {error}
            </div>
          )}
          {overlay.kind === "scope" && (
            <ScopeCheck
              returning={needsReturnCheck(state, day)}
              begin={async () => {
                if (
                  await run({
                    type: "start",
                    sessionId: uniqueId(),
                    day: overlay.day,
                    expectedPlanId: overlay.planId,
                    healthReconfirmed: true,
                  })
                )
                  show({ kind: "session" });
              }}
              adjust={() => show({ kind: "adjust" })}
            />
          )}
          {overlay.kind === "reset" && (
            <div className="formstack">
              <p>
                将删除此浏览器中「初练」的画像、建档草稿、所有计划、训练记录、测量和回访。此操作无法撤销。
              </p>
              <div className="buttonrow">
                <button
                  className="secondary"
                  disabled={resetting}
                  onClick={close}
                >
                  取消
                </button>
                <button
                  className="danger"
                  disabled={resetting}
                  onClick={() => void confirmReset(overlay.generation)}
                >
                  {resetting ? "正在重置…" : "确认重置并重新建档"}
                </button>
              </div>
            </div>
          )}
          {overlay.kind === "session" &&
            (active ? (
              <SessionView
                session={active}
                state={state}
                run={run}
                done={() => {
                  close();
                  setNote("本次记录已保存");
                }}
              />
            ) : (
              <p>本课已结束，可在训练记录中查看。</p>
            ))}
          {overlay.kind === "adjust" && (
            <AdjustForm
              state={state}
              day={day}
              run={run}
              done={() => {
                close();
                setNote("今天的安排已更新");
              }}
            />
          )}
          {overlay.kind === "recovery" && detail && (
            <RecoveryForm
              session={detail}
              day={day}
              run={run}
              done={() => {
                close();
                setNote("恢复反馈已保存，相关建议已更新");
              }}
            />
          )}
          {overlay.kind === "details" && detail && (
            <SessionDetails
              state={state}
              session={detail}
              run={run}
              day={day}
              onResume={() => show({ kind: "session" })}
              onReview={() => show({ kind: "recovery", id: detail.id })}
            />
          )}
          {overlay.kind === "activity" && (
            <ActivityDetail id={overlay.id} state={state} day={day} run={run} />
          )}
          {overlay.kind === "coach" && (
            <AskCoach
              state={state}
              day={day}
              go={(to) => {
                if (to === "adjust") {
                  if (active || scheduled) show({ kind: "adjust" });
                  else navigate("plan");
                } else navigate(to);
              }}
            />
          )}
          {overlay.kind === "tip" && (
            <div className="formstack">
              <div className="choice-summary">
                <CircleHelp />
                <div>
                  <h3>算。第一次来，学会安全开始就有收获。</h3>
                </div>
              </div>
              <p>
                试做会保留动作、实际完成量和感受。决定要不要加重时，教练只看条件可比、经你确认的正式组，并结合次日恢复。
              </p>
              <button
                className="secondary"
                onClick={() => navigate("knowledge")}
              >
                查看动作与知识 <ArrowRight size={16} />
              </button>
            </div>
          )}
        </Modal>
      )}
      {note && (
        <div role="status" className="toast">
          <Check size={16} />
          {note}
        </div>
      )}
    </div>
  );
}
