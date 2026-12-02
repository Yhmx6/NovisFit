import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEvent,
  emptyState,
  getNextStep,
  makeEvent,
  proposals,
  replay,
  stationReadiness,
} from "../src/coach.ts";
import { createOnboardingDraft } from "../src/planning.ts";
import { activities } from "../src/knowledge.ts";
import { currentStationSets, mainExercise } from "../src/sessionRules.ts";
import {
  buildMultiExerciseBlocks,
  totalBlockMinutes,
} from "../src/multiExercise.ts";
import { profileInsights } from "../src/trainingEvidence.ts";
import { profileDimensions } from "../src/profileDimensions.ts";
import { growthRoadmap } from "../src/growthRoadmap.ts";
import { practiceResult, sessionFacts, weeklyFacts } from "../src/outcomes.ts";
import { recoveryImpact } from "../src/recoveryImpact.ts";
import { nextSetGuidance } from "../src/setPreparation.ts";
import { trainingArchive, readArchive } from "../src/backup.ts";

const first = "2026-06-01",
  day = "2026-06-08",
  tomorrow = "2026-06-09";
const id = "multi-lesson";

function fixture() {
  let state = emptyState(),
    sequence = 0;
  const events = [];
  function send(command, on = day) {
    const event = makeEvent(
      command,
      "multi-" + ++sequence,
      new Date(on + "T12:00:00"),
    );
    state = applyEvent(state, event);
    events.push(event);
    return state;
  }
  const draft = {
    ...createOnboardingDraft(first),
    age: 30,
    name: "串行课测试",
    health: "ready",
    limitationsStatus: "none",
    goalStatus: "stated",
    goal: "学习全身力量练习",
    goalFocus: "strength",
    days: [1, 4],
    minutes: 45,
    weeks: 4,
    experience: "regular",
    machineExperience: "independent",
    intensityPreference: "moderate",
  };
  send({ type: "confirmScheme", draft, expectedDraftRevision: null }, first);
  send(
    {
      type: "confirmPlan",
      rulesVersion: 4,
      expectedDraftRevision: state.onboardingRevision,
      draft: {
        ...state.onboarding,
        sessionChoices: { [first]: "chest-press", [day]: "seated-row" },
        sessionReadiness: {
          [first]: { equipmentId: "chest-press", status: "ready" },
          [day]: { equipmentId: "seated-row", status: "ready" },
        },
      },
    },
    first,
  );
  const session = () => state.sessions.at(-1);
  const lesson = () => state.plan.days.find((item) => item.date === day);
  const block = () => session().blocks[session().activeBlockIndex];
  const command = (type, fields = {}) =>
    send({
      type,
      sessionId: id,
      expectedRevision: session().revision,
      ...fields,
    });
  function edit(exerciseIds) {
    send({
      type: "updateDayBlocks",
      day,
      planId: state.plan.id,
      expectedRevision: lesson().blocksRevision,
      exerciseIds,
    });
  }
  function start() {
    send({ type: "start", day, expectedPlanId: state.plan.id, sessionId: id });
  }
  function bind() {
    const exerciseId = mainExercise(session());
    const machine = activities[exerciseId].loading === "selectorized";
    command("confirmExerciseStation", {
      confirmed: true,
      station: {
        id: "本馆-" + exerciseId,
        label: activities[exerciseId].name,
        exerciseId,
        ...(machine
          ? {
              setting: "座椅 2",
              kind: "machine",
              unit: "kg",
              direction: "resistance",
              increment: 2.5,
            }
          : { setting: "舒适档", kind: "cardio", unit: "none" }),
      },
    });
  }
  function log(overrides = {}) {
    const active = session();
    const next = getNextStep(active, state);
    assert.ok(["trial", "work"].includes(next.phase));
    const timed = active.station.kind === "cardio";
    command("set", {
      setId: "row-" + (active.sets.length + 1),
      phase: next.phase,
      expectedStationId: active.station.id,
      feel: "steady",
      stability: "steady",
      pain: "none",
      load: timed ? null : active.station.exerciseId === "seated-row" ? 15 : 10,
      reps: timed ? 0 : next.targetReps[1],
      ...(timed ? { minutes: next.targetMinutes } : {}),
      ...overrides,
    });
  }
  function complete() {
    if (!session().station) bind();
    for (
      let count = 0;
      count < 8 &&
      ["trial", "work"].includes(getNextStep(session(), state).phase);
      count++
    )
      log();
    assert.equal(getNextStep(session(), state).phase, "block-complete");
    command("completeSessionBlock", { blockId: block().id });
  }
  function restored() {
    const imported = readArchive(JSON.stringify(trainingArchive(events)));
    assert.deepEqual(replay(imported.events), state);
    assert.deepEqual(applyEvent(state, events.at(-1)), state);
  }
  return {
    get state() {
      return state;
    },
    session,
    lesson,
    block,
    send,
    edit,
    start,
    bind,
    log,
    complete,
    command,
    restored,
  };
}

