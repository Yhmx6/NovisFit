/** 顺序不同的 JSON 对象可以代表同一事件。数组顺序关系到回放，须保留。 */
export function stableValue(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableValue).join(",") + "]";
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(object)
        .filter((k) => object[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + stableValue(object[k]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}
