import assert from "node:assert/strict";
import {applyEvent, emptyState, makeEvent, replay} from "../src/coach.ts";
import {createOnboardingDraft, resolveSchemeEquipment} from "../src/planning.ts";
import {activities} from "../src/knowledge.ts";

const first = "2026-06-01";
const events = [];
let state = emptyState();
function record(day, command) {
  const event = makeEvent(command, "field-" + (events.length+1), new Date(day + "T12:00:00"));
  state = applyEvent(state, event);
  events.push(event);
}
function choose(draft, date, id) {
  return { ...draft, sessionChoices: { ...draft.sessionChoices, [date]:id },
    sessionReadiness: { ...draft.sessionReadiness, [date]: { equipmentId: activities[id].equipmentId, status:"ready" } } };
}
const draft = {...createOnboardingDraft(first), adult:true, health:"ready", limitationsStatus:"none",
  goal:"能自己练胸背", goalStatus:"stated", goalFocus:"strength", frequency:3,
  days:[1,3,5], minutes:25, weeks:4};
record(first,{type:"confirmScheme",draft});
const schedule = resolveSchemeEquipment(state.onboarding).days;
const day = schedule[0];
assert.deepEqual(day.machineOptions, ["chest-press","pec-fly"]);
assert.equal(day.chosen,null);
console.log("现场回放 1  胸部课先展示推胸机、夹胸机，两台都等本人确认。");
record(first,{type:"confirmPlan",draft:choose(state.onboarding,first,"pec-fly"),
  expectedDraftRevision:state.onboardingRevision});
const original=structuredClone(state.plan.days[0]);
assert.ok(original.items.some(item=>item.exerciseId==="pec-fly"));
assert.ok(!original.items.some(item=>item.exerciseId==="chest-press"));
assert.equal(state.plan.days.length,1);
console.log("现场回放 2  推胸机被占，只选夹胸机。首课使用夹胸动作，其他日期继续保留待选。");
const repeat=schedule.slice(1).find(slot=>slot.machineOptions.includes("chest-press"));
assert.ok(repeat);
record(repeat.date,{type:"resolvePlanEquipment",planId:state.plan.id,date:repeat.date,
  expectedSiteRevision:state.plan.siteRevision??state.plan.id,
  draft:choose(state.plan.input,repeat.date,"chest-press")});
const second=state.plan.days.find(s=>s.date===repeat.date);
assert.ok(second.items.some(item=>item.exerciseId==="chest-press"));
assert.deepEqual(state.plan.days[0],original);
assert.deepEqual(replay(events),state);
console.log("现场回放 3  下一堂胸部课改选推胸机，上次夹胸记录保留。整份档案从三个事件可重新生成。");