test("2–4 项处方在总预算内，重复动作、越界和超时组合不能生成", () => {
  for (const [preset, count] of [
    ["strength-cardio", 2],
    ["full-body", 3],
    ["full-body-cardio", 4],
  ]) {
    const blocks = buildMultiExerciseBlocks(preset, 45);
    assert.equal(blocks.length, count);
    assert.ok(totalBlockMinutes(blocks) <= 45);
    assert.equal(new Set(blocks.map((b) => b.id)).size, count);
  }
  for (const ids of [
    [],
    ["walk"],
    ["seated-row", "seated-row"],
    ["invalid", "walk"],
  ])
    assert.throws(() => buildMultiExerciseBlocks(ids, 60));
  assert.throws(() => buildMultiExerciseBlocks("full-body-cardio", 10));
});

test("核机试做后排队，返回时恢复原机和组数，重放、回访、画像共用真实实绩", () => {
  const f = fixture();
  const exercises = ["chest-press", "seated-row", "recumbent-bike"];
  f.edit(exercises);
  const original = structuredClone(f.lesson().blocks);
  f.start();
  assert.deepEqual(f.session().blocks, original);
  assert.throws(() => f.edit(["walk", "seated-row"]));
  const [push, pull, bike] = original;
  assert.throws(() => f.command("completeSessionBlock", { blockId: push.id }));
  f.bind();
  f.log();
  const firstRow = structuredClone(f.session().sets[0]);
  const oldRevision = f.session().revision;
  f.command("selectSessionBlock", { blockId: pull.id, reason: "occupied" });
  assert.deepEqual(
    f.session().blocks.map((b) => b.id),
    [pull.id, bike.id, push.id],
  );
  assert.deepEqual(f.lesson().blocks, original);
  assert.equal(getNextStep(f.session()).phase, "station");
  assert.equal(nextSetGuidance(f.session()), null);
  assert.throws(() =>
    f.command("selectSessionBlock", {
      blockId: push.id,
      reason: "manual",
      expectedRevision: oldRevision,
    }),
  );
  f.restored();
  f.complete();
  assert.equal(mainExercise(f.session()), bike.exerciseId);
  f.complete();
  assert.equal(mainExercise(f.session()), push.exerciseId);
  assert.deepEqual(f.session().station, firstRow.station);
  assert.deepEqual(currentStationSets(f.session()), [firstRow]);
  assert.equal(getNextStep(f.session()).phase, "work");
  f.complete();
  assert.equal(getNextStep(f.session()).phase, "finish");
  f.command("finish");
  const session = f.session();
  assert.deepEqual(session.sets[0], firstRow);
  assert.deepEqual(
    new Set(Object.values(session.blockStatuses)),
    new Set(["completed"]),
  );
  for (const row of session.sets)
    assert.equal(
      row.station.exerciseId,
      original.find((block) => block.id === row.blockId).exerciseId,
    );
  const insights = profileInsights(f.state, day);
  for (const [block, load] of [
    [push, 10],
    [pull, 15],
  ]) {
    const visits = insights.machines.find(
      (machine) => machine.station.exerciseId === block.exerciseId,
    ).visits;
    assert.equal(visits.length, 1);
    assert.equal(visits[0].work.length, block.workGoal);
    assert.ok(visits[0].work.every((row) => row.load === load));
  }
  assert.equal(insights.bike[0].minutes, bike.minutes);
  assert.deepEqual(insights.walk, []);
  const axes = profileDimensions(f.state, day).capability.axes;
  assert.equal(axes.find((a) => a.id === "push").work, push.workGoal);
  assert.equal(axes.find((a) => a.id === "pull").work, pull.workGoal);
  assert.equal(axes.find((a) => a.id === "cardio").minutes, bike.minutes);
  assert.equal(growthRoadmap(f.state, day).metrics.visitDays, 1);
  assert.equal(weeklyFacts(f.state, day).cycling, bike.minutes);
  assert.equal(
    sessionFacts(session).work.length,
    push.workGoal + pull.workGoal,
  );
  assert.match(practiceResult(session), /3.*3/);
  assert.deepEqual(proposals(f.state, day), []);
  for (const exercise of exercises)
    assert.equal(stationReadiness(f.state, exercise, tomorrow).canUse, false);
  f.send(
    { type: "recovery", sessionId: id, day: tomorrow, feeling: "pain" },
    tomorrow,
  );
  const impact = recoveryImpact(f.state, tomorrow);
  for (const block of original)
    assert.ok(impact.notes.some((note) => note.includes(block.title)));
  assert.deepEqual(
    profileInsights(f.state, tomorrow).recovery.map((r) => r.sessionId),
    [id],
  );
  f.restored();
});

