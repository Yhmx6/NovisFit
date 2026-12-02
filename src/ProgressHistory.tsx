import type { CoachState } from "./coach";
import { hasSessionActivity } from "./coach";
import { activities, type ActivityId } from "./knowledge";
import { sessionFacts } from "./outcomes";
const patterns: Record<string, string> = {
  "chest-press": "上肢推",
  "wall-pushup": "上肢推",
  "seated-row": "上肢拉",
  "leg-press": "下肢",
  "chair-rise": "下肢",
  "dumbbell-curl": "手臂",
  "pec-fly": "胸部",
  "lat-pulldown": "上肢拉",
  "leg-extension": "下肢",
};
export function ProgressHistory({
  state,
  day,
}: {
  state: CoachState;
  day: string;
}) {
  const sessions = state.sessions.filter(
    (s) => s.day <= day && hasSessionActivity(s),
  );
  if (!sessions.length) return null;
  const end = new Date(day + "T12:00:00Z");
  end.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 6) % 7));
  const date = (offset: number) =>
    new Date(end.getTime() + offset * 86400000).toISOString().slice(0, 10);
  const weeks = [-3, -2, -1, 0].map((i) => {
    const from = date(i * 7),
      to = date(i * 7 + 6),
      rows = sessions.filter((s) => s.day >= from && s.day <= to);
    return {
      from,
      to,
      days: new Set(rows.map((r) => r.day)).size,
      walk: rows.reduce((n, s) => {
        const f = sessionFacts(s);
        return n + f.ground + f.treadmill + f.cycling;
      }, 0),
      sets: rows.reduce((n, s) => n + sessionFacts(s).work.length, 0),
    };
  });
  const recent = sessions.filter((s) => s.day >= weeks[0].from);
  const seen = new Map<string, { names: Set<string>; sets: number }>();
  for (const s of recent) {
    for (const row of sessionFacts(s).work) {
      const id = (row.station ?? s.station)?.exerciseId;
      if (!id || !patterns[id]) continue;
      const group = seen.get(patterns[id]) ?? { names: new Set(), sets: 0 };
      group.sets++;
      group.names.add(activities[id as ActivityId]?.name ?? id);
      seen.set(patterns[id], group);
    }
  }
  return (
    <details className="paper trend-history">
      <summary>过去四周的变化</summary>
      <table>
        <caption>按实际发生的训练日期汇总</caption>
        <thead>
          <tr>
            <th>周起始</th>
            <th>练习天数</th>
            <th>有氧分钟</th>
            <th>正式力量组</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.from}>
              <td>{w.from.slice(5)}</td>
              <td>{w.days}</td>
              <td>{w.walk}</td>
              <td>{w.sets}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>练到了哪些动作</h3>
      <ul>
        {[
          "上肢推",
          "上肢拉",
          "下肢",
          "手臂",
          ...(seen.has("胸部") ? ["胸部"] : []),
        ].map((p) => (
          <li key={p}>
            <b>{p}</b>
            <span>
              {seen.has(p)
                ? [...seen.get(p)!.names].join("、") +
                  " · " +
                  seen.get(p)!.sets +
                  " 组"
                : "这四周尚无正式组记录"}
            </span>
          </li>
        ))}
      </ul>
      <small>未练过或只试做过的部位，实际力量仍待观察。</small>
    </details>
  );
}
