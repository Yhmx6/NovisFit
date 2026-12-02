import { applyEvent, emptyState, makeEvent, replay } from "./coach.ts";
import { resetRestPreferences } from "./restPreferences.ts";
import { clearLlmConfig } from "./llmCoach.ts";
import {
  compareArchive,
  stableValue,
  trainingArchive,
  type TrainingArchive,
} from "./backup.ts";
import type { CoachCommand, CoachEvent, CoachState } from "./coach.ts";

const databaseName = "private-gym-coach";
const eventStore = "events";
const metaStore = "archive-meta";
const generationKey = "generation";
const topic = "private-gym-coach-changed";
const signalKey = "private-gym-coach:tab-signal";
let connection: Promise<IDBDatabase> | undefined;
let channel: BroadcastChannel | undefined;
type Change = "changed" | "reset";
const subscribers = new Set<(reason: Change) => void>();

function notify(reason: Change) {
  for (const subscriber of subscribers) {
    try {
      subscriber(reason);
    } catch (error) {
      console.error("训练记录订阅更新失败。", error);
    }
  }
}
function onStorage(event: StorageEvent) {
  if (
    event.key === signalKey &&
    (event.newValue === "reset" || event.newValue === "changed")
  )
    notify(event.newValue);
}
/** 只传变更信号。每个标签页重新读同一个有序日志。 */
export function subscribeCoach(
  subscriber: (reason: Change) => void,
): () => void {
  if (!subscribers.size) {
    if (typeof window !== "undefined")
      window.addEventListener("storage", onStorage);
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(topic);
        channel.onmessage = (event) => {
          if (event.data === "changed" || event.data === "reset")
            notify(event.data);
        };
      }
    } catch {
      // 受限浏览器仍可接收 storage 或前台重读。
    }
  }
  subscribers.add(subscriber);
  return () => {
    subscribers.delete(subscriber);
    if (!subscribers.size) {
      channel?.close();
      channel = undefined;
      if (typeof window !== "undefined")
        window.removeEventListener("storage", onStorage);
    }
  };
}
function broadcast(reason: Change) {
  notify(reason);
  try {
    if (channel) {
      channel.postMessage(reason);
      return;
    }
    if (typeof BroadcastChannel !== "undefined") {
      const outgoing = new BroadcastChannel(topic);
      try {
        outgoing.postMessage(reason);
      } finally {
        outgoing.close();
      }
      return;
    }
  } catch {
    /* 已提交的数据不受通知通道失败影响。 */
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(signalKey, reason);
      window.localStorage.removeItem(signalKey);
    } catch {
      /* 允许浏览器在重新聚焦时刷新。 */
    }
  }
}
function connect(): Promise<IDBDatabase> {
  if (connection) return connection;
  connection = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("此浏览器无法持久保存训练记录，请允许本地存储。"));
      return;
    }
    const request = indexedDB.open(databaseName, 2);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(eventStore)) {
        const store = db.createObjectStore(eventStore, { autoIncrement: true });
        store.createIndex("eventId", "id", { unique: true });
      }
      if (!db.objectStoreNames.contains(metaStore))
        db.createObjectStore(metaStore).put(0, generationKey);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error("另一个旧页面仍占用本地档案，请关闭旧页面后重试。"));
    };
    request.onerror = () =>
      reject(request.error ?? new Error("打开训练档案失败。"));
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      resolve(db);
    };
  }).catch((err) => {
    connection = undefined;
    throw err;
  });
  return connection;
}
export interface StoredCoachState extends CoachState {
  storageGeneration: number;
}
/** 表单捕获打开时的代号；旧档案从零开始。 */
export function coachGeneration(state: CoachState): number {
  return "storageGeneration" in state &&
    typeof state.storageGeneration === "number"
    ? state.storageGeneration
    : 0;
}
interface Archive {
  events: IDBObjectStore;
  meta: IDBObjectStore;
  generation: number;
  read<R>(request: IDBRequest<R>, handle: (result: R) => void): void;
}
async function withArchive<T>(
  mode: "readonly" | "readwrite",
  operation: (archive: Archive, finish: (result: T) => void) => void,
): Promise<T> {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([eventStore, metaStore], mode);
    const events = transaction.objectStore(eventStore);
    const meta = transaction.objectStore(metaStore);
    let result: T;
    let failure: unknown;
    const read: Archive["read"] = (request, handle) => {
      request.onsuccess = () => {
        try {
          handle(request.result);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
    };
    read(meta.get(generationKey), (generation) => {
      if (!Number.isSafeInteger(generation) || generation < 0)
        throw new Error("无法核对本地档案版本，请重新打开应用后再试。");
      operation({ events, meta, generation, read }, (value) => {
        result = value;
      });
    });
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () =>
      reject(
        failure ?? transaction.error ?? new Error("本地档案操作中断，请重试。"),
      );
  });
}
export function loadCoach(): Promise<StoredCoachState> {
  return withArchive("readonly", ({ events, generation, read }, finish) => {
    read(events.getAll(), (rows) =>
      finish({
        ...replay(rows as CoachEvent[]),
        storageGeneration: generation,
      }),
    );
  });
}
/** 测试档案无法回放时，仍可核对待清空的档案版本。 */
export function loadCoachGeneration(): Promise<number> {
  return withArchive("readonly", ({ generation }, finish) =>
    finish(generation),
  );
}
function checkGeneration(actual: number, expected: number) {
  if (actual !== expected)
    throw new Error("本机档案已清空，旧页面的操作已失效，请重新打开后再填写。");
}
/** 删除测量的全部更正版本，保留事件编号和回放次序。旧备份不覆盖已删除的版本。 */
export async function eraseMeasurement(
  recordId: string,
  revision: string,
  expectedGeneration: number,
) {
  const marker = makeEvent({ type: "redactedMeasurement" });
  await withArchive<void>(
    "readwrite",
    ({ events, generation, read }, finish) => {
      checkGeneration(generation, expectedGeneration);
      read(events.getAll(), (eventsList: CoachEvent[]) => {
        const current = replay(eventsList).measurements.find(
          (item) => item.id === recordId,
        );
        if (!current || current.revision !== revision)
          throw new Error("这条测量已在其他页面更新，请重新核对。");
        read(events.getAllKeys(), (keys) => {
          eventsList.forEach((row, i) => {
            if (
              row.command.type === "recordMeasurement" &&
              row.command.id === recordId
            )
              events.put(
                { ...row, command: { type: "redactedMeasurement" } },
                keys[i],
              );
          });
          events.add(marker);
          finish();
        });
      });
    },
  );
  broadcast("changed");
}

