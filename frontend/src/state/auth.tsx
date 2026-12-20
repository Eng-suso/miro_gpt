import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { authApi, SESSION_EXPIRED_EVENT, SessionExpired, type AccountUser, type ProfileUpdate } from "../api/auth";

export type AuthNotice = "expired" | "signed-out" | "deleted" | null;

type Status = "loading" | "anon" | "user" | "unavailable";

interface AuthValue {
  status: Status;
  user: AccountUser | null;
  notice: AuthNotice;
  retry: () => void;
  updateProfile: (patch: ProfileUpdate) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<AccountUser | null>(null);
  const [notice, setNotice] = useState<AuthNotice>(null);

  const load = useCallback(() => {
    setStatus("loading");
    authApi
      .me()
      .then((u) => {
        setUser(u);
        setStatus(u ? "user" : "anon");
      })
      .catch(() => setStatus("unavailable"));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      setNotice("expired");
      setStatus("anon");
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      notice,
      retry: load,
      async updateProfile(patch) {
        try {
          setUser(await authApi.update(patch));
        } catch (e) {
          if (e instanceof SessionExpired) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
          throw e;
        }
      },
      async signOut() {
        await authApi.logout().catch(() => undefined);
        setUser(null);
        setNotice("signed-out");
        setStatus("anon");
      },
      async deleteAccount() {
        await authApi.remove();
        setUser(null);
        setNotice("deleted");
        setStatus("anon");
      },
    }),
    [status, user, notice, load],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
