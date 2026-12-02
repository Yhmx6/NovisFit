import { useState } from "react";

export function useLocalModelSettings() {
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("");

  async function discover() {
    setChecking(true);
    setStatus("正在检查本机服务…");
    try {
      const response = await fetch("/api/coach/models", {
        cache: "no-store",
        signal: AbortSignal.timeout(5500),
      });
      if (
        !response.ok ||
        !response.headers.get("Content-Type")?.includes("application/json")
      )
        throw new Error();
      const data = await response.json();
      const list: string[] = Array.isArray(data.models)
        ? data.models.filter(
            (name: unknown) => typeof name === "string" && name.length > 0,
          )
        : [];
      setModels(list);
      setModel((selected) => (list.includes(selected) ? selected : ""));
      setStatus(
        list.length
          ? "请选择本次使用的问题理解方式。"
          : "本机还没有可用模型。当前可以直接使用离线教练。",
      );
    } catch {
      setModels([]);
      setModel("");
      setStatus(
        "当前使用离线教练。便携版或 npm start 可连接同一台电脑的 Ollama。",
      );
    } finally {
      setChecking(false);
    }
  }
  return { models, model, setModel, checking, status, discover };
}

export function LocalModelSettings({
  models,
  model,
  setModel,
  checking,
  status,
  discover,
}: ReturnType<typeof useLocalModelSettings>) {
  return (
    <section className="paper formstack" aria-labelledby="local-model-title">
      <h2 id="local-model-title">本机模型</h2>
      <p>
        教练默认使用离线问答。选用本机模型后，你输入的问题会交给这台电脑上的
        Ollama 匹配教练主题。档案、照片和训练日志始终在浏览器内。
      </p>
      <div className="buttonrow">
        <button className="secondary" disabled={checking} onClick={discover}>
          检查本机模型
        </button>
      </div>
      {status && <p role="status">{status}</p>}
      {models.length > 0 && (
        <label>
          问题理解方式
          <select
            value={model}
            onChange={(event) => setModel(event.target.value)}
          >
            <option value="">离线教练</option>
            {models.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
