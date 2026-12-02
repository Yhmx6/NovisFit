import {
  hasSessionActivity,
  proposals,
  type CoachState,
  type LoggedSet,
  type Session,
  type Station,
} from "./coach.ts";

export interface VisitEvidence {
  sessionId: string;
  day: string;
}
export interface MachineVisit extends VisitEvidence {
  work: LoggedSet[];
  trials: number;
  warmups: number;
}
export interface MachineEvidence {
  key: string;
  station: Station;
  visits: MachineVisit[];
}
function reference(session: Session): VisitEvidence {
  return { sessionId: session.id, day: session.day };
}

export function profileInsights(state: CoachState, day: string) {
  const sessions = state.sessions
    .filter((s) => s.day <= day)
    .sort((a, b) => b.day.localeCompare(a.day));
  const walk: (VisitEvidence & { minutes: number })[] = [];
  const bike: (VisitEvidence & { minutes: number })[] = [];
  const machineMap = new Map<string, MachineEvidence>();
  const unspecified: VisitEvidence[] = [];
  const unidentified: VisitEvidence[] = [];
  const other: (VisitEvidence & { label: string })[] = [];
  const pendingRecovery: VisitEvidence[] = [];
  const recovery: (VisitEvidence & {
    recoveryDay: string;
    feeling: NonNullable<Session["recovery"]>["feeling"];
  })[] = [];

  for (const session of sessions) {
    const source = reference(session);
    const station = session.station;
    const walkingSets =
      station?.exerciseId === "walk" || station?.exerciseId === "treadmill-walk"
        ? session.sets.reduce((sum, row) => sum + (row.minutes ?? 0), 0)
        : 0;
    const minutes = (session.walkWarmupMinutes ?? 0) + walkingSets;
    const ride =
      station?.exerciseId === "recumbent-bike"
        ? session.sets.reduce((sum, row) => sum + (row.minutes ?? 0), 0)
        : 0;
    if (ride > 0) bike.push({ ...source, minutes: Number(ride.toFixed(1)) });
    if (minutes > 0)
      walk.push({ ...source, minutes: Number(minutes.toFixed(1)) });
    if (session.activityOnly && !minutes && !session.sets.length)
      unspecified.push(source);
    const visitGroups = new Map<
      string,
      { station: Station; rows: LoggedSet[] }
    >();
    for (const set of session.sets) {
      const actual = set.station ?? station;
      if (!actual) continue;
      const key = JSON.stringify([
        actual.exerciseId,
        actual.id,
        actual.setting.trim(),
        actual.unit,
        actual.direction ?? null,
        actual.increment ?? null,
      ]);
      const group = visitGroups.get(key) ?? { station: actual, rows: [] };
      group.rows.push(set);
      visitGroups.set(key, group);
    }
    let needsIdentification = false;
    for (const [key, { station: actual, rows }] of visitGroups) {
      if (actual.kind !== "machine" && actual.kind !== "freeweight") {
        if (actual.kind !== "cardio" && actual.exerciseId !== "walk")
          other.push({ ...source, label: actual.label || "动作待核对" });
        continue;
      }
      const work = rows.filter(
        (r) =>
          r.phase === "work" &&
          r.reps > 0 &&
          r.load !== null &&
          Number.isFinite(r.load),
      );
      const trials = rows.filter(
        (r) => r.phase === "trial" && r.reps > 0,
      ).length;
      const warmups = rows.filter(
        (r) => r.phase === "warmup" && r.reps > 0,
      ).length;
      if (
        actual.unit === "none" ||
        !actual.id.trim() ||
        (actual.kind === "machine" && !actual.setting.trim()) ||
        !(work.length || trials || warmups)
      ) {
        needsIdentification = true;
        continue;
      }
      const group = machineMap.get(key) ?? { key, station: actual, visits: [] };
      group.visits.push({ ...source, work, trials, warmups });
      machineMap.set(key, group);
    }
    if (needsIdentification) unidentified.push(source);
    if (session.status !== "active" && hasSessionActivity(session)) {
      if (session.recovery && session.recovery.day <= day)
        recovery.push({
          ...source,
          recoveryDay: session.recovery.day,
          feeling: session.recovery.feeling,
        });
      else if ((session.endedDay ?? session.day) < day)
        pendingRecovery.push(source);
    }
  }
  recovery.sort((a, b) => b.recoveryDay.localeCompare(a.recoveryDay));
  const machines = [...machineMap.values()];
  const asOf = state.sessions
    .filter((s) => s.day <= day && (!s.endedDay || s.endedDay <= day))
    .map((s) =>
      s.recovery && s.recovery.day > day ? { ...s, recovery: null } : s,
    );
  const earned = proposals({ ...state, sessions: asOf }, day);
  const recorded = sessions
    .filter(
      (s) =>
        s.sets.length > 0 || (s.walkWarmupMinutes ?? 0) > 0 || s.activityOnly,
    )
    .map(reference);
  return {
    recorded,
    walk,
    bike,
    machines,
    unspecified,
    unidentified,
    other,
    recovery,
    pendingRecovery,
    earned,
  };
}
