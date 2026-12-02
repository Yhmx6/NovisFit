export interface ConfirmedReport {
  day: string;
  weightKg: number | null;
  waistCm: number | null;
  bodyFatPct: number | null;
  source: string;
  device?: string;
}
export const reportMetrics = [
  {
    key: "weightKg",
    name: "体重",
    unit: "kg",
    max: 500,
    label:
      "(?:体\\s*重|weight)(?!\\s*(?:分类|控制|指数|变化|目标|class|control))",
    units: "kg|公斤|千克",
  },
  {
    key: "waistCm",
    name: "腰围",
    unit: "cm",
    max: 350,
    label: "(?:腰\\s*围|waist(?:\\s+circumference)?)",
    units: "cm|厘米",
  },
  {
    key: "bodyFatPct",
    name: "体脂率",
    unit: "%",
    max: 100,
    label:
      "(?:体\\s*脂\\s*(?:肪\\s*)?率|percent(?:age)?\\s*body\\s*fat|body\\s*fat\\s*(?:percentage|percent|rate)|PBF)",
    units: "%|百分比",
  },
] as const;
export type ReportMetric = (typeof reportMetrics)[number]["key"];

export function parseReportText(raw: string) {
  const normalized = raw.normalize("NFKC").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const tabular: string[] = [];
  const split = (row: string, separator: string) =>
    row.split(separator).map((cell) => cell.trim().replace(/^"|"$/g, ""));
  for (let i = 0; i < lines.length - 1; i++) {
    const header = lines[i];
    const separator = header.includes("\t")
      ? "\t"
      : header.includes(",")
        ? ","
        : "";
    if (!separator || !/(体重|腰围|体脂|weight|waist|PBF)/i.test(header))
      continue;
    const columns = split(header, separator);
    for (let j = i + 1; j < lines.length; j++) {
      const cells = split(lines[j], separator);
      if (
        cells.length !== columns.length ||
        !cells.some((cell) => /^\d+(?:\.\d+)?$/.test(cell))
      )
        break;
      columns.forEach((col, index) => {
        if (/^\d+(?:\.\d+)?$/.test(cells[index]))
          tabular.push(col + " " + cells[index]);
      });
    }
  }
  const text = [normalized, ...tabular].join("\n");
  const fields = {} as Record<ReportMetric, number[]>;
  for (const m of reportMetrics) {
    const values = new Set<number>();
    const prefix = "(?:^|[^a-zA-Z\\u4e00-\\u9fff])" + m.label;
    const value = "(\\d{1,3}(?:\\.\\d{1,2})?)(?![\\d.])";
    const unit = "(?:" + m.units + ")";
    // 必须识别明确的单位；磅、斤、参考范围、目标值不静默写入。
    const patterns = [
      new RegExp(
        prefix +
          "\\s*[:：]?\\s*[\\[(]?\\s*" +
          unit +
          "\\s*[\\])]?\\s*[:：]?\\s*" +
          value,
        "gi",
      ),
      new RegExp(prefix + "\\s*[:：]?\\s*" + value + "\\s*" + unit, "gi"),
    ];
    for (const line of text.split("\n")) {
      if (
        /参考|正常范围|建议|目标|理想|正常值|reference|target|ideal/i.test(line)
      )
        continue;
      for (const pattern of patterns)
        for (const match of line.matchAll(pattern)) {
          const n = Number(match[1]);
          if (n > 0 && n <= m.max) values.add(n);
        }
    }
    fields[m.key] = [...values];
  }
  const dates = [
    ...text.matchAll(
      /(?:19|20)\d{2}[\s./年-]+(\d{1,2})[\s./月-]+(\d{1,2})日?/g,
    ),
  ].map(
    (m) =>
      m[0].slice(0, 4) +
      "-" +
      m[1].padStart(2, "0") +
      "-" +
      m[2].padStart(2, "0"),
  );
  return {
    fields,
    dates: [...new Set(dates)].filter((d) => {
      const x = new Date(d + "T12:00:00Z");
      return Number.isFinite(x.getTime()) && x.toISOString().slice(0, 10) === d;
    }),
  };
}
