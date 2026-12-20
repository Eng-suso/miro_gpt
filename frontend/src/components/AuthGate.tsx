import { useEffect, useState, type ReactNode } from "react";
import { authApi } from "../api/auth";
import { APP_NAME } from "../config";
import { useAuth, type AuthNotice } from "../state/auth";
import { IconAlert, IconGoogle, IconShield } from "./Icons";

const ERRORS: Record<string, string> = {
  cancelled: "Accesso annullato. Puoi riprovare quando vuoi.",
  failed: "Non siamo riusciti a completare l'accesso con Google. Riprova.",
  unverified: "L'indirizzo email del tuo account Google non è verificato.",
  domain: "Questo account non è autorizzato. Usa l'account aziendale.",
};

const NOTICES: Record<Exclude<AuthNotice, null>, string> = {
  expired: "La sessione è scaduta. Accedi di nuovo per continuare.",
  "signed-out": "Hai effettuato l'uscita.",
  deleted: "Il tuo account è stato eliminato.",
};

/** One-shot read of ?auth_error=… left by the OAuth callback, then cleaned from the URL. */
function useUrlError(): string | null {
  const [code] = useState(() => new URLSearchParams(location.search).get("auth_error"));
  useEffect(() => {
    if (!code) return;
    const url = new URL(location.href);
    url.searchParams.delete("auth_error");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [code]);
  return code;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-card card">
        <div className="auth-brand">{APP_NAME}</div>
        {children}
      </div>
      <p className="auth-foot">
        <IconShield width={16} height={16} /> Connessione protetta · Non vediamo mai la tua password Google
      </p>
    </main>
  );
}

function SignIn() {
  const { notice } = useAuth();
  const urlError = useUrlError();
  const [redirecting, setRedirecting] = useState(false);

  const error = urlError ? (ERRORS[urlError] ?? ERRORS.failed) : null;
  const info = !error && notice ? NOTICES[notice] : null;

  // Back/forward cache can restore this page with the button stuck in "redirecting".
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setRedirecting(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <Shell>
      <h1 className="auth-title">Accedi</h1>
      <p className="auth-sub">Usa il tuo account Google per entrare nel tuo spazio di lavoro.</p>

      {error && (
        <div className="auth-alert error" role="alert">
          <IconAlert width={18} height={18} />
          <span>{error}</span>
        </div>
      )}
      {info && (
        <div className="auth-alert" role="status">
          <span>{info}</span>
        </div>
      )}

      <a
        className={"btn btn-secondary btn-block auth-google" + (redirecting ? " busy" : "")}
        href={authApi.loginUrl}
        aria-disabled={redirecting}
        onClick={(e) => {
          if (redirecting) return e.preventDefault();
          setRedirecting(true);
        }}
      >
        <IconGoogle />
        {redirecting ? "Reindirizzamento a Google…" : "Continua con Google"}
      </a>

      <p className="auth-legal">
        Continuando accetti che il tuo nome, la tua email e la tua foto profilo Google siano usati per creare e
        gestire il tuo account.
      </p>
    </Shell>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { status, retry } = useAuth();
  if (status === "user") return <>{children}</>;

  if (status === "loading") {
    return (
      <Shell>
        <div className="auth-loading" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          Verifica della sessione…
        </div>
      </Shell>
    );
  }

  if (status === "unavailable") {
    return (
      <Shell>
        <h1 className="auth-title">Servizio non raggiungibile</h1>
        <p className="auth-sub">Non riusciamo a contattare il server. Controlla la connessione e riprova.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={retry}>
          Riprova
        </button>
      </Shell>
    );
  }

  return <SignIn />;
}
