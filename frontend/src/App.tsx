import { useEffect, useRef, useState, type DragEvent } from "react";
import { Composer, type ComposerHandle } from "./components/Composer";
import { EmptyState } from "./components/EmptyState";
import { IconAuto, IconMoon, IconPlus, IconSidebar, IconSun } from "./components/Icons";
import { MessageList } from "./components/MessageList";
import { Sidebar } from "./components/Sidebar";
import { ToastView } from "./components/ToastView";
import { APP_NAME } from "./config";
import { useChat } from "./state/useChat";
import { useTheme } from "./state/useTheme";

const THEME_LABEL = { system: "Tema: sistema", light: "Tema: chiaro", dark: "Tema: scuro" } as const;

// Each conversation lives at /c/:id so reload, back/forward and shared links work.
const pathFor = (id: string | null) => (id ? `/c/${id}` : "/");
const idFromPath = () => /^\/c\/([\w-]+)\/?$/.exec(location.pathname)?.[1] ?? null;

export default function App() {
  const chat = useChat();
  const { theme, cycle } = useTheme();
  const composer = useRef<ComposerHandle>(null);
  const [drawer, setDrawer] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const dragDepth = useRef(0);

  const { select } = chat;
  useEffect(() => {
    void select(idFromPath());
    const onPop = () => void select(idFromPath());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [select]);

  // Leaving a conversation closes its edit box.
  useEffect(() => setEditing(false), [chat.activeId]);

  useEffect(() => {
    const path = pathFor(chat.activeId);
    if (location.pathname !== path) history.pushState(null, "", path);
  }, [chat.activeId]);

  const title = chat.active?.title ?? APP_NAME;
  useEffect(() => {
    document.title = chat.active ? `${chat.active.title} · ${APP_NAME}` : APP_NAME;
  }, [chat.active]);

  const newChat = () => {
    chat.select(null);
    setDrawer(false);
    composer.current?.focus();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (drawer) setDrawer(false);
        else if (chat.streaming) chat.stop();
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (matchMedia("(max-width: 860px)").matches) setDrawer(true);
        document.getElementById("chat-search")?.focus();
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChat();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const dropHandlers = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current++;
      setDragging(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      if (--dragDepth.current === 0) setDragging(false);
    },
    onDragOver: (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      composer.current?.addFiles(e.dataTransfer.files);
    },
  };

  const ThemeIcon = theme === "light" ? IconSun : theme === "dark" ? IconMoon : IconAuto;
  const empty = chat.messages.length === 0 && !chat.loadingMessages;

  return (
    <div className="app">
      <Sidebar
        conversations={chat.conversations}
        loading={chat.loadingList}
        activeId={chat.activeId}
        streamingIds={chat.streamingIds}
        open={drawer}
        onClose={() => setDrawer(false)}
        onSelect={(id) => {
          chat.select(id);
          setDrawer(false);
        }}
        onNew={newChat}
        onRename={chat.rename}
        onDelete={chat.remove}
        onToast={(text) => chat.showToast({ text })}
      />
      <div className={"scrim" + (drawer ? " visible" : "")} onClick={() => setDrawer(false)} aria-hidden="true" />

      <main className="main" {...dropHandlers}>
        <header className="topbar">
          <button type="button" className="icon-btn only-mobile" aria-label="Apri conversazioni" onClick={() => setDrawer(true)}>
            <IconSidebar />
          </button>
          <p className="topbar-title" title={title}>
            {title}
          </p>
          <div className="topbar-actions">
            <button type="button" className="icon-btn only-mobile" aria-label="Nuova chat" onClick={newChat}>
              <IconPlus />
            </button>
            <button type="button" className="icon-btn" aria-label={THEME_LABEL[theme]} title={THEME_LABEL[theme]} onClick={cycle}>
              <ThemeIcon />
            </button>
          </div>
        </header>

        {empty ? (
          <EmptyState key={chat.activeId ?? "new"} onPick={(p) => chat.send(p)} />
        ) : (
          <MessageList
            key={chat.activeId}
            messages={chat.messages}
            loading={chat.loadingMessages}
            streaming={chat.streaming}
            editing={editing}
            onEditingChange={(on) => {
              setEditing(on);
              if (!on) composer.current?.focus();
            }}
            onEdit={chat.edit}
            onRetry={chat.retry}
            onRegenerate={chat.regenerate}
          />
        )}

        <div className="composer-dock">
          <Composer
            key={chat.activeId ?? "new"}
            ref={composer}
            draftKey={chat.activeId ?? "new"}
            streaming={chat.streaming}
            onUpload={chat.upload}
            onSend={chat.send}
            onStop={chat.stop}
            onError={(text) => chat.showToast({ text })}
            onEditLast={chat.messages.some((m) => m.role === "user") && !chat.streaming ? () => setEditing(true) : undefined}
          />
          <p className="disclaimer">{APP_NAME} può commettere errori. Verifica le informazioni importanti.</p>
        </div>

        <div className={"dropzone" + (dragging ? " visible" : "")} aria-hidden="true">
          <div className="card dropzone-card">
            <p className="dropzone-title">Rilascia per allegare</p>
            <p className="dropzone-text">PDF, DOCX o TXT fino a 10 MB</p>
          </div>
        </div>
      </main>

      <ToastView toast={chat.toast} onDismiss={chat.dismissToast} />
    </div>
  );
}
