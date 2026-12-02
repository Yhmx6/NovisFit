export interface MeasurementValues {
  day: string;
  weightKg: number | null;
  waistCm: number | null;
  bodyFatPct: number | null;
  device: string;
  /** 报告提取方式和来源页，独立于测量设备与条件。 */
  source?: string;
}

export interface Measurement extends MeasurementValues {
  id: string;
  revision: string;
}

export interface RecordMeasurement {
  type: "recordMeasurement";
  id: string;
  expectedRevision: string | null;
  values: MeasurementValues;
}

export function recordMeasurement(
  records: Measurement[],
  command: RecordMeasurement,
  revision: string,
  today: string,
): Measurement[] {
  const { id, expectedRevision, values } = command;
  const old = records.find((row) => row.id === id);
  if (!id.trim() || (old?.revision ?? null) !== expectedRevision)
    throw new Error("这条测量记录已有更新，请重新打开核对。");
  const date = new Date(values.day + "T12:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(values.day) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== values.day ||
    values.day > today
  )
    throw new Error("请选择今天或之前的实际测量日期。");
  if (
    [values.weightKg, values.waistCm, values.bodyFatPct].every(
      (value) => value === null,
    )
  )
    throw new Error("请至少填写一项实际测量值。");
  for (const value of [values.weightKg, values.waistCm, values.bodyFatPct]) {
    if (value !== null && (!Number.isFinite(value) || value <= 0))
      throw new Error("请核对测量值和计量单位。");
  }
  if (values.bodyFatPct !== null && values.bodyFatPct > 100)
    throw new Error("请核对体脂率的百分比。");
  if (typeof values.device !== "string" || values.device.trim().length > 80)
    throw new Error("设备或测量条件最多可填 80 字。");
  if (
    values.source !== undefined &&
    (typeof values.source !== "string" || values.source.length > 100)
  )
    throw new Error("请核对报告来源。");
  const record = { ...values, device: values.device.trim(), id, revision };
  return old
    ? records.map((row) => (row.id === id ? record : row))
    : [...records, record];
}
