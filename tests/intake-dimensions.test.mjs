import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEvent, emptyState, makeEvent, replay } from "../src/coach.ts";
import { readArchive, trainingArchive } from "../src/backup.ts";
import {
  checkOnboardingStep,
  createOnboardingDraft,
  draftForEditing,
  resumeOnboardingDraft,
} from "../src/planning.ts";
import { postureCueForActivity } from "../src/intakePreferences.ts";

const day = "2026-06-01";
const now = new Date(day + "T12:00:00");
const answers = {
  bodyStatus: "obese",
  postureConcerns: ["rounded-shoulders", "knee-valgus"],
  sleepQuality: "poor",
};

function confirmPlan(assessment = {}) {
  let state = emptyState();
  const events = [];
  function put(command) {
    const event = makeEvent(command, "intake-" + events.length, now);
    state = applyEvent(state, event);
    events.push(event);
  }
  const draft = {
    ...createOnboardingDraft(day),
    ...assessment,
    adult: true,
    health: "ready",
    limitationsStatus: "none",
    goal: "独立训练",
    goalStatus: "stated",
    goalFocus: "strength",
    frequency: 1,
    days: [1],
    minutes: 25,
  };
  put({ type: "saveOnboarding", draft });
  assert.deepEqual(resumeOnboardingDraft(state.onboarding), state.onboarding);
  put({ type: "confirmScheme", draft: state.onboarding });
  put({
    type: "confirmPlan",
    draft: {
      ...state.onboarding,
      sessionChoices: { [day]: "chest-press" },
      sessionReadiness: {
        [day]: { equipmentId: "chest-press", status: "ready" },
      },
    },
  });
  const imported = readArchive(JSON.stringify(trainingArchive(events)));
  assert.deepEqual(replay(imported.events), state);
  return state;
}

test("自评从建档草稿保存到已确认画像，备份回放和修改资料保留本人答案", () => {
  const state = confirmPlan(answers);
  const previous = confirmPlan();
  for (const [key, value] of Object.entries(answers)) {
    assert.deepEqual(state.profile[key], value);
    assert.deepEqual(state.plan.input[key], value);
    assert.deepEqual(draftForEditing(state, day)[key], value);
    assert.deepEqual(createOnboardingDraft(day, state.profile)[key], value);
    assert.equal(Object.hasOwn(previous.profile, key), false);
    assert.equal(Object.hasOwn(previous.plan.input, key), false);
  }
  assert.equal(state.plan.mode, "training");
  assert.deepEqual(state.plan.days, previous.plan.days);
  assert.notEqual(
    state.profile.postureConcerns,
    state.plan.input.postureConcerns,
  );
});

test("缺少自评字段的旧建档事件仍能恢复与编辑，无答案不会被推定为正常或没有关注点", () => {
  const draft = { ...createOnboardingDraft(day), wizardVersion: 2, step: 1 };
  const event = makeEvent({ type: "saveOnboarding", draft }, "previous", now);
  const state = replay(
    readArchive(JSON.stringify(trainingArchive([event]))).events,
  );
  const editing = draftForEditing(state, day);
  assert.equal(editing.wizardVersion, 4);
  assert.equal(checkOnboardingStep(editing, 1), null);
  for (const key of Object.keys(answers)) assert.equal(editing[key], undefined);
});

test("无效的自评值和互斥体态选项无法写入档案", () => {
  for (const invalid of [
    { bodyStatus: "wrong" },
    { sleepQuality: 3 },
    { postureConcerns: "none" },
    { postureConcerns: ["other"] },
    { postureConcerns: ["none", "unsure"] },
    { postureConcerns: ["rounded-shoulders", "none"] },
    { postureConcerns: ["knee-valgus", "knee-valgus"] },
  ]) {
    const draft = { ...createOnboardingDraft(day), ...invalid };
    assert.ok(checkOnboardingStep(draft, 1));
    const event = makeEvent({ type: "saveOnboarding", draft }, "invalid", now);
    assert.throws(() => applyEvent(emptyState(), event), /核对|单独选择/);
    assert.throws(
      () => readArchive(JSON.stringify(trainingArchive([event]))),
      /无法按顺序回放/,
    );
  }
});

test("体态动作提示只选与本人所选关注点和当堂动作同时相关的提示", () => {
  assert.match(
    postureCueForActivity(answers.postureConcerns, "chest-press"),
    /肩/,
  );
  assert.match(
    postureCueForActivity(answers.postureConcerns, "leg-press"),
    /膝/,
  );
  assert.equal(postureCueForActivity(["none"], "leg-press"), undefined);
  assert.equal(
    postureCueForActivity(["knee-valgus"], "chest-press"),
    undefined,
  );
});
