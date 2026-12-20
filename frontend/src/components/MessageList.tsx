import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { MESSAGE_MAX_CHARS } from "../api";
import { toPlainText } from "../lib/markdown";
import type { UiMessage } from "../state/useChat";
import { AttachmentChip } from "./AttachmentChip";
import { IconArrowDown, IconCheck, IconCopy, IconPencil, IconRetry } from "./Icons";
import { Markdown, useCopy } from "./Markdown";

const JUMP_PX = 120;
// Space kept above a just-sent message, below the glass top bar.
const PIN_OFFSET = 52 + 16;

/** Seconds left until `at`, ticking once per second; 0 when passed or unset. */
function useCountdown(at?: number) {
  const left = () => (at ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : 0);
  const [secs, setSecs] = useState(left);
  useEffect(() => {
    setSecs(left());
    if (!at) return;
    const t = setInterval(() => {
      const s = left();
      setSecs(s);
      if (s === 0) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [at]);
  return secs;
}

function Assistant({ m, isLast, onRetry, onRegenerate }: {
  m: UiMessage;
  isLast: boolean;
  onRetry: () => void;
  onRegenerate: () => void;
}) {
  const { copied, copy } = useCopy();
  const wait = useCountdown(m.retryAt);
  if (m.status === "pending") {
    return (
      <div className="msg assistant">
        <span className="typing" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
    );
  }
  const done = !m.status;
  return (
    <div className={"msg assistant" + (m.status === "streaming" ? " streaming" : "")}>
      {m.content && <Markdown text={m.content} streaming={m.status === "streaming"} />}
      {m.status === "error" && (
        <div className="msg-error" role="alert">
          <span>{m.error}</span>
          {isLast && (
            <button type="button" className="btn btn-outline btn-sm" onClick={onRetry} disabled={wait > 0}>
              <IconRetry width={16} height={16} />
              {wait > 0 ? `Riprova tra ${wait} s` : "Riprova"}
            </button>
          )}
        </div>
      )}
      {done && (m.content || m.interrupted) && (
        <div className="msg-tools">
          {m.content && (
            <button
              type="button"
              className="icon-btn sm"
              onClick={() => copy(toPlainText(m.content))}
              aria-label="Copia risposta"
              title="Copia"
            >
              {copied ? <IconCheck width={16} height={16} /> : <IconCopy width={16} height={16} />}
            </button>
          )}
          {isLast && (
            <button type="button" className="icon-btn sm" onClick={onRegenerate} aria-label="Rigenera risposta" title="Rigenera">
              <IconRetry width={16} height={16} />
            </button>
          )}
          {m.interrupted && <span className="msg-flag">Risposta interrotta</span>}
        </div>
      )}
    </div>
  );
}

function EditBox({ initial, onCancel, onSubmit }: {
  initial: string;
  onCancel: () => void;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const area = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = area.current!;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [text]);

  useEffect(() => {
    const el = area.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const trimmed = text.trim();
  const ok = trimmed.length > 0 && text.length <= MESSAGE_MAX_CHARS && trimmed !== initial.trim();
  const submit = () => ok && onSubmit(trimmed);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div className="edit-box">
      <textarea
        ref={area}
        className="edit-input"
        value={text}
        rows={1}
        aria-label="Modifica messaggio"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
      />
      <div className="edit-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
          Annulla
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={submit} disabled={!ok}>
          Invia
        </button>
      </div>
    </div>
  );
}

export function MessageList({ messages, loading, streaming, editing, onEditingChange, onEdit, onRetry, onRegenerate }: {
  messages: UiMessage[];
  loading: boolean;
  streaming: boolean;
  /** Whether the last user message is open for editing. */
  editing: boolean;
  onEditingChange: (on: boolean) => void;
  onEdit: (text: string) => void;
  onRetry: () => void;
  onRegenerate: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const pinTarget = useRef<number | null>(null);
  const lastUserRef = useRef<HTMLDivElement>(null);
  const prevUserId = useRef<string | undefined>(undefined);
  const [showJump, setShowJump] = useState(false);
  const [announce, setAnnounce] = useState("");

  const last = messages[messages.length - 1];
  const lastUser = messages.findLast((m) => m.role === "user");
  const lastUserId = lastUser && (lastUser.key ?? lastUser.id);
  const lastUserIndex = messages.findLastIndex((m) => m.role === "user");

  // The spacer lets a just-sent message sit at the top while the reply is still short.
  // It shrinks as the reply grows, so nothing on screen moves.
  const fitSpacer = () => {
    const el = scroller.current;
    if (!el || !inner.current || !spacer.current) return;
    const need = pinTarget.current === null ? 0 : pinTarget.current + el.clientHeight - inner.current.offsetHeight;
    spacer.current.style.height = Math.max(0, need) + "px";
  };

  const updateJump = () => {
    const el = scroller.current;
    if (!el || !inner.current) return;
    setShowJump(inner.current.offsetHeight - (el.scrollTop + el.clientHeight) > JUMP_PX);
  };

  const jump = () => {
    const el = scroller.current;
    if (el && inner.current) el.scrollTo({ top: inner.current.offsetHeight - el.clientHeight, behavior: "smooth" });
  };

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || lastUserId === prevUserId.current) return;
    const first = prevUserId.current === undefined;
    prevUserId.current = lastUserId;

    if (first) {
      // Opening a conversation: start at the latest message.
      pinTarget.current = null;
      fitSpacer();
      el.scrollTop = el.scrollHeight;
      return;
    }
    const userEl = lastUserRef.current;
    if (!userEl) return;
    const top = userEl.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    pinTarget.current = Math.max(0, top - PIN_OFFSET);
    fitSpacer();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: pinTarget.current, behavior: reduce ? "auto" : "smooth" });
  }, [lastUserId]);

  useLayoutEffect(() => {
    fitSpacer();
    updateJump();
  }, [last?.content]);

  // Screen readers hear one announcement per finished reply, not every token.
  const prevStatus = useRef(last?.status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = last?.status;
    if (last?.role !== "assistant" || (was !== "streaming" && was !== "pending")) return;
    if (last.status === "error") setAnnounce("Risposta non riuscita.");
    else if (!last.status) setAnnounce("Risposta completata.");
  }, [last?.status, last?.role]);

  return (
    <div className="thread" ref={scroller} onScroll={updateJump}>
      <div className="thread-inner" ref={inner} aria-busy={loading}>
        {loading && messages.length === 0 ? (
          <div className="thread-loading" aria-label="Caricamento">
            <span className="typing">
              <i />
              <i />
              <i />
            </span>
          </div>
        ) : (
          messages.map((m, i) =>
            m.role === "user" ? (
              <div key={m.key ?? m.id} className="msg user" ref={i === lastUserIndex ? lastUserRef : undefined}>
                {m.attachments.length > 0 && (
                  <div className="chips end">
                    {m.attachments.map((a) => (
                      <AttachmentChip key={a.id} name={a.name} mime={a.mime} size={a.size} />
                    ))}
                  </div>
                )}
                {editing && i === lastUserIndex ? (
                  <EditBox
                    initial={m.content}
                    onCancel={() => onEditingChange(false)}
                    onSubmit={(text) => {
                      onEditingChange(false);
                      onEdit(text);
                    }}
                  />
                ) : (
                  <div className="bubble-row">
                    {i === lastUserIndex && !streaming && (
                      <button
                        type="button"
                        className="icon-btn sm bubble-edit"
                        onClick={() => onEditingChange(true)}
                        aria-label="Modifica messaggio"
                        title="Modifica"
                      >
                        <IconPencil width={16} height={16} />
                      </button>
                    )}
                    <div className="bubble">{m.content}</div>
                  </div>
                )}
              </div>
            ) : (
              <Assistant
                key={m.key ?? m.id}
                m={m}
                isLast={i === messages.length - 1}
                onRetry={onRetry}
                onRegenerate={onRegenerate}
              />
            ),
          )
        )}
      </div>
      <div ref={spacer} aria-hidden="true" />
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <button
        type="button"
        className={"jump" + (showJump ? " visible" : "")}
        onClick={jump}
        aria-label="Vai all'ultimo messaggio"
        tabIndex={showJump ? 0 : -1}
      >
        <IconArrowDown width={18} height={18} />
      </button>
    </div>
  );
}
