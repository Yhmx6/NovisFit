import { createOnboardingDraft } from "./planning.ts";
import { replay, type CoachCommand, type CoachEvent } from "./coach.ts";

// 已发布的 JSON 备份共用这个格式标识。
export const archiveFormat = "chulian.training";
export const archiveLimit = 8 * 1024 * 1024;
export interface TrainingArchive {
  format: typeof archiveFormat;
  version: 1;
  exportedAt: string;
  events: CoachEvent[];
}

export function trainingArchive(events: CoachEvent[]): TrainingArchive {
  return {
    format: archiveFormat,
    version: 1,
    exportedAt: new Date().toISOString(),
    events,
  };
}

// 顺序不同的 JSON 对象可以代表同一事件。数组顺序关系到回放，须保留。
export function stableValue(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableValue).join(",") + "]";
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(object)
        .filter((k) => object[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + stableValue(object[k]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}

function checkFields(value: unknown, depth = 0): void {
  if (depth > 12 || (typeof value === "string" && value.length > 20000))
    throw new Error("备份中有无法读取的字段。");
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (["__proto__", "constructor", "prototype"].includes(key))
        throw new Error("备份含无效字段。");
      checkFields(item, depth + 1);
    }
  }
}

const knownCommands: Record<CoachCommand["type"], true> = {
  profile: true,
  confirmScheme: true,
  saveOnboarding: true,
  confirmPlan: true,
  resolvePlanEquipment: true,
  recordMeasurement: true,
  redactedMeasurement: true,
  saveCycleReview: true,
  start: true,
  updateDayBlocks: true,
  selectSessionBlock: true,
  completeSessionBlock: true,
  skipSessionBlock: true,
  station: true,
  confirmExerciseStation: true,
  replaceSessionWithWalk: true,
  replacePlannedActivity: true,
  completeWalkWarmup: true,
  set: true,
  prepareNextSet: true,
  correctSet: true,
  stop: true,
  finish: true,
  recovery: true,
  reschedule: true,
  preference: true,
  decision: true,
};
function validDraftShape(draft: Record<string, unknown>, day: string) {
  if (
    !draft ||
    typeof draft !== "object" ||
    typeof draft.name !== "string" ||
    typeof draft.goal !== "string" ||
    typeof draft.health !== "string" ||
    !Array.isArray(draft.days) ||
    !Array.isArray(draft.equipment) ||
    !Array.isArray(draft.customEquipment)
  )
    return false;
  const defaults = createOnboardingDraft(day);
  for (const [key, value] of Object.entries(draft)) {
    if (value === undefined) continue;
    const example = defaults[key as keyof typeof defaults];
    if (typeof example === "string" && typeof value !== "string") return false;
    if (typeof example === "number" && typeof value !== "number") return false;
    if (Array.isArray(example) && !Array.isArray(value)) return false;
  }
  if (
    draft.customEquipment.some((v) => typeof v !== "string") ||
    draft.equipment.some((v) => typeof v !== "string") ||
    draft.days.some((v) => !Number.isInteger(v) || v < 0 || v > 6)
  )
    return false;
  return true;
}
export function readArchive(raw: string): TrainingArchive {
  if (new Blob([raw]).size > archiveLimit)
    throw new Error("请选择 8 MB 以内的 NovisFit 备份。");
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("文件不是有效的 JSON 备份。");
  }
  if (
    data?.format !== archiveFormat ||
    data.version !== 1 ||
    !Array.isArray(data.events) ||
    data.events.length > 20000 ||
    !Number.isFinite(Date.parse(data.exportedAt))
  ) {
    throw new Error("无法识别备份格式或版本，请选择从 NovisFit 导出的 JSON。");
  }
  const ids = new Set<string>();
  try {
    for (const event of data.events) {
      checkFields(event);
      if (
        typeof event?.id !== "string" ||
        !event.id ||
        event.id.length > 250 ||
        ids.has(event.id) ||
        typeof event.at !== "string" ||
        typeof event.localDay !== "string" ||
        typeof event.command?.type !== "string"
      )
        throw new Error();
      if (!Object.hasOwn(knownCommands, event.command.type)) throw new Error();
      if (
        [
          "saveOnboarding",
          "confirmScheme",
          "confirmPlan",
          "resolvePlanEquipment",
        ].includes(event.command.type) &&
        !validDraftShape(event.command.draft, event.localDay)
      )
        throw new Error();
      ids.add(event.id);
    }
    const state = replay(data.events);
    if (!state || state.seen.length !== ids.size) throw new Error();
  } catch {
    throw new Error("备份中的事件缺失、重复或无法按顺序回放。当前档案已保留。");
  }
  return data;
}

export function compareArchive(local: CoachEvent[], incoming: CoachEvent[]) {
  const shared = Math.min(local.length, incoming.length);
  for (let i = 0; i < shared; i++) {
    if (stableValue(local[i]) !== stableValue(incoming[i]))
      return {
        status: "diverged" as const,
        shared: i,
        local: local.length,
        incoming: incoming.length,
      };
  }
  const status =
    incoming.length > local.length
      ? "append"
      : incoming.length === local.length
        ? "same"
        : "older";
  return { status, shared, local: local.length, incoming: incoming.length };
}
