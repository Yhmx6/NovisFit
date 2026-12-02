import {
  emptyState,
  localDate,
  type CoachState,
  type Station,
} from "./coach.ts";
import { coachAnswer, routeQuestion, type Answer } from "./coachAnswers.ts";
import { buildCoachSystemPrompt } from "./coachContext.ts";
import { activities, equipmentCatalog, type ActivityId } from "./knowledge.ts";
import type { CompanionStyle } from "./restCompanion.ts";

export const cloudPresets = {
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  gemini: {
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
  },
  custom: { label: "自定义", baseUrl: "", model: "" },
} as const;

export interface LlmCoachConfig {
  mode: "offline" | "ollama" | "cloud";
  cloudPreset: keyof typeof cloudPresets;
  baseUrl: string;
  model: string;
  apiKey: string;
  persistKey: boolean;
  cloudConsent: boolean;
}

const defaults: LlmCoachConfig = {
  mode: "offline",
  cloudPreset: "deepseek",
  baseUrl: cloudPresets.deepseek.baseUrl,
  model: cloudPresets.deepseek.model,
  apiKey: "",
  persistKey: false,
  cloudConsent: false,
};
const configKey = "novisfit:llm-config";
const secretKey = "novisfit:llm-api-key";
const changeEvent = "novisfit-llm-change";
const revisions = new WeakMap<LlmCoachConfig, string>();

function storage(scope: "localStorage" | "sessionStorage"): Storage {
  return typeof window === "undefined" ? globalThis[scope] : window[scope];
}

function emitConfigChange() {
  if (typeof window !== "undefined")
    window.dispatchEvent?.(new Event(changeEvent));
}

export function loadLlmConfig(): LlmCoachConfig {
  try {
    const saved = JSON.parse(
      storage("localStorage").getItem(configKey) ?? "null",
    );
    if (!saved) return { ...defaults };
    const config: LlmCoachConfig = {
      mode:
        saved.mode === "cloud" || saved.mode === "ollama"
          ? saved.mode
          : "offline",
      cloudPreset: Object.hasOwn(cloudPresets, saved.cloudPreset)
        ? saved.cloudPreset
        : defaults.cloudPreset,
      baseUrl: typeof saved.baseUrl === "string" ? saved.baseUrl : "",
      model: typeof saved.model === "string" ? saved.model : "",
      persistKey: saved.persistKey === true,
      cloudConsent: saved.cloudConsent === true,
      apiKey: "",
    };
    if (typeof saved.credentialId === "string") {
      revisions.set(config, saved.credentialId);
      const vault = storage(
        config.persistKey ? "localStorage" : "sessionStorage",
      );
      const secret = JSON.parse(vault.getItem(secretKey) ?? "null");
      if (secret?.id === saved.credentialId && typeof secret.value === "string")
        config.apiKey = secret.value;
    }
    return config;
  } catch {
    return { ...defaults };
  }
}

export function matchesCurrentLlmConfig(expected: LlmCoachConfig) {
  const actual = loadLlmConfig();
  if (
    revisions.has(expected) &&
    revisions.get(expected) !== revisions.get(actual)
  )
    return false;
  return (Object.keys(defaults) as (keyof LlmCoachConfig)[]).every(
    (key) => actual[key] === expected[key],
  );
}

export function saveLlmConfig(config: LlmCoachConfig) {
  const local = storage("localStorage");
  const session = storage("sessionStorage");
  const { mode, cloudPreset, baseUrl, model, persistKey, cloudConsent } =
    config;
  const key = config.apiKey.trim();
  // 其他标签页可以切换服务商。只有同一次保存的配置与凭据可配对使用。
  const credentialId = crypto.randomUUID();
  local.removeItem(secretKey);
  session.removeItem(secretKey);
  if (key)
    (persistKey ? local : session).setItem(
      secretKey,
      JSON.stringify({ id: credentialId, value: key }),
    );
  try {
    local.setItem(
      configKey,
      JSON.stringify({
        mode,
        cloudPreset,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        persistKey,
        cloudConsent,
        credentialId,
      }),
    );
  } catch {
    (persistKey ? local : session).removeItem(secretKey);
    throw new Error("模型设置保存失败，请检查浏览器存储权限。");
  }
  emitConfigChange();
}

