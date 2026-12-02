import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { CoachState } from "./coach";
import { buildCoachContextSummary } from "./coachContext";
import {
  cloudPresets,
  loadLlmConfig,
  matchesCurrentLlmConfig,
  saveLlmConfig,
  validateCloudConfig,
  type LlmCoachConfig,
} from "./llmCoach";

export function useLlmSettings() {
  const [config, setConfig] = useState(loadLlmConfig);
  useEffect(() => {
    const refresh = () => setConfig(loadLlmConfig());
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith("novisfit:llm-")) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("novisfit-llm-change", refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("novisfit-llm-change", refresh);
    };
  }, []);
  return config;
}

export function LocalModelSettings({
  config,
  state,
  day,
}: {
  config: LlmCoachConfig;
  state: CoachState;
  day: string;
}) {
  const [draft, setDraft] = useState(config);
  const [models, setModels] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const draftSource = useRef(config);
  const summary = useMemo(
    () => buildCoachContextSummary(state, day),
    [state, day],
  );
  useEffect(() => {
    draftSource.current = config;
    setDraft(config);
  }, [config]);

  function update(fields: Partial<LlmCoachConfig>) {
    setDraft((previous) => ({ ...previous, ...fields }));
    setError("");
    setStatus("");
  }

  function changeMode(mode: LlmCoachConfig["mode"]) {
    const model =
      mode === config.mode
        ? config.model
        : mode === "cloud"
          ? cloudPresets[draft.cloudPreset].model
          : mode === "ollama"
            ? (models[0] ?? "")
            : draft.model;
    update({ mode, model });
  }

  async function discover() {
    setChecking(true);
    setStatus("正在检查本机服务…");
    try {
      const response = await fetch("/api/coach/models", {
        cache: "no-store",
        signal: AbortSignal.timeout(5500),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      const list: string[] = Array.isArray(data.models)
        ? data.models.filter(
            (name: unknown) => typeof name === "string" && name.length > 0,
          )
        : [];
      setModels(list);
      setDraft((previous) =>
        previous.mode === "ollama"
          ? {
              ...previous,
              model: list.includes(previous.model)
                ? previous.model
                : (list[0] ?? ""),
            }
          : previous,
      );
      setStatus(
        list.length
          ? "已找到本机模型，保存后即可对话。"
          : "本机还没有可用模型，可以继续使用离线教练。",
      );
    } catch {
      setStatus(
        "未能连接本机服务。请通过便携版或 npm start 打开，并确认 Ollama 已启动。",
      );
    } finally {
      setChecking(false);
    }
  }

  function hasCurrentSettings() {
    if (draftSource.current === config && matchesCurrentLlmConfig(config))
      return true;
    setError("模型设置已在其他页面更新，请重新核对后保存。");
    setStatus("");
    window.dispatchEvent(new Event("novisfit-llm-change"));
    return false;
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!hasCurrentSettings()) return;
    const revoked =
      config.mode === "cloud" &&
      config.cloudConsent &&
      draft.mode === "cloud" &&
      !draft.cloudConsent;
    const issue =
      draft.mode === "cloud" && !revoked
        ? validateCloudConfig(draft)
        : draft.mode === "ollama" && !draft.model.trim()
          ? "请先检查并选择本机模型。"
          : undefined;
    if (issue) {
      setError(issue);
      return;
    }
    try {
      saveLlmConfig(draft);
      setError("");
      setStatus(
        revoked
          ? "已撤回云端授权，当前使用离线规则教练。"
          : "AI 教练配置已保存。",
      );
    } catch {
      setError("浏览器未能保存配置，请检查本机存储设置后重试。");
    }
  }

  function clearKey() {
    if (!hasCurrentSettings()) return;
    try {
      saveLlmConfig({ ...config, apiKey: "", cloudConsent: false });
      setError("");
      setStatus("密钥已清空，云端发送授权已撤回。");
    } catch {
      setError("浏览器未能清空密钥，请重试。");
    }
  }

  return (
    <section className="paper" aria-labelledby="local-model-title">
      <h2 id="local-model-title" tabIndex={-1}>
        AI 教练模型
      </h2>
      <form className="formstack llm-settings" onSubmit={save}>
        <label>
          教练模式
          <select
            value={draft.mode}
            onChange={(e) =>
              changeMode(e.target.value as LlmCoachConfig["mode"])
            }
          >
            <option value="offline">离线规则教练（默认）</option>
            <option value="ollama">本机 Ollama</option>
            <option value="cloud">云端大模型 API（OpenAI 兼容）</option>
          </select>
        </label>
        {draft.mode === "offline" && (
          <p>训练问题由浏览器内的规则教练回答，可在断网时使用。</p>
        )}
        {draft.mode === "ollama" && (
          <>
            <p>
              由这台电脑上的 Ollama
              读取脱敏画像和最近对话，结合你的训练实绩作答。
            </p>
            <button
              type="button"
              className="secondary"
              disabled={checking}
              onClick={discover}
            >
              检查本机模型
            </button>
            {(models.length > 0 || draft.model) && (
              <label>
                本机模型名称
                <select
                  value={draft.model}
                  onChange={(e) => update({ model: e.target.value })}
                >
                  {[...new Set([draft.model, ...models])]
                    .filter(Boolean)
                    .map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                </select>
              </label>
            )}
          </>
        )}
        {draft.mode === "cloud" && (
          <>
            <label>
              云端服务
              <select
                value={draft.cloudPreset}
                onChange={(e) => {
                  const cloudPreset = e.target
                    .value as LlmCoachConfig["cloudPreset"];
                  const { baseUrl, model } = cloudPresets[cloudPreset];
                  update({
                    cloudPreset,
                    baseUrl,
                    model,
                    cloudConsent: false,
                    apiKey: "",
                  });
                }}
              >
                {Object.entries(cloudPresets).map(([value, preset]) => (
                  <option key={value} value={value}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Base URL
              <input
                type="url"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={draft.baseUrl}
                onChange={(e) =>
                  update({
                    baseUrl: e.target.value,
                    apiKey: "",
                    cloudConsent: false,
                  })
                }
              />
            </label>
            <label>
              模型名
              <input
                required
                autoCapitalize="none"
                spellCheck={false}
                value={draft.model}
                onChange={(e) => update({ model: e.target.value })}
              />
            </label>
            <label>
              API Key
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={draft.apiKey}
                required
                onChange={(e) => update({ apiKey: e.target.value })}
              />
            </label>
            <label className="checkrow">
              <input
                type="checkbox"
                checked={draft.persistKey}
                onChange={(e) => update({ persistKey: e.target.checked })}
              />
              在本机持久保存密钥
            </label>
            <p className="llm-field-note">
              默认仅在本次浏览器会话使用密钥。密钥不会写入训练备份。
            </p>
          </>
        )}
        {draft.mode !== "offline" && (
          <details className="llm-preview">
            <summary>预览将发送的脱敏画像摘要</summary>
            <pre>{summary}</pre>
          </details>
        )}
        {draft.mode === "cloud" && (
          <label className="checkrow">
            <input
              type="checkbox"
              checked={draft.cloudConsent}
              onChange={(e) => update({ cloudConsent: e.target.checked })}
            />
            我同意将以上脱敏画像摘要、所提问题和最近对话发送至所选云端服务，用于生成教练回复。
          </label>
        )}
        {error && (
          <p className="dangertext" role="alert">
            {error}
          </p>
        )}
        <div className="buttonrow">
          <button className="primary" type="submit">
            保存配置
          </button>
          {(draft.mode === "cloud" || config.apiKey) && (
            <button className="secondary" type="button" onClick={clearKey}>
              清空密钥
            </button>
          )}
        </div>
        {status && <p role="status">{status}</p>}
      </form>
    </section>
  );
}
