import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareEquipmentDifficulty,
  equipmentCatalog,
} from "../src/equipmentCatalog.ts";
import { previewEquipmentLesson } from "../src/equipmentPlan.ts";
import { activities } from "../src/knowledge.ts";
import {
  confirmSchemeDraft,
  createOnboardingDraft,
  generatePlan,
  resolveSchemeEquipment,
} from "../src/planning.ts";

const monday = "2026-11-30";
function draft(extra = {}) {
  return confirmSchemeDraft(
    {
      ...createOnboardingDraft(monday),
      adult: true,
      health: "ready",
      limitationsStatus: "none",
      goal: "能独立完成一次练习",
      goalStatus: "stated",
      goalFocus: "strength",
      days: [1, 3, 5],
      frequency: 3,
      weeks: 4,
      minutes: 20,
      ...extra,
    },
    "approved",
    monday,
  );
}

test("十二项器材的上手分级、星数和理由齐全", () => {
  const groups = [
    [
      "walk",
      "recumbent-bike",
      "chest-press",
      "seated-row",
      "leg-press",
      "chair",
      "wall",
    ],
    ["treadmill", "pec-fly", "lat-pulldown", "leg-extension"],
    ["dumbbells"],
  ];
  assert.deepEqual(Object.keys(equipmentCatalog).sort(), groups.flat().sort());
  groups.forEach((ids, index) => {
    for (const id of ids) {
      const card = equipmentCatalog[id];
      assert.equal(card.difficulty, index + 1, id);
      assert.ok(
        card.difficultyLabel.startsWith("⭐".repeat(index + 1) + " "),
        id,
      );
      assert.ok(card.difficultyNote.trim().length > 5, id);
    }
  });
  assert.deepEqual(
    ["dumbbells", "treadmill", "walk"].sort(compareEquipmentDifficulty),
    ["walk", "treadmill", "dumbbells"],
  );
});

test("同一推荐组内缺省由易至难，明确的熟悉度优先，仍需本人选择", () => {
  const input = draft();
  const { days } = resolveSchemeEquipment(input);
  for (const slot of days) {
    for (const ids of [slot.machineOptions, slot.fallbackOptions]) {
      const levels = ids.map(
        (id) => equipmentCatalog[activities[id].equipmentId].difficulty,
      );
      assert.deepEqual(
        levels,
        [...levels].sort((a, b) => a - b),
        slot.date,
      );
    }
  }
  const pull = days.find((slot) => slot.focus === "pull");
  assert.deepEqual(pull.fallbackOptions, ["walk", "dumbbell-curl"]);
  const familiar = resolveSchemeEquipment({
    ...input,
    equipmentExperience: { "pec-fly": "ready" },
  }).days[0];
  assert.deepEqual(familiar.machineOptions, ["pec-fly", "chest-press"]);
  assert.equal(familiar.selected, null);
  assert.equal(previewEquipmentLesson(input, familiar), null);
});

test("核对前的预览与正式课同源，预览不改变现场状态或放行开课", () => {
  for (const [id, extra] of [
    ["pec-fly", { minutes: 6 }],
    [
      "wall-pushup",
      { minutes: 12, experience: "regular", intensityPreference: "moderate" },
    ],
    ["treadmill-walk", { goalFocus: "endurance", experience: "returning" }],
    ["recumbent-bike", { goalFocus: "familiarize", experience: "regular" }],
    ["walk", { walkFirstVisit: true, minutes: 8 }],
  ]) {
    const input = { ...draft(extra), sessionChoices: { [monday]: id } };
    const slot = resolveSchemeEquipment(input).days[0];
    assert.equal(slot.status, "pending");
    const preview = previewEquipmentLesson(input, slot);
    assert.ok(preview && preview.minutes <= input.minutes, id);
    assert.equal(slot.chosen, null);
    assert.equal(input.sessionReadiness, undefined);
    assert.throws(() => generatePlan(input));
    const ready = {
      ...input,
      sessionReadiness: {
        [monday]: { equipmentId: activities[id].equipmentId, status: "ready" },
      },
    };
    const plan = generatePlan(ready);
    assert.deepEqual(preview, plan.days[0], id);
  }
  const short = {
    ...draft({ minutes: 5 }),
    sessionChoices: { [monday]: "chest-press" },
  };
  assert.equal(
    previewEquipmentLesson(short, resolveSchemeEquipment(short).days[0]),
    null,
  );
});
