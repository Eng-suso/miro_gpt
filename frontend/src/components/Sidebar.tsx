import { useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from "react";
import type { Conversation } from "../api";
import { AccountMenu } from "./AccountMenu";
import { IconClose, IconPencil, IconPlus, IconTrash } from "./Icons";

interface Props {
  conversations: Conversation[];
  loading: boolean;
  activeId: string | null;
  streamingIds: ReadonlySet<string>;
  open: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onToast: (text: string) => void;
}

const DAY = 86_400_000;
const SWIPE_CLOSE_PX = 64;

/** Case- and accent-insensitive, so "citta" finds "Città". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

function groupLabel(iso: string): string {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const t = new Date(iso).getTime();
  if (t >= startOfToday) return "Oggi";
  if (t >= startOfToday - DAY) return "Ieri";
  if (t >= startOfToday - 7 * DAY) return "Ultimi 7 giorni";
  if (t >= startOfToday - 30 * DAY) return "Ultimi 30 giorni";
  return "Meno recenti";
}

function group(list: Conversation[]) {
  const groups: { label: string; items: Conversation[] }[] = [];
  for (const c of list) {
    const label = groupLabel(c.updated_at);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(c);
    else groups.push({ label, items: [c] });
  }
  return groups;
}

function Item({ conv, active, streaming, onSelect, onRename, onDelete }: {
  conv: Conversation;
  active: boolean;
  streaming: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(conv.title);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  const commit = () => {
    const t = draft.trim().slice(0, 120);
    if (t) onRename(t);
    else setDraft(conv.title);
    setEditing(false);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") {
      e.preventDefault();
      setDraft(conv.title);
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <li className="conv editing">
        <input
          ref={input}
          className="conv-input"
          value={draft}
          maxLength={120}
          aria-label="Nuovo titolo"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={onKey}
        />
      </li>
    );
  }

  return (
    <li className={"conv" + (active ? " active" : "")}>
      <button type="button" className="conv-main" onClick={onSelect} aria-current={active ? "page" : undefined}>
        <span className="conv-title">{conv.title}</span>
        {streaming && <span className="conv-live" aria-label="Risposta in corso" />}
      </button>
      <div className="conv-actions">
        <button
          type="button"
          className="icon-btn sm"
          aria-label={`Rinomina ${conv.title}`}
          onClick={() => {
            setDraft(conv.title);
            setEditing(true);
          }}
        >
          <IconPencil width={16} height={16} />
        </button>
        <button type="button" className="icon-btn sm" aria-label={`Elimina ${conv.title}`} onClick={onDelete}>
          <IconTrash width={16} height={16} />
        </button>
      </div>
    </li>
  );
}

export function Sidebar({ conversations, loading, activeId, streamingIds, open, onClose, onSelect, onNew, onRename, onDelete, onToast }: Props) {
  const [query, setQuery] = useState("");
  const q = fold(query.trim());
  const shown = q ? conversations.filter((c) => fold(c.title).includes(q)) : conversations;

  // Drag the mobile drawer left to close it; it follows the finger until released.
  const panel = useRef<HTMLElement>(null);
  const touch = useRef<{ x: number; y: number; dx: number; horizontal: boolean | null } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    if (!open) return;
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, horizontal: null };
  };
  const onTouchMove = (e: TouchEvent) => {
    const t = touch.current;
    if (!t) return;
    const dx = e.touches[0].clientX - t.x;
    const dy = e.touches[0].clientY - t.y;
    t.horizontal ??= Math.abs(dx) > 8 || Math.abs(dy) > 8 ? Math.abs(dx) > Math.abs(dy) : null;
    if (!t.horizontal) return;
    t.dx = Math.min(0, dx);
    panel.current!.style.transition = "none";
    panel.current!.style.transform = `translateX(${t.dx}px)`;
  };
  const onTouchEnd = () => {
    const t = touch.current;
    touch.current = null;
    if (!t?.horizontal) return;
    panel.current!.style.transition = "";
    panel.current!.style.transform = "";
    if (t.dx < -SWIPE_CLOSE_PX) onClose();
  };

  return (
    <aside
      ref={panel}
      className={"sidebar" + (open ? " open" : "")}
      aria-label="Conversazioni"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      <div className="sidebar-top">
        <button type="button" className="btn btn-secondary btn-block" onClick={onNew}>
          <IconPlus width={18} height={18} />
          Nuova chat
        </button>
        <button type="button" className="icon-btn only-mobile" aria-label="Chiudi conversazioni" onClick={onClose}>
          <IconClose />
        </button>
      </div>

      {conversations.length > 0 && (
        <div className="sidebar-search">
          <input
            id="chat-search"
            type="search"
            className="search-input"
            placeholder="Cerca nelle chat"
            aria-label="Cerca nelle chat"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                setQuery("");
              }
            }}
          />
        </div>
      )}

      <nav className="sidebar-list">
        {loading ? (
          <ul className="skeleton" aria-hidden="true">
            {[72, 54, 64, 48].map((w, i) => (
              <li key={i} style={{ width: `${w}%` }} />
            ))}
          </ul>
        ) : conversations.length === 0 ? (
          <p className="sidebar-empty">Le tue chat appariranno qui.</p>
        ) : shown.length === 0 ? (
          <p className="sidebar-empty">Nessuna chat con “{query.trim()}”.</p>
        ) : (
          group(shown).map((g) => (
            <section key={g.label} className="conv-group">
              <h2 className="conv-label">{g.label}</h2>
              <ul>
                {g.items.map((c) => (
                  <Item
                    key={c.id}
                    conv={c}
                    active={c.id === activeId}
                    streaming={streamingIds.has(c.id)}
                    onSelect={() => onSelect(c.id)}
                    onRename={(t) => onRename(c.id, t)}
                    onDelete={() => onDelete(c.id)}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </nav>

      <AccountMenu onToast={onToast} />
    </aside>
  );
}
