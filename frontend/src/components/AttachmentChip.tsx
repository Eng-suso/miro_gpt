import { UPLOAD_TYPES } from "../api";
import { IconClose, IconDoc } from "./Icons";

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export function AttachmentChip({ name, mime, size, state, onRemove, onRetry }: {
  name: string;
  mime: string;
  size: number;
  state?: "uploading" | "error";
  onRemove?: () => void;
  onRetry?: () => void;
}) {
  const label = state === "uploading" ? "Caricamento…" : state === "error" ? "Errore" : `${UPLOAD_TYPES[mime] ?? "File"} · ${formatSize(size)}`;
  return (
    <div className={"chip" + (state ? ` ${state}` : "")}>
      <span className="chip-icon">
        <IconDoc width={18} height={18} />
      </span>
      <span className="chip-text">
        <span className="chip-name">{name}</span>
        {state === "error" && onRetry ? (
          <button type="button" className="chip-retry" onClick={onRetry}>
            Non caricato · Riprova
          </button>
        ) : (
          <span className="chip-meta">{label}</span>
        )}
      </span>
      {onRemove && (
        <button type="button" className="chip-remove" onClick={onRemove} aria-label={`Rimuovi ${name}`}>
          <IconClose width={14} height={14} />
        </button>
      )}
    </div>
  );
}
