import { applyEvent, emptyState, makeEvent } from "../../src/coach.ts";
import { nextDay } from "../../src/common.ts";
import { createOnboardingDraft } from "../../src/planning.ts";

export const planStart = "2026-11-23";
export const reviewDay = "2026-11-27";

// 用真实记组与回访事件建立训练经历。这个样本已练过推、拉、核心和有氧，下肢覆盖为零。
export function weekUpgradeFixture({
  historyWeeks = 2,
  days = [1, 4],
  minutes = 45,
  weeks = 1,
} = {}) {
  const events = [];
  let state = emptyState();
  const send = (command, day = reviewDay) => {
    const event = makeEvent(
      command,
      "week-" + (events.length + 1),
      new Date(day + "T12:00:00"),
    );
    state = applyEvent(state, event);
    events.push(event);
    return state;
  };
  const historyStart = nextDay(planStart, -historyWeeks * 7);
  send(
    {
      type: "profile",
      name: "周计划样本",
      goal: "练习全身力量",
      days,
      minutes,
    },
    historyStart,
  );
  const rotation = ["wall-pushup", "seated-row", "walk", "wall-pushup"];
  for (let visit = 0; visit < historyWeeks * 2; visit++) {
    const date = nextDay(
      historyStart,
      Math.floor(visit / 2) * 7 + (visit % 2) * 3,
    );
    const sessionId = "history-" + date;
    const exerciseId = rotation[visit % rotation.length];
    const timed = exerciseId === "walk";
    const machine = exerciseId === "seated-row";
    send({ type: "start", day: date, sessionId }, date);
    send(
      {
        type: "station",
        sessionId,
        station: {
          id: exerciseId,
          label: exerciseId,
          exerciseId,
          kind: machine ? "machine" : timed ? "cardio" : "bodyweight",
          setting: machine ? "座椅 2" : "",
          unit: machine ? "kg" : "none",
          ...(machine ? { direction: "resistance", increment: 2.5 } : {}),
        },
      },
      date,
    );
    for (const phase of timed ? ["work"] : ["trial", "work"]) {
      send(
        {
          type: "set",
          sessionId,
          setId: sessionId + phase,
          phase,
          reps: timed ? 0 : phase === "trial" ? 3 : 8,
          load: machine ? 5 : null,
          ...(timed ? { minutes: 7 } : {}),
          feel: "steady",
          pain: "none",
        },
        date,
      );
    }
    send({ type: "finish", sessionId }, date);
    const recoveryDay = nextDay(date);
    send(
      { type: "recovery", sessionId, day: recoveryDay, feeling: "good" },
      recoveryDay,
    );
  }
  const draft = {
    ...createOnboardingDraft(planStart),
    name: "周计划样本",
    age: 30,
    health: "ready",
    limitationsStatus: "none",
    goalStatus: "stated",
    goal: "练习全身力量",
    goalFocus: "strength",
    experience: "regular",
    machineExperience: "independent",
    intensityPreference: "moderate",
    timeSlot: "evening",
    frequency: days.length,
    days,
    minutes,
    weeks,
  };
  send(
    { type: "confirmScheme", draft, expectedDraftRevision: null },
    planStart,
  );
  send(
    {
      type: "confirmPlan",
      expectedDraftRevision: state.onboardingRevision,
      rulesVersion: 4,
      draft: {
        ...state.onboarding,
        siteReadiness: {
          wall: "ready",
          chair: "ready",
          walk: "ready",
          "leg-press": "ready",
          "leg-extension": "ready",
          "seated-row": "ready",
          "lat-pulldown": "ready",
          "chest-press": "ready",
          "pec-fly": "ready",
          "recumbent-bike": "ready",
        },
        sessionChoices: { [planStart]: "chest-press" },
        sessionReadiness: {
          [planStart]: { equipmentId: "chest-press", status: "ready" },
        },
      },
    },
    planStart,
  );
  return {
    get state() {
      return state;
    },
    events,
    send,
  };
}
