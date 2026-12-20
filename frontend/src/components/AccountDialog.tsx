import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../state/auth";
import { Avatar } from "./Avatar";
import { IconClose, IconLogout } from "./Icons";

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeStyle: "short" }).format(new Date(iso));

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex]:not([tabindex="-1"])';

export function AccountDialog({ onClose, onToast }: { onClose: () => void; onToast: (text: string) => void }) {
  const { user, updateProfile, signOut, deleteAccount } = useAuth();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const fromUser = () => ({
    display_name: user?.display_name ?? "",
    company: user?.company ?? "",
    job_title: user?.job_title ?? "",
    language: user?.language ?? "it",
  });

  const [form, setForm] = useState(fromUser);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const saved = fromUser();
  const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some((k) => form[k] !== saved[k]);

  const close = () => {
    if (dirty && !confirm("Hai modifiche non salvate. Vuoi chiuderle senza salvare?")) return;
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  // Modal behaviour: focus in, Tab trapped, Escape closes, focus restored, page behind locked.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("input")?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      }
      if (e.key === "Tab" && panel.current) {
        const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, []);

  if (!user) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      await updateProfile(form);
      onToast("Profilo aggiornato");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossibile salvare le modifiche.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    setError(null);
    try {
      await deleteAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossibile eliminare l'account.");
      setDeleting(false);
    }
  };

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={panel} className="modal card" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="modal-head">
          <h2 id={titleId}>Il tuo account</h2>
          <button type="button" className="icon-btn" aria-label="Chiudi" onClick={close}>
            <IconClose />
          </button>
        </header>

        <div className="modal-body">
          <div className="acct-identity">
            <Avatar name={user.name} picture={user.picture} size={56} />
            <div>
              <p className="acct-id-name">{user.name}</p>
              <p className="acct-id-email">{user.email}</p>
            </div>
          </div>

          <form onSubmit={submit} noValidate>
            <h3 className="modal-section">Profilo</h3>

            <label className="field">
              <span>Nome visualizzato</span>
              <input value={form.display_name} maxLength={80} placeholder={user.google_name ?? ""} onChange={set("display_name")} autoComplete="name" />
              <small>Se lo lasci vuoto useremo il nome del tuo account Google.</small>
            </label>
            <div className="field-row">
              <label className="field">
                <span>Azienda</span>
                <input value={form.company} maxLength={80} onChange={set("company")} autoComplete="organization" />
              </label>
              <label className="field">
                <span>Ruolo</span>
                <input value={form.job_title} maxLength={80} onChange={set("job_title")} autoComplete="organization-title" />
              </label>
            </div>
            <label className="field">
              <span>Email</span>
              <input value={user.email} readOnly aria-readonly="true" />
              <small>Gestita da Google, non modificabile qui.</small>
            </label>
            <label className="field">
              <span>Lingua</span>
              <select value={form.language} onChange={set("language")}>
                <option value="it">Italiano</option>
                <option value="en">English</option>
              </select>
            </label>

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}

            <div className="modal-actions">
              <button type="button" className="btn btn-secondary btn-sm" disabled={!dirty || saving} onClick={() => setForm(fromUser())}>
                Annulla modifiche
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={!dirty || saving}>
                {saving ? "Salvataggio…" : "Salva"}
              </button>
            </div>
          </form>

          <h3 className="modal-section">Sessione</h3>
          <dl className="meta">
            <div>
              <dt>Ultimo accesso</dt>
              <dd>{fmt(user.last_login_at)}</dd>
            </div>
            <div>
              <dt>Account creato</dt>
              <dd>{fmt(user.created_at)}</dd>
            </div>
          </dl>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void signOut()}>
            <IconLogout width={16} height={16} /> Esci
          </button>

          <h3 className="modal-section danger">Zona pericolosa</h3>
          {!deleteOpen ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteOpen(true)}>
              Elimina account
            </button>
          ) : (
            <div className="danger-box">
              <p>
                Eliminando l&apos;account perderai il profilo e i dati associati. L&apos;azione è <strong>irreversibile</strong>.
                Per confermare scrivi <strong>{user.email}</strong>.
              </p>
              <input
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                aria-label="Conferma con la tua email"
                placeholder={user.email}
                autoComplete="off"
              />
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setDeleteOpen(false);
                    setConfirmEmail("");
                  }}
                >
                  Annulla
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm solid"
                  disabled={confirmEmail.trim().toLowerCase() !== user.email.toLowerCase() || deleting}
                  onClick={() => void remove()}
                >
                  {deleting ? "Eliminazione…" : "Elimina definitivamente"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
