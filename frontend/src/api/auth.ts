export interface AccountUser {
  id: string;
  email: string;
  name: string;
  picture: string | null;
  google_name: string | null;
  display_name: string | null;
  company: string | null;
  job_title: string | null;
  language: "it" | "en";
  created_at: string;
  last_login_at: string;
}

export type ProfileUpdate = Partial<Pick<AccountUser, "display_name" | "company" | "job_title" | "language">>;

/** Fired by the HTTP layer when any call returns 401, so the gate can send the user back to sign-in. */
export const SESSION_EXPIRED_EVENT = "auth:expired";

const BASE = "/api/v1/auth";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(BASE + path, {
    credentials: "same-origin",
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
}

export const authApi = {
  loginUrl: `${BASE}/google/login`,

  async me(): Promise<AccountUser | null> {
    const res = await call("/me");
    if (res.status === 401) return null;
    if (!res.ok) throw new Error(`me ${res.status}`);
    return res.json();
  },

  async update(patch: ProfileUpdate): Promise<AccountUser> {
    const res = await call("/me", { method: "PATCH", body: JSON.stringify(patch) });
    if (res.status === 401) throw new SessionExpired();
    if (!res.ok) throw new Error("Impossibile salvare le modifiche. Riprova.");
    return res.json();
  },

  async logout(): Promise<void> {
    await call("/logout", { method: "POST" });
  },

  async remove(): Promise<void> {
    const res = await call("/me", { method: "DELETE" });
    if (res.status === 401) throw new SessionExpired();
    if (!res.ok) throw new Error("Impossibile eliminare l'account. Riprova.");
  },
};

export class SessionExpired extends Error {
  constructor() {
    super("Sessione scaduta");
  }
}
