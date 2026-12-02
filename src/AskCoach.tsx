import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Send } from "lucide-react";
import type { CoachState } from "./coach";
import {
  coachAnswer,
  type Answer,
  type CoachDestination,
} from "./coachAnswers";
import { buildCoachContextSummary } from "./coachContext";
import { readCompanionStyle } from "./restPreferences";
import {
  requestCoachChat,
  matchesCurrentLlmConfig,
  routeCoachTurn,
  validateCloudConfig,
  type CoachChatMessage,
  type LlmCoachConfig,
} from "./llmCoach";

const prompts = [
  "我今天该从哪开始？",
  "我该选什么重量？",
  "这周练得怎么样？",
  "现场两台器械怎么选？",
  "我目前处于哪个阶段，什么时候能升级？",
  "下周先补哪个薄弱维度？",
  "按我的体态关注点，动作怎么自检？",
  "熬夜、疲劳或临时有事怎么调？",
];

interface Turn {
  question: string;
  answer: Answer;
  reply: string;
  via: "offline" | "ollama" | "cloud";
  fallbackReason?: string;
  safety?: "urgent" | "injury";
}

const configChanged =
  "教练配置已更新，对话已清空。请确认上方的教练模式后重新提问。";

function engineLabel(config: LlmCoachConfig) {
  if (config.mode === "cloud" && !validateCloudConfig(config))
    return "云端 AI · " + config.model;
  if (config.mode === "ollama" && config.model.trim())
    return "本机 Ollama · " + config.model;
  return "离线规则教练";
}

export function AskCoach({
  state,
  day,
  config,
  go,
  openSettings,
}: {
  state: CoachState;
  day: string;
  config: LlmCoachConfig;
  go: (to: CoachDestination) => void;
  openSettings: () => void;
}) {
  const [input, setInput] = useState("");
  const [thread, setThread] = useState<Turn[]>([]);
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState("");
  const threadConfig = useRef(config);
  const controller = useRef<AbortController | null>(null);
  const last = useRef<HTMLDivElement>(null);
  const questionField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (threadConfig.current !== config) {
      threadConfig.current = config;
      setInput("");
      setNotice(configChanged);
    }
    setThread([]);
    setPending("");
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, [config]);
  useEffect(() => {
    if (thread.length || pending)
      last.current?.scrollIntoView({ block: "nearest" });
  }, [thread.length, pending]);

  function newChat() {
    controller.current?.abort();
    controller.current = null;
    setThread([]);
    setPending("");
    setInput("");
    setNotice("");
    questionField.current?.focus();
  }

  function discardStaleThread() {
    newChat();
    setNotice(configChanged);
    window.dispatchEvent(new Event("novisfit-llm-change"));
  }

  async function ask(question: string) {
    const q = question.trim();
    if (!q) return;
    setNotice("");
    const intent = routeCoachTurn(q, thread.at(-1)?.safety);
    if (intent === "urgent" || intent === "injury") {
      controller.current?.abort();
      controller.current = null;
      setInput("");
      setPending("");
      const answer = coachAnswer(state, day, intent, q);
      setThread((rows) => [
        ...rows,
        {
          question: q,
          answer,
          reply: answer.body,
          via: "offline",
          safety: intent,
        },
      ]);
      return;
    }
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setInput("");
    setPending(q);
    // 安全分流开启新的模型上下文。离线规则答复可能引用本机标识，保留在界面。
    const messages: CoachChatMessage[] = [];
    for (const turn of thread) {
      if (turn.safety) messages.length = 0;
      else if (turn.via !== "offline")
        messages.push(
          { role: "user", content: turn.question },
          { role: "assistant", content: turn.reply },
        );
    }
    const history = [
      ...messages.slice(-10),
      { role: "user" as const, content: q },
    ];
    try {
      const contextSummary = buildCoachContextSummary(state, day);
      if (threadConfig.current !== config || !matchesCurrentLlmConfig(config)) {
        discardStaleThread();
        return;
      }
      const result = await requestCoachChat({
        state,
        day,
        messages: history,
        contextSummary,
        config,
        style: readCompanionStyle(),
        signal: current.signal,
      });
      if (current.signal.aborted) return;
      if (!matchesCurrentLlmConfig(config)) {
        discardStaleThread();
        return;
      }
      setThread((rows) => [...rows, { question: q, ...result }]);
    } catch {
      if (current.signal.aborted) return;
      const answer = coachAnswer(state, day, intent, q);
      setThread((rows) => [
        ...rows,
        {
          question: q,
          answer,
          reply: answer.body,
          via: "offline",
          fallbackReason: "模型暂时无法作答，已使用本地训练规则。",
        },
      ]);
    } finally {
      if (controller.current === current) {
        controller.current = null;
        setPending("");
      }
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(input);
  }

  const pendingIntent =
    pending && input.trim()
      ? routeCoachTurn(input, thread.at(-1)?.safety)
      : undefined;
  return (
    <div className="ask-coach">
      <div className="coach-toolbar">
        <strong className="coach-engine">{engineLabel(config)}</strong>
        <button type="button" className="linkbtn" onClick={openSettings}>
          前往设置
        </button>
        {(thread.length > 0 || pending) && (
          <button type="button" className="linkbtn" onClick={newChat}>
            新对话 / 清空
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      <p>可以问训练计划、现场器械和自己的实际记录，也可以继续追问。</p>
      {!thread.length && !pending && (
        <div className="coach-prompts">
          {prompts.map((q) => (
            <button key={q} className="secondary" onClick={() => void ask(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      <div className="coach-messages" aria-live="polite">
        {thread.map((row, i) => (
          <section key={i}>
            <p className="asked">{row.question}</p>
            <div className="answered">
              <small>
                {row.safety
                  ? "本地安全指引"
                  : row.via === "offline"
                    ? "离线知识与训练规则"
                    : engineLabel(config)}
              </small>
              {row.fallbackReason && (
                <p className="coach-fallback">{row.fallbackReason}</p>
              )}
              {row.via === "offline" && <h3>{row.answer.title}</h3>}
              <p className="coach-reply">
                {row.via === "offline" ? row.answer.body : row.reply}
              </p>
              {row.via === "offline" && row.answer.source && (
                <p>
                  <a
                    href={row.answer.source.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {row.answer.source.name}
                  </a>
                </p>
              )}
              {row.answer.to && (
                <button className="linkbtn" onClick={() => go(row.answer.to!)}>
                  {row.answer.action}
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </section>
        ))}
        {pending && (
          <section>
            <p className="asked">{pending}</p>
            <p className="muted" role="status">
              正在回复你的问题…
            </p>
          </section>
        )}
        <div ref={last} />
      </div>
      <form className="ask-form" onSubmit={submit}>
        <label htmlFor="coach-question">想问教练什么？</label>
        <div>
          <input
            ref={questionField}
            id="coach-question"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={350}
            placeholder={
              thread.length ? "继续追问…" : "例如：为什么还不能加重？"
            }
          />
          <button
            className="primary"
            aria-label="发送问题"
            disabled={
              !input.trim() ||
              Boolean(
                pending &&
                pendingIntent !== "urgent" &&
                pendingIntent !== "injury",
              )
            }
          >
            <Send size={16} />
          </button>
        </div>
      </form>
    </div>
  );
}