export function clearLlmConfig() {
  for (const scope of ["sessionStorage", "localStorage"] as const) {
    try {
      const store = storage(scope);
      store.removeItem(secretKey);
      if (scope === "localStorage") store.removeItem(configKey);
    } catch {
      /* 存储被禁用时，本页仍可使用离线教练。 */
    }
  }
  emitConfigChange();
}

// 会话密钥只存在各自的标签页，跨页切换或重置时由持有它的标签页负责清除。
if (typeof window !== "undefined")
  window.addEventListener?.("storage", (event) => {
    if (event.key !== configKey && event.key !== null) return;
    try {
      const session = storage("sessionStorage");
      const saved = JSON.parse(
        storage("localStorage").getItem(configKey) ?? "null",
      );
      const secret = JSON.parse(session.getItem(secretKey) ?? "null");
      if (secret && saved?.credentialId !== secret.id)
        session.removeItem(secretKey);
    } catch {
      /* 读取配置时会单独复核凭据的归属。 */
    }
  });

export function validateCloudConfig(
  config: LlmCoachConfig,
): string | undefined {
  if (config.cloudConsent !== true) return "尚未授权发送脱敏画像摘要和对话";
  try {
    const address = config.baseUrl.trim();
    const url = new URL(address);
    const loopback =
      url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (
      !/^https?:\/\//i.test(address) ||
      /[\\\u0000-\u001f\u007f]/.test(config.baseUrl) ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
      url.username ||
      url.password ||
      address.includes("?") ||
      address.includes("#")
    )
      throw new Error();
  } catch {
    return "服务地址须使用 HTTPS 或本机回环 HTTP，且不能含账户、查询参数或片段";
  }
  if (!config.model.trim()) return "尚未填写模型名";
  if (!config.apiKey.trim()) return "尚未填写 API Key";
}

export interface CoachChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequest {
  messages: readonly CoachChatMessage[];
  contextSummary: string;
  style: CompanionStyle;
  config: LlmCoachConfig;
  state?: CoachState;
  day?: string;
  signal?: AbortSignal;
}

interface ChatResult {
  reply: string;
  via: LlmCoachConfig["mode"];
  fallbackReason?: string;
  answer: Answer;
}

function privateChatTerms(state: CoachState, key: string) {
  const terms = new Set<string>();
  function include(value?: string) {
    if (value?.trim()) terms.add(value.trim());
  }
  function station(value?: Station | null) {
    if (!value) return;
    const activity = Object.hasOwn(activities, value.exerciseId)
      ? activities[value.exerciseId as ActivityId]
      : undefined;
    include(value.id);
    // 未填写场馆名称时，界面会用公开器材名作标签。保留提问中这个动作的含义。
    if (
      !activity ||
      (value.label !== activity.name &&
        value.label !== equipmentCatalog[activity.equipmentId].name)
    )
      include(value.label);
    include(value.setting);
  }
  include(key);
  include(state.profile?.name);
  include(state.onboarding?.name);
  include(state.plan?.input.name);
  for (const plan of state.planHistory) include(plan.input.name);
  for (const record of state.measurements) include(record.device);
  for (const session of state.sessions) {
    station(session.station);
    for (const machine of Object.values(session.blockStations ?? {}))
      station(machine);
    for (const set of session.sets) station(set.station);
  }
  return [...terms].sort((a, b) => b.length - a.length);
}

function isSafetyTopic(topic: Answer["topic"]) {
  return topic === "urgent" || topic === "injury";
}

