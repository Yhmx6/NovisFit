import test from "node:test";
import assert from "node:assert/strict";
import { applyEvent, emptyState, makeEvent, replay } from "../src/coach.ts";

const day = "2026-12-01";
const values = {
  day,
  weightKg: null,
  waistCm: 81.5,
  bodyFatPct: null,
  device: "卷尺，晨起",
};
function measured(input, revision, id) {
  return makeEvent(
    {
      type: "recordMeasurement",
      id: "waist-1",
      expectedRevision: revision,
      values: input,
    },
    id,
    new Date(day + "T12:00:00"),
  );
}
test("身体指标允许单项记录、可更正和重放；同时修改时保留先保存的值", () => {
  const initial = measured(values, null, "measurement-1");
  const correction = measured(
    { ...values, waistCm: 82 },
    initial.id,
    "measurement-2",
  );
  const state = replay([initial, correction]);
  assert.equal(state.measurements.length, 1);
  assert.equal(state.measurements[0].waistCm, 82);
  assert.equal(state.measurements[0].weightKg, null);
  assert.equal(state.measurements[0].device, "卷尺，晨起");
  assert.equal(state.plan, null);
  assert.equal(applyEvent(state, correction), state);
  assert.throws(
    () => applyEvent(state, measured(values, initial.id, "other-edit")),
    /更新/,
  );
});
test("拒绝空白、无效日期、未来日期和无效读数", () => {
  for (const v of [
    { ...values, waistCm: null },
    { ...values, day: "2026-11-31" },
    { ...values, day: "2027-01-01" },
    { ...values, bodyFatPct: 101 },
    { ...values, weightKg: NaN },
  ]) {
    assert.throws(() => applyEvent(emptyState(), measured(v, null, "invalid")));
  }
});
