import type { Session } from "./coach.ts";

export interface ExerciseSession extends Session {
  evidenceBlock?: NonNullable<Session["blocks"]>[number];
}

/** 各动作共用一次到访和回访，负荷只在各自的实绩中比较。 */
export function exerciseSessions(session: Session): ExerciseSession[] {
  const blocks = session.blocks;
  if (!blocks || blocks.length < 2) return [session];
  return blocks.flatMap((block, index) => {
    const sets = session.sets.filter((row) => row.blockId === block.id);
    const stoppedHere =
      session.status === "stopped" && index === (session.activeBlockIndex ?? 0);
    if (!sets.length && !stoppedHere) return [];
    return [
      {
        ...session,
        evidenceBlock: block,
        station:
          session.blockStations?.[block.id] ?? sets.at(-1)?.station ?? null,
        sets,
        workGoal: block.workGoal,
      },
    ];
  });
}