test("任一项发生疼痛或紧急不适立即结束整课，已练实绩保留", () => {
  for (const pain of ["local", "urgent"]) {
    const f = fixture();
    f.edit(["chest-press", "seated-row", "leg-press"]);
    f.start();
    f.complete();
    const saved = structuredClone(f.session().sets);
    f.bind();
    f.log({ pain, reps: 0 });
    assert.equal(f.session().status, "stopped");
    assert.equal(getNextStep(f.session()).phase, "stopped");
    assert.deepEqual(f.session().sets.slice(0, -1), saved);
    assert.equal(f.session().sets.at(-1).station.exerciseId, "seated-row");
    const untouched = f.session().blocks.at(-1).id;
    assert.throws(() =>
      f.command("selectSessionBlock", { blockId: untouched, reason: "manual" }),
    );
    assert.throws(() =>
      f.command("skipSessionBlock", { blockId: f.block().id }),
    );
    assert.equal(f.session().blockStatuses[untouched], "pending");
    f.restored();
  }
});

test("同节课两台设备的修订和跨日进阶各自取证，跳过的动作不获得进阶", () => {
  const f = fixture();
  f.edit(["chest-press", "seated-row"]);
  f.start();
  f.complete();
  f.complete();
  f.command("finish");
  const session = f.session();
  const [push, pull] = session.blocks;
  const firstSet = session.sets.find((row) => row.phase === "work");
  const correct = {
    setId: firstSet.id,
    expectedStationId: firstSet.station.id,
    phase: "work",
    feel: "steady",
    pain: "none",
    reps: 10,
    load: 12.5,
  };
  assert.throws(() =>
    f.command("correctSet", { ...correct, blockId: pull.id }),
  );
  f.command("correctSet", correct);
  const corrected = f.session().sets.find((row) => row.id === firstSet.id);
  assert.equal(corrected.blockId, push.id);
  assert.deepEqual(corrected.station, firstSet.station);
  assert.deepEqual(
    f.session().sets.filter((row) => row.blockId === pull.id),
    session.sets.filter((row) => row.blockId === pull.id),
  );
  f.restored();

  // 连续两次到访都达到目标；即便两个动作共用同一场馆标识，也只比较各自动作的负荷。
  const sessions = [first, day].map((date) => ({
    ...session,
    id: date,
    day: date,
    endedDay: date,
    recovery: {
      day: date === first ? "2026-06-02" : tomorrow,
      feeling: "good",
    },
    blockStations: Object.fromEntries(
      Object.entries(session.blockStations).map(([key, st]) => [
        key,
        { ...st, id: "本馆常用机" },
      ]),
    ),
    sets: session.sets.map((row) => ({
      ...row,
      station: { ...row.station, id: "本馆常用机" },
    })),
  }));
  const earned = () => proposals({ ...f.state, sessions }, tomorrow);
  assert.deepEqual(
    earned().map((p) => [p.exerciseId, p.from, p.to]),
    [
      [push.exerciseId, 10, 12.5],
      [pull.exerciseId, 15, 17.5],
    ],
  );
  sessions[1].blockStatuses = {
    ...session.blockStatuses,
    [push.id]: "skipped",
  };
  assert.deepEqual(
    earned().map((p) => p.exerciseId),
    [pull.exerciseId],
  );
});