export function routeCoachTurn(
  question: string,
  previousSafety?: "urgent" | "injury",
) {
  const topic = routeQuestion(question);
  if (!previousSafety || isSafetyTopic(topic)) return topic;
  // 省略主语或症状的接续问沿用刚刚的求助路径。明确的新话题重新分流。
  const continuation = question
    .replace(/[\s\p{P}]/gu, "")
    .replace(
      /^(?:(?:请问|那么|那|你说的那种|这种情况下?|这样的?话|这样|我|所以|现在|今天|接下来|还))+/u,
      "",
    );
  if (
    /^(?:该?怎么办|该?怎么处理|该?怎么做|该做什么|下一步|然后|(?:还能|能否|能不能|能|可以|可不可以|要不要)?(?:继续|再|接着)?(?:练习|练|运动|训练|锻炼|跑步|走路|加重(?:量)?|增加负荷|做(?:下)?一组)(?:下去)?|呢)[吗呢啊呀么]?$/u.test(
      continuation,
    )
  )
    return previousSafety;
  return topic;
}

function conversation(messages: readonly CoachChatMessage[], terms: string[]) {
  const turns: CoachChatMessage[][] = [];
  for (const message of messages) {
    if (message.role === "user") {
      turns.push([message]);
    } else if (message.role === "assistant" && turns.at(-1)?.length === 1) {
      turns.at(-1)!.push(message);
    }
  }
  return turns
    .slice(-6)
    .flat()
    .map(({ role, content }) => {
      for (const term of terms)
        content = content.replaceAll(term, "〔已隐去〕");
      return { role, content: content.slice(0, role === "user" ? 4000 : 8000) };
    });
}

export async function requestCoachChat({
  messages,
  contextSummary,
  style,
  config,
  state = emptyState(),
  day = localDate(),
  signal,
}: ChatRequest): Promise<ChatResult> {
  const last = messages.at(-1);
  const question = last?.role === "user" ? last.content.trim() : "";
  let topic: Answer["topic"];
  let afterSafety = 0;
  for (const [index, message] of messages.entries()) {
    if (message.role !== "user") continue;
    topic = routeCoachTurn(
      message.content,
      isSafetyTopic(topic) ? topic : undefined,
    );
    if (isSafetyTopic(topic)) afterSafety = index + 1;
  }
  const answer = coachAnswer(state, day, topic, question);
  const offline = (fallbackReason?: string): ChatResult => ({
    reply: answer.body,
    answer,
    via: "offline",
    ...(fallbackReason ? { fallbackReason } : {}),
  });
  if (!question || isSafetyTopic(topic) || config.mode === "offline")
    return offline();
  if (signal?.aborted) throw new DOMException("对话已取消", "AbortError");
  const cloud = config.mode === "cloud";
  if (cloud) {
    const invalid = validateCloudConfig(config);
    if (invalid) return offline(invalid);
  } else if (!config.model.trim()) return offline("尚未选择已安装的本机模型");
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return offline("当前设备离线");

  const history = conversation(
    messages.slice(afterSafety),
    privateChatTerms(state, config.apiKey),
  );
  const system = buildCoachSystemPrompt(contextSummary, style);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (cloud) headers.Authorization = "Bearer " + config.apiKey.trim();
  const endpoint = cloud
    ? new URL(config.baseUrl.trim()).href.replace(/\/+$/, "") +
      "/chat/completions"
    : "/api/coach/chat";
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 18000);
  try {
    if (typeof window !== "undefined" && !matchesCurrentLlmConfig(config))
      return offline("模型配置或授权已变更，请核对当前设置");
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      signal: controller.signal,
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      body: JSON.stringify({
        model: config.model.trim(),
        messages: [{ role: "system", content: system }, ...history],
      }),
    });
    if (!response.ok) return offline("模型服务返回 HTTP " + response.status);
    const data = await response.json();
    const reply = cloud ? data?.choices?.[0]?.message?.content : data?.reply;
    if (typeof reply !== "string" || !reply.trim())
      return offline("模型服务未返回可读的回复");
    return { reply: reply.trim(), via: config.mode, answer };
  } catch (error) {
    if (signal?.aborted) throw new DOMException("对话已取消", "AbortError");
    if (
      controller.signal.aborted ||
      (error instanceof Error && error.name === "TimeoutError")
    )
      return offline("模型请求超时");
    return offline("无法连接模型服务或读取回复");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
