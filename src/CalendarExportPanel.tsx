import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { calendarText, type CalendarItem } from "./calendarExport";
export function CalendarExport({
  items,
  kind,
  initialTime = "09:00",
}: {
  items: CalendarItem[];
  kind: "plan" | "recovery";
  initialTime?: string;
}) {
  const [time, setTime] = useState(initialTime),
    [message, setMessage] = useState("");
  if (!items.length) return null;
  async function save() {
    try {
      const content = await calendarText(items, time);
      const url = URL.createObjectURL(
          new Blob([content], { type: "text/calendar;charset=utf-8" }),
        ),
        a = document.createElement("a");
      a.href = url;
      a.download =
        kind === "recovery" ? "NovisFit-次日回访.ics" : "NovisFit-训练安排.ics";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setMessage(
        "日历文件已生成。用系统日历打开并确认导入后，提醒由日历发送。",
      );
    } catch {
      setMessage("请核对时间后再试。");
    }
  }
  return (
    <details className="calendar-export">
      <summary>
        <CalendarDays size={15} />{" "}
        {kind === "plan" ? "加入我的日历" : "设置次日回访提醒"}
      </summary>
      <div>
        <p>
          {kind === "plan"
            ? "导出今后 " + items.length + " 个时段。改期后请在日历同步更新。"
            : "为 " + items[0].date + " 的回访设置提醒。"}{" "}
          日历只显示训练或回访标题。
        </p>
        <label>
          本地时间
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
        <button
          className="secondary"
          type="button"
          disabled={!time}
          onClick={() => void save()}
        >
          下载日历提醒
        </button>
        {message && <small role="status">{message}</small>}
      </div>
    </details>
  );
}
