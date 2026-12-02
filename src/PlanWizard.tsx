import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CoachState } from "./coach";
import { uniqueId, type Run } from "./common";
import { BodyFields, ScheduleFields } from "./IntakeFields";
import { EquipmentFields } from "./EquipmentFields";
import { SchemeSummary } from "./SchemeSummary";
import { ReportImport } from "./ReportImport";
import { Modal } from "./Modal";
import { PhotoJournal } from "./PhotoJournal";
import type { ConfirmedReport } from "./reportFields";
import {
  buildTrainingScheme,
  checkOnboardingStep,
  draftForEditing,
  generatePlan,
  isSchemeConfirmed,
  resolvePendingPlanSlots,
  resolveSchemeEquipment,
  withEquipmentContext,
  type OnboardingDraft,
  type TrainingPlan,
} from "./planning";
import { coachGeneration, loadCoach } from "./storage";
import "./onboarding.css";

export { ProfileSummary } from "./IntakeFields";
const steps = ["个人情况", "目标时间", "确认方案", "到馆核对"];
const stepGuidance = {
  1: "我是你的 NovisFit 私教。先聊聊你平时怎么活动、今天感觉怎样，手边没有的数据可以以后补。",
  2: "这段时间你最想做成什么？选个目标，再告诉我哪几天有空，我来安排一周怎么练。",
  3: "一起看看你的目标和时间能排出哪些课。可以回上一步调整，合适再确认。",
  4: "我们一起认认器材，选好就能看到这堂课怎么练。",
};
type SaveStatus = "idle" | "saving" | "saved" | "failed" | "conflict";