export function exportArchive(): Promise<TrainingArchive> {
  return withArchive("readonly", ({ events, read }, finish) =>
    read(events.getAll(), (rows) =>
      finish(trainingArchive(rows as CoachEvent[])),
    ),
  );
}

export async function restoreArchive(
  archive: TrainingArchive,
  expectedGeneration: number,
): Promise<StoredCoachState> {
  const result = await withArchive<StoredCoachState>(
    "readwrite",
    ({ events, generation, read }, finish) => {
      checkGeneration(generation, expectedGeneration);
      read(events.getAll(), (rows) => {
        const local = rows as CoachEvent[];
        const comparison = compareArchive(local, archive.events);
        if (comparison.status === "diverged")
          throw new Error(
            "本机和备份各有不同记录。请将备份恢复到空白浏览器档案，以保留两份记录。",
          );
        const additional = archive.events.slice(local.length);
        const state = replay([...local, ...additional]);
        for (const event of additional) events.add(event);
        finish({ ...state, storageGeneration: generation });
      });
    },
  );
  broadcast("changed");
  return result;
}

export interface PrivatePhoto {
  id: string;
  day: string;
  view: "front" | "side";
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  cipher: ArrayBuffer;
}
const photoKey = "private-photos";
export function listPhotos(): Promise<PrivatePhoto[]> {
  return withArchive("readonly", ({ meta, read }, finish) =>
    read(meta.get(photoKey), (rows) => finish(rows ?? [])),
  );
}
export async function changePhoto(
  expectedGeneration: number,
  id: string,
  photo: PrivatePhoto | null,
) {
  await withArchive<void>("readwrite", ({ meta, generation, read }, finish) => {
    checkGeneration(generation, expectedGeneration);
    read(meta.get(photoKey), (rows: PrivatePhoto[] | undefined) => {
      const updated = (rows ?? []).filter((row) => row.id !== id);
      if (photo) updated.push(photo);
      meta.put(updated, photoKey);
      finish();
    });
  });
  broadcast("changed");
}
/** 读、校验和追加属于同一个事务。IndexedDB 对同存储区的并发写事务排队。 */
export async function dispatch(
  command: CoachCommand,
  id?: string,
  expectedGeneration = 0,
): Promise<StoredCoachState> {
  const event = makeEvent(command, id);
  const result = await withArchive<{
    state: StoredCoachState;
    changed: boolean;
  }>("readwrite", ({ events, generation, read }, finish) => {
    checkGeneration(generation, expectedGeneration);
    read(events.getAll(), (rows) => {
      const history = rows as CoachEvent[];
      const old = history.find((e) => e.id === event.id);
      let state = replay(history);
      if (old) {
        if (stableValue(old.command) !== stableValue(command))
          throw new Error("这条操作编号已用于另一项更改。");
      } else {
        state = applyEvent(state, event);
        events.add(event);
      }
      finish({
        state: { ...state, storageGeneration: generation },
        changed: !old,
      });
    });
  });
  if (result.changed) broadcast("changed");
  return result.state;
}
/** 只清应用的个人事件。清日志与更换代号在同一事务中提交，不依赖旧日志能够重放。 */
export async function resetCoach(
  expectedGeneration: number,
): Promise<StoredCoachState> {
  const state = await withArchive<StoredCoachState>(
    "readwrite",
    ({ events, meta, generation }, finish) => {
      checkGeneration(generation, expectedGeneration);
      const next = generation + 1;
      if (!Number.isSafeInteger(next))
        throw new Error("本地档案版本无效，无法清空。");
      events.clear();
      meta.delete(photoKey);
      meta.put(next, generationKey);
      finish({ ...emptyState(), storageGeneration: next });
    },
  );
  resetRestPreferences();
  clearLlmConfig();
  broadcast("reset");
  return state;
}