test("手动切项与跳过不生成实绩，旧单项课程仍沿用原始命令与存档格式", () => {
  const f = fixture();
  const original = structuredClone(f.lesson());
  f.edit(["chest-press", "walk"]);
  f.edit([]);
  assert.equal(f.lesson().blocks, undefined);
  f.start();
  assert.equal(Object.hasOwn(f.session(), "blocks"), false);
  assert.equal(
    mainExercise(f.session()),
    original.items.find((i) => i.kind !== "warmup").exerciseId,
  );
  f.bind();
  f.log();
  assert.equal(Object.hasOwn(f.session().sets[0], "blockId"), false);
  const one = {
    ...f.session(),
    blocks: [buildMultiExerciseBlocks("full-body", 45)[0]],
  };
  assert.equal(mainExercise(one), mainExercise(f.session()));
  assert.deepEqual(getNextStep(one), getNextStep(f.session()));
  f.command("finish");
  f.restored();

  const g = fixture();
  g.edit(["chest-press", "walk"]);
  g.start();
  const [firstBlock, secondBlock] = g.session().blocks;
  g.command("selectSessionBlock", {
    blockId: secondBlock.id,
    reason: "manual",
  });
  g.command("skipSessionBlock", { blockId: secondBlock.id });
  assert.equal(mainExercise(g.session()), firstBlock.exerciseId);
  g.command("skipSessionBlock", { blockId: firstBlock.id });
  assert.equal(getNextStep(g.session()).phase, "finish");
  g.command("finish");
  assert.deepEqual(g.session().sets, []);
  assert.equal(profileInsights(g.state, tomorrow).pendingRecovery.length, 0);
  g.restored();
});

test("开练后遇临时缩时，保留已有组和设备并按剩余预算收尾", () => {
  const f = fixture();
  f.edit(["chest-press", "seated-row", "recumbent-bike"]);
  f.start();
  f.complete();
  const recorded = structuredClone(f.session().sets);
  const devices = structuredClone(f.session().blockStations);
  f.send({ type: "reschedule", day, reason: "time" });
  const session = f.session();
  assert.equal(session.budgetMinutes, 15);
  assert.equal(session.mode, "short");
  assert.deepEqual(session.sets, recorded);
  assert.deepEqual(session.blockStations, devices);
  assert.equal(session.blockStatuses[session.blocks[0].id], "completed");
  assert.equal(session.blockStatuses[session.blocks[2].id], "skipped");
  assert.equal(getNextStep(session).phase, "finish");
  f.restored();
});
