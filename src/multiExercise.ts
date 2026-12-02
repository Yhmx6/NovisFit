import { activities, type ActivityId } from "./knowledge.ts";
import type { ExerciseBlock } from "./planning.ts";

export const blockPresets = {
  "full-body": {
    title: "全身 3 项",
    exercises: ["chest-press", "seated-row", "leg-press"],
  },
  "strength-cardio": {
    title: "力量 + 有氧 2 项",
    exercises: ["chest-press", "recumbent-bike"],
  },
  "upper-body": {
    title: "上肢 3 项",
    exercises: ["chest-press", "seated-row", "dumbbell-curl"],
  },
  "lower-cardio": {
    title: "下肢 + 有氧 3 项",
    exercises: ["leg-press", "leg-extension", "treadmill-walk"],
  },
  "full-body-cardio": {
    title: "全身 + 有氧 4 项",
    exercises: ["chest-press", "seated-row", "leg-press", "treadmill-walk"],
  },
} as const satisfies Record<
  string,
  { title: string; exercises: readonly ActivityId[] }
>;

export type BlockPreset = keyof typeof blockPresets;
export type BlockStatus = "pending" | "completed" | "skipped";
type Statuses = Readonly<Record<string, BlockStatus>>;

// 每项留 2 分钟核对场地/设置，力量另计试组与组间休息。换器材每次留 1 分钟。
export function totalBlockMinutes(blocks: readonly ExerciseBlock[]) {
  return blocks.reduce(
    (total, block) => {
      if (block.kind === "cardio") return total + 2 + (block.minutes ?? 0);
      const trialMinutes = block.requiresTrial ? 2 + block.restSeconds / 60 : 0;
      const workMinutes =
        block.workGoal * 1.5 +
        (Math.max(0, block.workGoal - 1) * block.restSeconds) / 60;
      return total + 2 + Math.ceil(trialMinutes + workMinutes);
    },
    Math.max(0, blocks.length - 1),
  );
}

export function buildMultiExerciseBlocks(
  selection: readonly ActivityId[] | BlockPreset,
  budgetMinutes: number,
): ExerciseBlock[] {
  const ids =
    typeof selection === "string"
      ? blockPresets[selection]?.exercises
      : selection;
  if (
    !Array.isArray(ids) ||
    ids.length < 2 ||
    ids.length > 4 ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => typeof id === "string" && Object.hasOwn(activities, id))
  )
    throw new Error("请选择 2–4 个不同的已收录动作。");
  if (!Number.isFinite(budgetMinutes) || budgetMinutes <= 0)
    throw new Error("请核对单次可用分钟数。");
  const blocks: ExerciseBlock[] = (ids as readonly ActivityId[]).map(
    (exerciseId) => {
      const card = activities[exerciseId];
      const base = {
        id: "block-" + exerciseId,
        title: card.name,
        exerciseId,
        workGoal: 1,
      };
      return card.kind === "time"
        ? { ...base, kind: "cardio", minutes: 5, restSeconds: 0 }
        : {
            ...base,
            kind: "strength",
            reps: [8, 10],
            restSeconds: 90,
            requiresTrial: true,
          };
    },
  );
  const minimum = totalBlockMinutes(blocks);
  if (minimum > budgetMinutes)
    throw new Error(
      "所选动作至少需要 " +
        minimum +
        " 分钟，已超过本课 " +
        budgetMinutes +
        " 分钟上限。请移除一项。",
    );

  // 先为不同力量动作均衡安排第二组，再增加有氧时长；长课最多三组。
  const addWorkSet = (block: ExerciseBlock) => {
    block.workGoal++;
    if (totalBlockMinutes(blocks) > budgetMinutes) block.workGoal--;
  };
  const strength = blocks.filter((block) => block.kind === "strength");
  strength.forEach(addWorkSet);
  const cardio = blocks.filter((block) => block.kind === "cardio");
  for (let minute = 6; minute <= 15; minute++) {
    for (const block of cardio) {
      if (totalBlockMinutes(blocks) + 1 <= budgetMinutes)
        block.minutes = minute;
    }
  }
  if (budgetMinutes >= 50) strength.forEach(addWorkSet);
  return blocks;
}

/** 从当前位置的下一格起循环查找；若只剩这一格，则返回当前位置。 */
export function nextPendingBlockIndex(
  blocks: readonly ExerciseBlock[],
  statuses: Statuses = {},
  afterIndex = -1,
) {
  for (let step = 1; step <= blocks.length; step++) {
    const index = (afterIndex + step) % blocks.length;
    if ((statuses[blocks[index].id] ?? "pending") === "pending") return index;
  }
  return -1;
}

export function reorderSessionBlocks(
  blocks: readonly ExerciseBlock[],
  currentId: string,
  targetId: string,
  reason: "manual" | "occupied",
) {
  const current = blocks.find((block) => block.id === currentId);
  if (
    currentId === targetId ||
    !current ||
    !blocks.some((block) => block.id === targetId)
  )
    return [...blocks];
  // 直接点选只切换当前项。排队则将这台器械移至队尾，保留其他项目顺序。
  return reason === "occupied"
    ? [...blocks.filter((block) => block !== current), current]
    : [...blocks];
}

export function blockProgressSummary(session: {
  blocks?: readonly ExerciseBlock[];
  blockStatuses?: Statuses;
}) {
  const counts = {
    completed: 0,
    skipped: 0,
    pending: 0,
    total: session.blocks?.length ?? 0,
  };
  for (const block of session.blocks ?? [])
    counts[session.blockStatuses?.[block.id] ?? "pending"]++;
  return counts;
}

export function blockDose(block: ExerciseBlock) {
  return block.kind === "cardio"
    ? (block.minutes ?? 0) + " 分钟 · 保持能说完整句的节奏"
    : block.workGoal +
        " 组 × " +
        (block.reps ?? [8, 10]).join("–") +
        " 次 · 组间休息 " +
        block.restSeconds +
        " 秒";
}
