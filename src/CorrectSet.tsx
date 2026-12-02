import { useState, type FormEvent } from "react";
import type { Session, SetInput } from "./coach";
import { feedback, phases, type Run } from "./common";
import { unitLabel } from "./SessionView";
import { activities, timedActivityLabel, type ActivityId } from "./knowledge";

export function CorrectSet({ session, run }: { session: Session; run: Run }) {
  const [selectedId, setSelectedId] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const original =
    session.sets.find((set) => set.id === selectedId) ?? session.sets[0];
  const station = original?.station ?? session.station;
  if (!original || !station || session.status === "active") return null;

  const timed = original.minutes !== undefined;
  const timedLabel = timedActivityLabel(station.exerciseId);
  const weighted =
    !timed && station.kind !== "bodyweight" && station.unit !== "none";
  const groupNumber = session.sets.indexOf(original) + 1;
  const stationId = station.id;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const values = new FormData(event.currentTarget);
    const amount = Number(values.get("amount"));
    if (timed && amount <= 0) {
      setMessage("请填写大于零的实际" + timedLabel + "分钟数。");
      return;
    }
    const input: SetInput = {
      phase: values.get("phase") as SetInput["phase"],
      reps: timed ? 0 : amount,
      load:
        weighted && values.get("load") !== ""
          ? Number(values.get("load"))
          : null,
      ...(timed ? { minutes: amount } : {}),
      ...(weighted &&
      values.get("load") === "" &&
      session.executionVersion === 3
        ? { loadUnknown: true as const }
        : {}),
      feel: values.get("feel") as SetInput["feel"],
      pain: original.pain,
    };
    if (
      input.phase === original.phase &&
      input.reps === original.reps &&
      input.minutes === original.minutes &&
      input.load === original.load &&
      input.feel === original.feel
    ) {
      setMessage("这组记录没有改动。");
      return;
    }

    setPending(true);
    setMessage("");
    try {
      const saved = await run({
        type: "correctSet",
        sessionId: session.id,
        setId: original.id,
        expectedStationId: stationId,
        ...(session.executionVersion === 3
          ? { expectedRevision: session.revision }
          : {}),
        ...input,
      });
      setMessage(
        saved
          ? "已保存第 " + groupNumber + " 组的更正。"
          : "更正未保存，请核对当前记录后重试。",
      );
    } catch {
      setMessage("更正未保存，请重试。");
    } finally {
      setPending(false);
    }
  }

  return (
    <details>
      <summary>更正组记录</summary>
      <div className="formstack">
        <label>
          选择要更正的组
          <select
            value={original.id}
            disabled={pending}
            onChange={(event) => {
              setSelectedId(event.target.value);
              setMessage("");
            }}
          >
            {session.sets.map((set, index) => (
              <option key={set.id} value={set.id}>
                第 {index + 1} 组 · {phases[set.phase]} ·{" "}
                {set.blockId && set.station && (activities[set.station.exerciseId as ActivityId]?.name ?? set.station.label) + " · "}
                {set.minutes === undefined
                  ? set.reps + " 次"
                  : set.minutes + " 分钟"}
              </option>
            ))}
          </select>
        </label>
        <form
          key={JSON.stringify([session.id, original])}
          onSubmit={save}
          onChange={() => setMessage("")}
          className="formstack"
        >
          {original.station && (
            <p className="muted">
              本组记录于 {station.label}
              {station.setting && " · " + station.setting}。
            </p>
          )}
          <label>
            本组用途
            <select
              name="phase"
              defaultValue={original.phase}
              disabled={pending}
            >
              {Object.entries(phases).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="fields">
            <label>
              {timed ? "实际" + timedLabel + "分钟" : "实际完成次数"}
              <input
                name="amount"
                type="number"
                required
                disabled={pending}
                inputMode={timed ? "decimal" : "numeric"}
                min={timed || original.pain !== "none" ? 0 : 1}
                max={timed ? 1440 : 1000}
                step={timed ? "any" : 1}
                defaultValue={original.minutes ?? original.reps}
              />
            </label>
            {weighted && (
              <label>
                实际负荷（{unitLabel(station.unit)}）
                <input
                  name="load"
                  type="number"
                  inputMode="decimal"
                  min={session.executionVersion === 3 ? "0.01" : "0"}
                  max="10000"
                  step="any"
                  required={
                    original.pain === "none" && session.executionVersion !== 3
                  }
                  defaultValue={original.load ?? ""}
                  disabled={pending}
                />
              </label>
            )}
          </div>
          <label>
            这组的实际体感
            <select name="feel" defaultValue={original.feel} disabled={pending}>
              {Object.entries(feedback).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {original.pain !== "none" && (
            <p className="softnote">
              本组已记录{original.pain === "urgent" ? "紧急不适" : "局部疼痛"}
              。原有停止记录会保留。
            </p>
          )}
          <button type="submit" className="secondary" disabled={pending}>
            {pending ? "正在保存…" : "保存本组更正"}
          </button>
        </form>
        <p role="status" aria-live="polite">
          {message}
        </p>
      </div>
    </details>
  );
}
