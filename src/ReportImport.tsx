import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import {
  parseReportText,
  reportMetrics,
  type ConfirmedReport,
  type ReportMetric,
} from "./reportFields";

export function ReportImport({
  today,
  apply,
}: {
  today: string;
  apply: (result: ConfirmedReport) => void | Promise<unknown>;
}) {
  const [expanded, setExpanded] = useState(false),
    [text, setText] = useState(""),
    [values, setValues] = useState<Partial<Record<ReportMetric, string>>>({});
  const [file, setFile] = useState<File | null>(null),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [source, setSource] = useState("");
  const [device, setDevice] = useState("");
  const [date, setDate] = useState(""),
    [status, setStatus] = useState(""),
    [preview, setPreview] = useState(false),
    [busy, setBusy] = useState(false);
  const reading = useRef<AbortController | null>(null);
  useEffect(() => () => reading.current?.abort(), []);
  function extract(content: string, method: string) {
    const parsed = parseReportText(content),
      next: typeof values = {};
    const ambiguous: string[] = [];
    for (const metric of reportMetrics) {
      const found = parsed.fields[metric.key];
      if (found.length === 1) next[metric.key] = String(found[0]);
      else if (found.length > 1) ambiguous.push(metric.name);
    }
    setValues(next);
    setDate(
      parsed.dates.length === 1 && parsed.dates[0] <= today
        ? parsed.dates[0]
        : "",
    );
    setSource(method);
    setPreview(true);
    setStatus(
      ambiguous.length
        ? "发现多个" + ambiguous.join("、") + "数值，请对照原件填写。"
        : Object.keys(next).length
          ? "请对照报告，核实日期、数值和单位。"
          : "没有提取到带明确单位的数值。可以对照原件手动填入。",
    );
  }
  async function read(f: File, p = 1) {
    reading.current?.abort();
    const control = new AbortController();
    reading.current = control;
    setBusy(true);
    setPreview(false);
    setStatus("正在读取本机文件…");
    try {
      const { readReport } = await import("./readReport");
      const result = await readReport(f, p, control.signal, setStatus);
      if (control.signal.aborted) return;
      setPages(result.pages);
      setPage(p);
      setText(result.text.slice(0, 30000));
      extract(
        result.text,
        result.method +
          " · 第 " +
          p +
          " 页" +
          (result.confidence != null
            ? " · 整页识别置信 " + result.confidence + "%"
            : ""),
      );
    } catch (err) {
      if (!control.signal.aborted)
        setStatus(
          err instanceof Error && /password/i.test(err.message)
            ? "报告受密码保护，请提供可读取的页面截图。"
            : "无法读取报告。可改用截图、粘贴文字或手填。",
        );
    } finally {
      if (!control.signal.aborted) setBusy(false);
    }
  }
  function clear() {
    reading.current?.abort();
    setExpanded(false);
    setFile(null);
    setText("");
    setValues({});
    setDate("");
    setDevice("");
    setStatus("");
    setBusy(false);
    setPreview(false);
    setPages(1);
    setPage(1);
  }
  async function confirm() {
    if (!date || date > today) {
      setStatus("请填写报告上实际的测量日期。");
      return;
    }
    const result: ConfirmedReport = {
      day: date,
      weightKg: null,
      waistCm: null,
      bodyFatPct: null,
      source,
      device: device.trim(),
    };
    for (const metric of reportMetrics) {
      const value = values[metric.key]?.trim();
      if (!value) continue;
      const n = Number(value);
      if (!Number.isFinite(n) || n <= 0 || n > metric.max) {
        setStatus("请核对" + metric.name + "和单位。");
        return;
      }
      result[metric.key] = n;
    }
    if (reportMetrics.every((m) => result[m.key] == null)) {
      setStatus("至少需要一项经你核实的测量值。");
      return;
    }
    setBusy(true);
    try {
      const saved = await apply(result);
      if (saved === false) {
        setStatus("保存失败，请核对后重试。");
        return;
      }
      clear();
    } catch {
      setStatus("未能保存测量值，可以重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="report-import">
      {!expanded ? (
        <button
          className="linkbtn"
          type="button"
          onClick={() => setExpanded(true)}
        >
          <FileText size={16} /> 从体测报告填入
        </button>
      ) : (
        <div className="formstack report-reader">
          <h3>从体测报告填入</h3>
          <p>
            选择图片或
            PDF，也可以粘贴报告文字。原件只在当前页面读取，关闭后即释放。
          </p>
          <label>
            选择报告文件
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,.pdf,.txt,.csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) {
                  setDevice("");
                  setText("");
                  setSource("");
                  setFile(f);
                  setPage(1);
                  setPages(1);
                  void read(f);
                }
              }}
            />
          </label>
          {file && pages > 1 && (
            <label>
              读取报告页码
              <select
                value={page}
                disabled={busy}
                onChange={(e) => void read(file, Number(e.target.value))}
              >
                {Array.from({ length: Math.min(pages, 200) }, (_, i) => (
                  <option key={i} value={i + 1}>
                    第 {i + 1} 页
                  </option>
                ))}
              </select>
            </label>
          )}
          <details open={!file}>
            <summary>{file ? "查看提取的文字" : "粘贴报告文字"}</summary>
            <textarea
              aria-label="报告文字"
              value={text}
              maxLength={30000}
              rows={3}
              onChange={(e) => {
                setText(e.target.value);
                setPreview(false);
              }}
              placeholder="例如：体重 70 kg，腰围 82 cm，体脂率 22%"
            />
            <button
              className="secondary"
              type="button"
              disabled={busy || !text.trim()}
              onClick={() =>
                extract(text, file ? source || "本机报告" : "本人粘贴报告")
              }
            >
              提取数值
            </button>
          </details>
          {preview && (
            <>
              <div className="report-values">
                {reportMetrics.map((m) => (
                  <label key={m.key}>
                    {m.name}（{m.unit}）
                    <input
                      type="number"
                      min="0.01"
                      max={m.max}
                      step="any"
                      aria-label={"报告" + m.name}
                      value={values[m.key] ?? ""}
                      onChange={(e) =>
                        setValues({ ...values, [m.key]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              <label>
                报告测量日期
                <input
                  type="date"
                  max={today}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label>
                报告上的设备或测量条件（选填）
                <input
                  type="text"
                  maxLength={80}
                  value={device}
                  onChange={(e) => setDevice(e.target.value)}
                  placeholder="例如：本馆 2 号体脂秤，晨起"
                />
              </label>
              <small>{source} · 留空的项目会跳过</small>
            </>
          )}
          {status && <p role="status">{status}</p>}
          <div className="buttonrow">
            {preview && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void confirm()}
              >
                确认使用这些数值
              </button>
            )}
            <button type="button" className="textbtn" onClick={clear}>
              {busy ? "取消读取" : "关闭报告"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
