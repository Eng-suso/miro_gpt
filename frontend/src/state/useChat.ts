import { useCallback, useEffect, useRef, useState } from "react";
import { api, readEvents, ApiError, type Attachment, type Conversation, type Message } from "../api";
import { titleFrom } from "../lib/text";

// `key` stays fixed when the server replaces a temporary id, so React never remounts the row.
export type UiMessage = Message & {
  key?: string;
  status?: "pending" | "streaming" | "error";
  error?: string;
  /** Epoch ms before which a retry would be rate limited again. */
  retryAt?: number;
  /** The request failed before the server accepted it; retrying must repeat this action. */
  unsent?: "send" | "edit" | "regenerate";
  /** Stopped by the user before the end. Client-side only: lost on reload. */
  interrupted?: boolean;
};

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

const UNDO_MS = 5000;

function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "rate_limited") return "Hai inviato troppi messaggi in poco tempo.";
    return e.message;
  }
  if (e instanceof TypeError) return "Connessione assente. Controlla la rete e riprova.";
  return "Qualcosa è andato storto. Riprova.";
}

export function useChat() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, UiMessage[]>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  // Conversations with a reply in flight. Each one streams independently.
  const [streamingIds, setStreamingIds] = useState<ReadonlySet<string>>(new Set());
  const [toast, setToast] = useState<Toast | null>(null);

  const controllers = useRef(new Map<string, AbortController>());
  const loaded = useRef(new Set<string>());
  const pendingDeletes = useRef(new Map<string, number>());
  const draftThreadId = useRef<string | null>(null);

  const getDraftThreadId = useCallback(() => {
    draftThreadId.current ??= crypto.randomUUID();
    return draftThreadId.current;
  }, []);

  const upload = (file: File, signal: AbortSignal) =>
    api.upload(activeId ?? getDraftThreadId(), file, signal);

  const showToast = useCallback((t: Omit<Toast, "id">) => setToast({ ...t, id: Date.now() }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    api
      .listConversations()
      .then((p) => setConversations(p.items))
      .catch((e) => showToast({ text: errorText(e) }))
      .finally(() => setLoadingList(false));
  }, [showToast]);

  const markStreaming = (convId: string, on: boolean) =>
    setStreamingIds((s) => {
      const next = new Set(s);
      if (on) next.add(convId);
      else next.delete(convId);
      return next;
    });

  const patchMessages = (convId: string, fn: (list: UiMessage[]) => UiMessage[]) =>
    setMessages((m) => ({ ...m, [convId]: fn(m[convId] ?? []) }));

  const touch = (convId: string, patch: Partial<Conversation> = {}) =>
    setConversations((list) => {
      const c = list.find((c) => c.id === convId);
      if (!c) return list;
      return [{ ...c, ...patch, updated_at: new Date().toISOString() }, ...list.filter((x) => x.id !== convId)];
    });

  const select = useCallback(
    async (id: string | null) => {
      setActiveId(id);
      // Never refetch a loaded conversation: it could overwrite a reply still streaming.
      if (!id || loaded.current.has(id)) return;
      loaded.current.add(id);
      setLoadingMessages(true);
      try {
        const page = await api.listMessages(id);
        setMessages((m) => ({ ...m, [id]: page.items }));
      } catch (e) {
        loaded.current.delete(id);
        if (e instanceof ApiError && e.status === 404) {
          setActiveId((cur) => (cur === id ? null : cur));
          showToast({ text: "Questa chat non esiste più." });
        } else {
          showToast({ text: errorText(e) });
        }
      } finally {
        setLoadingMessages(false);
      }
    },
    [showToast],
  );

  /**
   * Reads one reply stream into the assistant row `asstKey`. The user row `userKey` is replaced
   * by the server's copy on `message_start` (null when regenerating).
   */
  const runStream = async (
    id: string,
    asstKey: string,
    userKey: string | null,
    kind: "send" | "edit" | "regenerate",
    open: (signal: AbortSignal) => Promise<ReadableStream<Uint8Array>>,
  ) => {
    let accepted = false;
    const ctrl = new AbortController();
    controllers.current.set(id, ctrl);
    markStreaming(id, true);
    const setAsst = (fn: (m: UiMessage) => UiMessage) =>
      patchMessages(id, (l) => l.map((m) => (m.key === asstKey ? fn(m) : m)));

    try {
      for await (const ev of readEvents(await open(ctrl.signal))) {
        switch (ev.event) {
          case "message_start": {
            accepted = true;
            const { user_message, assistant_message_id } = ev.data;
            patchMessages(id, (l) =>
              l.map((m) =>
                user_message && (m.key ?? m.id) === userKey
                  ? { ...user_message, key: userKey ?? undefined }
                  : m.key === asstKey
                    ? { ...m, id: assistant_message_id }
                    : m,
              ),
            );
            break;
          }
          case "token":
            setAsst((m) => ({ ...m, status: "streaming", content: m.content + ev.data.delta }));
            break;
          case "title":
            touch(id, { title: ev.data.title });
            break;
          case "message_end":
            setAsst(() => ({ ...ev.data.message, key: asstKey, status: undefined }));
            break;
          case "error":
            setAsst((m) => ({ ...m, status: "error", error: ev.data.message }));
            break;
        }
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setAsst((m) => ({ ...m, status: undefined, interrupted: true }));
      } else {
        const retryAt = e instanceof ApiError && e.retryAfter ? Date.now() + e.retryAfter * 1000 : undefined;
        setAsst((m) => ({ ...m, status: "error", error: errorText(e), retryAt, unsent: accepted ? undefined : kind }));
      }
    } finally {
      controllers.current.delete(id);
      markStreaming(id, false);
    }
  };

  const send = useCallback(
    async (content: string, attachments: Attachment[] = []) => {
      let convId = activeId;
      if (convId && controllers.current.has(convId)) return;
      try {
        if (!convId) {
          // Provisional title so the sidebar never shows a generic label while the first reply streams.
          const c = await api.createConversation(getDraftThreadId(), titleFrom(content));
          if (controllers.current.has(c.id)) return;
          draftThreadId.current = null;
          convId = c.id;
          setConversations((l) => [c, ...l.filter((item) => item.id !== c.id)]);
          setMessages((m) => ({ ...m, [c.id]: [] }));
          loaded.current.add(c.id);
          setActiveId(c.id);
        }
      } catch (e) {
        showToast({ text: errorText(e) });
        return;
      }
      const id = convId;

      const userKey = "tmp-" + crypto.randomUUID();
      const asstKey = "tmp-" + crypto.randomUUID();
      const stamp = new Date().toISOString();
      patchMessages(id, (l) => [
        ...l,
        { id: userKey, key: userKey, role: "user", content, attachments, created_at: stamp },
        { id: asstKey, key: asstKey, role: "assistant", content: "", attachments: [], created_at: stamp, status: "pending" },
      ]);
      touch(id);
      await runStream(id, asstKey, userKey, "send", (signal) =>
        api.sendMessage(id, { content, attachment_ids: attachments.map((a) => a.id) }, signal),
      );
    },
    [activeId, getDraftThreadId, showToast],
  );

  /** Replaces the last reply in place: the user message stays where it is. */
  const regenerate = useCallback(async () => {
    const id = activeId;
    if (!id || controllers.current.has(id)) return;
    const list = messages[id] ?? [];
    const lastUser = list.findLastIndex((m) => m.role === "user");
    if (lastUser === -1) return;

    const old = list[lastUser + 1];
    const asstKey = old?.key ?? old?.id ?? "tmp-" + crypto.randomUUID();
    const stamp = new Date().toISOString();
    patchMessages(id, (l) => [
      ...l.slice(0, lastUser + 1),
      { id: asstKey, key: asstKey, role: "assistant", content: "", attachments: [], created_at: stamp, status: "pending" },
    ]);
    await runStream(id, asstKey, null, "regenerate", (signal) => api.regenerate(id, signal));
  }, [activeId, messages]);

  /** Rewrites the last user message and replaces everything after it. */
  const edit = useCallback(
    async (content: string) => {
      const id = activeId;
      if (!id || controllers.current.has(id)) return;
      const list = messages[id] ?? [];
      const lastUser = list.findLastIndex((m) => m.role === "user");
      if (lastUser === -1) return;

      const user = list[lastUser];
      const userKey = user.key ?? user.id;
      const asstKey = "tmp-" + crypto.randomUUID();
      const stamp = new Date().toISOString();
      patchMessages(id, (l) => [
        ...l.slice(0, lastUser),
        { ...user, key: userKey, content },
        { id: asstKey, key: asstKey, role: "assistant", content: "", attachments: [], created_at: stamp, status: "pending" },
      ]);
      touch(id);
      await runStream(id, asstKey, userKey, "edit", (signal) => api.edit(id, content, signal));
    },
    [activeId, messages],
  );

  /** "Riprova" on a failed reply: repeat whatever the server never received, else regenerate. */
  const retry = useCallback(() => {
    if (!activeId) return;
    const list = messages[activeId] ?? [];
    const last = list[list.length - 1];
    const user = list[list.length - 2];
    if (last?.unsent === "send" && user?.role === "user") {
      patchMessages(activeId, (l) => l.slice(0, -2));
      void send(user.content, user.attachments);
    } else if (last?.unsent === "edit" && user?.role === "user") {
      void edit(user.content);
    } else {
      void regenerate();
    }
  }, [activeId, messages, send, edit, regenerate]);

  const stop = useCallback(() => {
    if (activeId) controllers.current.get(activeId)?.abort();
  }, [activeId]);

  const rename = useCallback(
    async (id: string, title: string) => {
      const prev = conversations.find((c) => c.id === id);
      if (!prev || prev.title === title) return;
      setConversations((l) => l.map((c) => (c.id === id ? { ...c, title } : c)));
      try {
        await api.renameConversation(id, title);
      } catch (e) {
        setConversations((l) => l.map((c) => (c.id === id ? prev : c)));
        showToast({ text: errorText(e) });
      }
    },
    [conversations, showToast],
  );

  /** Hides the conversation now and deletes it server-side after the undo window. */
  const remove = useCallback(
    (id: string) => {
      const index = conversations.findIndex((c) => c.id === id);
      const conv = conversations[index];
      if (!conv) return;
      const wasActive = activeId === id;
      controllers.current.get(id)?.abort();
      setConversations((l) => l.filter((c) => c.id !== id));
      if (wasActive) setActiveId(null);

      const timer = window.setTimeout(() => {
        pendingDeletes.current.delete(id);
        api.deleteConversation(id).catch((e) => showToast({ text: errorText(e) }));
      }, UNDO_MS);
      pendingDeletes.current.set(id, timer);

      showToast({
        text: "Chat eliminata",
        action: {
          label: "Annulla",
          run: () => {
            window.clearTimeout(pendingDeletes.current.get(id));
            pendingDeletes.current.delete(id);
            setConversations((l) => {
              const next = [...l];
              next.splice(Math.min(index, next.length), 0, conv);
              return next;
            });
            // Undo puts the user back exactly where they were.
            if (wasActive) setActiveId(id);
          },
        },
      });
    },
    [conversations, activeId, showToast],
  );

  // Send pending deletes if the tab closes during the undo window.
  useEffect(() => {
    const flush = () => {
      for (const [id, t] of pendingDeletes.current) {
        window.clearTimeout(t);
        void api.deleteConversation(id, { keepalive: true });
      }
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  return {
    conversations,
    loadingList,
    activeId,
    active: conversations.find((c) => c.id === activeId) ?? null,
    messages: activeId ? (messages[activeId] ?? []) : [],
    loadingMessages,
    streaming: activeId !== null && streamingIds.has(activeId),
    streamingIds,
    toast,
    dismissToast,
    showToast,
    select,
    upload,
    send,
    regenerate,
    edit,
    retry,
    stop,
    rename,
    remove,
  };
}

export type Chat = ReturnType<typeof useChat>;