interface WizardProps {
  state: CoachState;
  run: Run;
  today: string;
  onExit: () => void;
  onConfirmed: (plan: TrainingPlan) => void;
  pendingPlanDate?: string;
}
export function PlanWizard({
  state,
  run,
  today,
  onExit,
  onConfirmed,
  pendingPlanDate,
}: WizardProps) {
  const [targetPlan] = useState(() => (pendingPlanDate ? state.plan : null));
  const [draft, setDraft] = useState<OnboardingDraft>(() =>
    targetPlan
      ? {
          ...(targetPlan.rulesVersion === 4
            ? withEquipmentContext(structuredClone(targetPlan.input), state)
            : structuredClone(targetPlan.input)),
          step: 4,
        }
      : draftForEditing(state, today),
  );
  const [error, setError] = useState("");
  const [status, setStatus] = useState<SaveStatus>(
    targetPlan || state.onboarding ? "saved" : "idle",
  );
  const [busy, setBusy] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const lockedAction = useRef(false);
  const latest = useRef(draft);
  const saved = useRef(targetPlan ? draft : state.onboarding);
  const revision = useRef(
    targetPlan
      ? (targetPlan.siteRevision ?? targetPlan.id)
      : (state.onboardingRevision ?? null),
  );
  const conflict = useRef(false);
  const pending = useRef<OnboardingDraft | null>(null);
  const writing = useRef<Promise<boolean> | null>(null);
  const reportRequest = useRef<{ key: string; id: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousPane = useRef(draft.step);
  useEffect(() => {
    if (previousPane.current !== draft.step) heading.current?.focus();
    previousPane.current = draft.step;
  }, [draft.step]);

  async function reportFailure() {
    const current = await loadCoach().catch(() => null);
    const changed =
      current &&
      (targetPlan
        ? current.plan?.id !== targetPlan.id ||
          (current.plan?.siteRevision ?? current.plan?.id) !== revision.current
        : (current.onboardingRevision ?? null) !== revision.current ||
          (latest.current.basedOnPlanId !== undefined &&
            latest.current.basedOnPlanId !== (current.plan?.id ?? null)));
    if (changed) {
      conflict.current = true;
      pending.current = null;
      setStatus("conflict");
    } else setStatus("failed");
  }
  function persist(next: OnboardingDraft): Promise<boolean> {
    if (conflict.current) return Promise.resolve(false);
    if (!writing.current && saved.current === next)
      return Promise.resolve(true);
    pending.current = next;
    if (writing.current) return writing.current;
    setStatus("saving");
    writing.current = (async () => {
      try {
        while (pending.current) {
          const snapshot = pending.current;
          pending.current = null;
          if (snapshot === saved.current) continue;
          const result = targetPlan
            ? await run({
                type: "resolvePlanEquipment",
                planId: targetPlan.id,
                expectedSiteRevision: revision.current ?? targetPlan.id,
                date: pendingPlanDate,
                saveOnly: true,
                draft: snapshot,
              })
            : await run({
                type: "saveOnboarding",
                draft: snapshot,
                expectedDraftRevision: revision.current,
              });
          if (!result) {
            await reportFailure();
            return false;
          }
          revision.current = targetPlan
            ? (result.plan?.siteRevision ?? result.plan?.id ?? null)
            : (result.onboardingRevision ?? null);
          saved.current = snapshot;
        }
        setStatus("saved");
        return true;
      } catch {
        await reportFailure();
        return false;
      }
    })().finally(() => {
      writing.current = null;
    });
    return writing.current;
  }
  function change(patch: Partial<OnboardingDraft>) {
    if (conflict.current || lockedAction.current) return;
    const next = { ...latest.current, ...patch };
    if (!targetPlan && next.schemeConfirmation && !isSchemeConfirmed(next)) {
      delete next.schemeConfirmation;
      delete next.sessionAlternatives;
      delete next.sessionChoices;
      delete next.sessionReadiness;
      if (next.step === 4) next.step = 3;
    }
    latest.current = next;
    setDraft(next);
    setError("");
    void persist(next);
  }
  async function applyReport(report: ConfirmedReport) {
    if (conflict.current || lockedAction.current) return false;
    const patch: Partial<OnboardingDraft> = {};
    for (const field of ["weightKg", "waistCm", "bodyFatPct"] as const) {
      const value = report[field];
      if (value !== null) patch[field] = value;
    }
    const candidate = { ...latest.current, ...patch };
    const invalid = checkOnboardingStep(candidate, 1);
    if (invalid) {
      setError(invalid);
      return false;
    }
    change(patch);
    if (!(await persist(latest.current))) return false;
    const { source, device = "", ...values } = report;
    const match = state.measurements.some(
      (row) =>
        row.day === values.day &&
        row.device === device &&
        row.source === source &&
        row.weightKg === values.weightKg &&
        row.bodyFatPct === values.bodyFatPct &&
        row.waistCm === values.waistCm,
    );
    if (match) return true;
    const key = JSON.stringify(report);
    if (reportRequest.current?.key !== key)
      reportRequest.current = { key, id: uniqueId() };
    const { id } = reportRequest.current;
    return Boolean(
      await run(
        {
          type: "recordMeasurement",
          id,
          expectedRevision: null,
          values: { ...values, device, source },
        },
        id,
      ),
    );
  }
  async function commit(action: "leave" | "scheme" | "plan") {
    if (lockedAction.current || conflict.current) return;
    lockedAction.current = true;
    setBusy(true);
    setError("");
    try {
      const snapshot = latest.current;
      if (!(await persist(snapshot))) return;
      if (action === "leave") {
        onExit();
        return;
      }
      if (action === "scheme") {
        const result = await run({
          type: "confirmScheme",
          draft: snapshot,
          expectedDraftRevision: revision.current,
        });
        if (result?.onboarding && isSchemeConfirmed(result.onboarding)) {
          revision.current = result.onboardingRevision ?? null;
          latest.current = saved.current = result.onboarding;
          setDraft(result.onboarding);
          setStatus("saved");
          return;
        }
      } else {
        const result = targetPlan
          ? await run({
              type: "resolvePlanEquipment",
              planId: targetPlan.id,
              expectedSiteRevision: revision.current ?? targetPlan.id,
              date: pendingPlanDate,
              draft: snapshot,
            })
          : await run({
              type: "confirmPlan",
              draft: snapshot,
              expectedDraftRevision: revision.current,
              rulesVersion: snapshot.wizardVersion === 4 ? 4 : 3,
            });
        if (result?.plan) {
          onConfirmed(result.plan);
          return;
        }
      }
      await reportFailure();
      if (!conflict.current) setError("未能确认。请核对所填内容后重试。");
    } catch {
      await reportFailure();
      if (!conflict.current) setError("这次操作未完成，请重试。");
    } finally {
      lockedAction.current = false;
      setBusy(false);
    }
  }

  const scheme = buildTrainingScheme(draft);
  const confirmed = isSchemeConfirmed(draft);
  const resolved =
    draft.step === 4 ? resolveSchemeEquipment(draft, today) : null;
  const safety = resolved?.safetyPending ?? [];
  const slot = pendingPlanDate
    ? resolved?.days.find((row) => row.date === pendingPlanDate)
    : resolved?.days.find((row) => row.date === resolved.firstDate);
  const pendingSlotStillExists =
    !targetPlan ||
    (state.plan?.id === targetPlan.id &&
      state.plan.pendingSlots?.some(
        (s) => s.date === pendingPlanDate && !s.closed && s.date >= today,
      ));
  const canFinalize = Boolean(
    slot?.status === "ready" &&
    pendingSlotStillExists &&
    (targetPlan || resolved?.canFinalize),
  );
  let preview = null;
  let previewError = "";
  if (canFinalize && slot) {
    try {
      const plan = targetPlan
        ? resolvePendingPlanSlots(
            targetPlan,
            draft,
            today,
            "preview",
            false,
            slot.date,
          )
        : generatePlan(
            draft,
            "preview",
            draft.wizardVersion === 4 ? 4 : 3,
            today,
          );
      preview = plan.days.find((d) => d.date === slot.date) ?? null;
    } catch (cause) {
      previewError =
        cause instanceof Error ? cause.message : "请核对课程资料。";
    }
  }
  const locked = busy || status === "conflict";
  const expired =
    !targetPlan &&
    scheme.slots.length > 0 &&
    !scheme.slots.some((row) => row.date >= today);
  const incomplete = draft.step === 3 && (!scheme.canConfirm || expired);
  const saveInstead =
    incomplete || (draft.step === 4 && (!canFinalize || !preview));
  const choosingMachine =
    draft.step === 4 &&
    draft.wizardVersion === 4 &&
    slot?.choiceRequired &&
    !slot.selected &&
    !safety.length &&
    pendingSlotStillExists;
  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (draft.step === 1 || draft.step === 2) {
      const invalid = checkOnboardingStep(draft, draft.step);
      if (invalid) {
        setError(invalid);
        return;
      }
      change({ step: draft.step === 1 ? 2 : 3 });
    } else if (saveInstead) void commit("leave");
    else if (draft.step === 3 && confirmed) change({ step: 4 });
    else void commit(draft.step === 3 ? "scheme" : "plan");
  }
  const title =
    draft.step === 1
      ? "先了解你的身体状况"
      : draft.step === 2
        ? "你想练什么，什么时候有空？"
        : draft.step === 3
          ? confirmed
            ? "你已确认的训练方案"
            : "看看这份训练方案"
          : safety.length
            ? "开课前，先核对身体情况"
            : targetPlan
              ? "核对这堂课的现场条件"
              : "到馆后，核对第一堂课";
  const primary =
    draft.step === 1
      ? "下一步 · 填写目标与时间"
      : draft.step === 2
        ? "查看训练方案"
        : draft.step === 3
          ? incomplete
            ? "保存草案，稍后补充"
            : confirmed
              ? "继续核对现场条件"
              : "确认这份训练方案"
          : saveInstead
            ? targetPlan
              ? pendingSlotStillExists
                ? "保留进度，返回计划"
                : "返回当前计划"
              : safety.length
                ? "保留方案，稍后核对身体情况"
                : "保留已确认方案，稍后到馆"
            : targetPlan
              ? "确认并更新这堂课"
              : "确认并查看第一堂课";
  return (
    <section className="plan-wizard" aria-label="训练建档">
      {!targetPlan && (
        <ol className="intake-progress" aria-label="建档进度">
          {steps.map((label, index) => (
            <li
              key={label}
              aria-current={draft.step === index + 1 ? "step" : undefined}
              className={draft.step > index + 1 ? "complete" : ""}
            >
              {index + 1} · {label}
            </li>
          ))}
        </ol>
      )}
      <form className="paper formstack" onSubmit={advance} noValidate>
        <h2 tabIndex={-1} ref={heading} className="intake-heading">
          {title}
        </h2>
        <p className="intake-coach-guide">
          {draft.step === 4 && safety.length
            ? "我们先把身体情况核对清楚。你可以保存方案，等准备好再到馆。"
            : stepGuidance[draft.step]}
        </p>
        <fieldset className="intake-section" disabled={locked}>
          <legend className="intake-sr-only">{steps[draft.step - 1]}</legend>
          {draft.step === 1 && (
            <>
              <BodyFields draft={draft} change={change} />
              <details className="intake-disclosure">
                <summary>从已有体测报告补充数据（选填）</summary>
                <p className="intake-copy">
                  确认后的数值会填进档案，同时保留测量日期和来源。
                </p>
                <ReportImport today={today} apply={applyReport} />
              </details>
              <details className="intake-disclosure">
                <summary>正面 / 侧面全身照记录（选填）</summary>
                <p className="intake-copy">
                  想留个起点的话，可以选正面或侧面全身照，在本机裁去脸部，再用口令加密保存。今天可以跳过，随时到「画像
                  → 照片日记」补充。
                </p>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setShowPhotos(true)}
                >
                  打开照片日记
                </button>
              </details>
            </>
          )}
          {draft.step === 2 && <ScheduleFields draft={draft} change={change} />}
          {draft.step === 3 && (
            <>
              <SchemeSummary draft={draft} today={today} />
              {expired && (
                <p className="cycle-pending">
                  原定的训练日期已过。改一下开始日期，就能重新安排。
                </p>
              )}
              {incomplete && (
                <button
                  type="button"
                  className="textbtn intake-inline"
                  onClick={() => change({ step: 2 })}
                >
                  补充目标与时间
                </button>
              )}
            </>
          )}
          {draft.step === 4 && (
            <>
              {Boolean(pendingSlotStillExists) && slot && !safety.length && (
                <EquipmentFields
                  draft={draft}
                  change={change}
                  slot={slot}
                  confirmedLesson={preview}
                />
              )}
              {!pendingSlotStillExists && (
                <p>这堂课的状态已经更新，返回当前计划查看安排。</p>
              )}
              {slot && !slot.timeFits && !targetPlan && !safety.length && (
                <button
                  type="button"
                  className="textbtn intake-inline"
                  onClick={() => change({ step: 2 })}
                >
                  修改可用时间
                </button>
              )}
              {expired && (
                <div className="cycle-pending">
                  <p>
                    原定的训练日期已过。可以更新开始日期，保留原来的目标和资料。
                  </p>
                  <button
                    type="button"
                    className="textbtn"
                    onClick={() => change({ step: 2 })}
                  >
                    调整训练日期
                  </button>
                </div>
              )}
              {safety.length > 0 && (
                <div className="cycle-pending">
                  <h3>开课前还需补充</h3>
                  <ul>
                    {safety.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                  {!targetPlan && (
                    <button
                      type="button"
                      className="textbtn"
                      onClick={() => change({ step: 1 })}
                    >
                      核对个人情况
                    </button>
                  )}
                </div>
              )}
              <details className="intake-disclosure">
                <summary>查看已确认的方案</summary>
                <SchemeSummary draft={draft} today={today} />
              </details>
            </>
          )}
        </fieldset>
        {(error || previewError) && (
          <p role="alert" className="err">
            {error || previewError}
          </p>
        )}
        {status === "failed" && (
          <div role="alert" className="intake-save-failed">
            刚才的修改未能保存到本机。
            <button
              type="button"
              className="textbtn"
              onClick={() => void persist(latest.current)}
            >
              重试保存
            </button>
          </div>
        )}
        {status === "conflict" && (
          <div role="alert" className="intake-save-failed">
            另一标签页已更新了这份资料。刷新后可查看最新版本。
            <button
              type="button"
              className="textbtn"
              onClick={() => window.location.reload()}
            >
              刷新并载入最新版本
            </button>
          </div>
        )}
        <div className="intake-footer">
          <button
            type="submit"
            className={choosingMachine ? "secondary" : "primary"}
            disabled={locked}
          >
            {primary}
          </button>
          {!targetPlan && draft.step > 1 && (
            <button
              type="button"
              className="textbtn"
              disabled={locked}
              onClick={() =>
                change({ step: (draft.step - 1) as OnboardingDraft["step"] })
              }
            >
              上一步
            </button>
          )}
          {!saveInstead && (
            <button
              type="button"
              className="textbtn"
              disabled={locked}
              onClick={() => void commit("leave")}
            >
              {targetPlan ? "稍后再确认" : "保存并退出"}
            </button>
          )}
        </div>
        <span className="intake-save-status" aria-live="polite">
          {status === "saving"
            ? "正在保存到本机…"
            : status === "saved"
              ? "已保存在本机"
              : ""}
        </span>
      </form>
      {showPhotos && (
        <Modal title="记录正面或侧面全身照" close={() => setShowPhotos(false)}>
          <PhotoJournal
            day={today}
            generation={coachGeneration(state)}
            initiallyOpen
          />
        </Modal>
      )}
    </section>
  );
}
