import { useState, type FormEvent } from "react";
import { Pencil, Plus, Ruler } from "lucide-react";
import type { CoachState } from "./coach";
import { uniqueId, type Run } from "./common";
import type { Measurement, MeasurementValues } from "./measurements";
import { coachGeneration, eraseMeasurement } from "./storage";
import { ReportImport } from "./ReportImport";

const metrics = [
  { key: "weightKg", label: "体重", unit: "kg" },
  { key: "waistCm", label: "腰围", unit: "cm" },
  { key: "bodyFatPct", label: "体脂率", unit: "%" },
] as const;

function describe(values: Partial<MeasurementValues>) {
  return metrics
    .filter((m) => values[m.key] != null)
    .map((m) => `${m.label} ${values[m.key]}${m.unit}`)
    .join(" · ");
}

function MeasurementForm({
  record,
  today,
  run,
  close,
}: {
  record: Measurement | null;
  today: string;
  run: Run;
  close: () => void;
}) {
  const [id] = useState(() => record?.id ?? uniqueId());
  const [values, setValues] = useState<MeasurementValues>(() => ({
    day: record?.day ?? today,
    weightKg: record?.weightKg ?? null,
    waistCm: record?.waistCm ?? null,
    bodyFatPct: record?.bodyFatPct ?? null,
    device: record?.device ?? "",
    ...(record?.source ? { source: record.source } : {}),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!metrics.some((m) => values[m.key] !== null)) {
      setError("请至少填写一项实际测量值。");
      return;
    }
    setBusy(true);
    try {
      if (
        await run({
          type: "recordMeasurement",
          id,
          expectedRevision: record?.revision ?? null,
          values,
        })
      )
        close();
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="formstack measurement-form" onSubmit={save}>
      <label>
        测量日期
        <input
          type="date"
          value={values.day}
          max={today}
          required
          onChange={(e) => setValues({ ...values, day: e.target.value })}
        />
      </label>
      <div className="measurement-fields">
        {metrics.map((m) => (
          <label key={m.key}>
            {m.label}（{m.unit}）
            <input
              type="number"
              min="0.01"
              max={m.key === "bodyFatPct" ? "100" : undefined}
              step="any"
              inputMode="decimal"
              value={values[m.key] ?? ""}
              onChange={(e) => {
                setError("");
                setValues({
                  ...values,
                  [m.key]:
                    e.target.value === "" ? null : e.target.valueAsNumber,
                });
              }}
            />
          </label>
        ))}
      </div>
      <label>
        设备或测量条件（选填）
        <input
          maxLength={80}
          value={values.device}
          placeholder="例如：家中体脂秤，晨起"
          onChange={(e) => setValues({ ...values, device: e.target.value })}
        />
      </label>
      {error && (
        <p role="alert" className="err">
          {error}
        </p>
      )}
      <div className="buttonrow">
        <button type="submit" className="primary" disabled={busy}>
          保存测量
        </button>
        <button type="button" className="textbtn" onClick={close}>
          取消
        </button>
      </div>
    </form>
  );
}

export function MeasurementsPanel({
  state,
  day,
  run,
}: {
  state: CoachState;
  day: string;
  run: Run;
}) {
  const [edit, setEdit] = useState<Measurement | "new" | null>(null);
  const [remove, setRemove] = useState<Measurement | null>(null),
    [notice, setNotice] = useState("");
  const rows = [...state.measurements]
    .reverse()
    .sort((a, b) => b.day.localeCompare(a.day));
  const input = state.plan?.input ?? state.onboarding;
  const baseline = input ? describe(input) : "";
  return (
    <section className="paper body-records">
      <div className="sectionheading">
        <Ruler size={20} />
        <h2>身体测量</h2>
        {!edit && (
          <button className="linkbtn push" onClick={() => setEdit("new")}>
            <Plus size={15} />
            记一次测量
          </button>
        )}
      </div>
      <p className="muted">
        按需跟踪体重、腰围或体脂率。比较体脂读数时，请参考记录里的设备和测量条件。
      </p>
      {!edit && (
        <ReportImport
          today={day}
          apply={async (result) =>
            !!(await run({
              type: "recordMeasurement",
              id: uniqueId(),
              expectedRevision: null,
              values: {
                day: result.day,
                weightKg: result.weightKg,
                bodyFatPct: result.bodyFatPct,
                waistCm: result.waistCm,
                device: result.device ?? "",
                source: result.source,
              },
            }))
          }
        />
      )}
      {baseline && (
        <p className="measurement-baseline">建档时自述 · {baseline}</p>
      )}
      {edit && (
        <MeasurementForm
          key={edit === "new" ? "new" : edit.id}
          record={edit === "new" ? null : edit}
          today={day}
          run={run}
          close={() => setEdit(null)}
        />
      )}
      {rows.length > 0 && (
        <details className="measurement-history" open>
          <summary>历次测量（{rows.length}）</summary>
          <ul>
            {rows.map((row) => (
              <li key={row.id}>
                <div>
                  <time dateTime={row.day}>{row.day}</time>
                  <strong>{describe(row)}</strong>
                  {row.device && <small>{row.device}</small>}
                  {row.source && <small>{row.source}</small>}
                </div>
                <button
                  className="textbtn"
                  aria-label={`更正 ${row.day} 测量`}
                  disabled={Boolean(edit)}
                  onClick={() => setEdit(row)}
                >
                  <Pencil size={14} />
                  更正
                </button>
                <button
                  className="textbtn"
                  type="button"
                  disabled={Boolean(edit)}
                  onClick={() => {
                    setRemove(row);
                    setNotice("");
                  }}
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {remove && (
        <div className="archive-diff">
          <p>
            删除 {remove.day}{" "}
            的这次测量及其历次更正？建档时另外保存的基本资料和已导出的副本需分别管理。
          </p>
          <div className="buttonrow">
            <button className="secondary" onClick={() => setRemove(null)}>
              保留测量
            </button>
            <button
              className="textbtn"
              onClick={async () => {
                try {
                  await eraseMeasurement(
                    remove.id,
                    remove.revision,
                    coachGeneration(state),
                  );
                  setRemove(null);
                  setNotice("测量记录已删除。");
                } catch (e) {
                  setNotice(e instanceof Error ? e.message : "删除未完成。");
                }
              }}
            >
              确认删除测量
            </button>
          </div>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
