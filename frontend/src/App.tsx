import { useEffect, useRef, useState } from "react";

import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";

import { CheckCircle2, Menu, X } from "lucide-react";
import Sidebar from "./components/Sidebar";
import AdminPage from "./pages/AdminPage";
import AuthPage from "./pages/AuthPage";

import {
  apiRequest,
  SESSION_EXPIRED_MESSAGE,
  getAccessToken,
  idempotencyHeaders,
  setAccessToken,
} from "./services/api";

import { requireAdministrator, ADMIN_SECTIONS } from "./services/adminAccess";
import { mapWorkspace, type ApiWorkspace } from "./services/workspaces";
import { mapTariff, tariffPayload, type ApiTariff } from "./services/tariffs";
import type { Tariff, User, Workspace } from "./types";

export default function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [tariffs, setTariffs] = useState<Tariff[]>([]);
  const [tariffError, setTariffError] = useState("");
  const [tariffsLoading, setTariffsLoading] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!getAccessToken());
  const [accessError, setAccessError] = useState("");
  const [restorationError, setRestorationError] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const restorationRequest = useRef<Promise<{ user: User }> | null>(null);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [toast, setToast] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  function notify(message: string) {
    if (message === SESSION_EXPIRED_MESSAGE || !getAccessToken()) return;
    setToast(message);
    window.setTimeout(() => setToast(""), 5000);
  }

  async function loadWorkspaces() {
    const r = await apiRequest<{ workspaces: ApiWorkspace[] }>("/workspaces");
    setWorkspaces(r.workspaces.map(mapWorkspace));
  }

  async function loadTariffs() {
    setTariffsLoading(true);
    setTariffError("");
    try {
      const r = await apiRequest<{ tariffs: ApiTariff[] }>("/admin/tariffs");
      setTariffs(r.tariffs.map(mapTariff));
    } catch (e) {
      setTariffError(
        e instanceof Error ? e.message : "Could not load tariffs.",
      );
      throw e;
    } finally {
      setTariffsLoading(false);
    }
  }

  useEffect(() => {
    setMobileMenu(false);
    const title =
      ADMIN_SECTIONS.find((section) => section.path === location.pathname)
        ?.title ?? "Sign in";
    document.title = title + " | WorkStudio";
  }, [location.pathname]);

  useEffect(() => {
    const expired = () => {
      setUser(null);
      setWorkspaces([]);
      setTariffs([]);
      setAuthReady(true);
      setAccessToken(null);
      setAccessError(SESSION_EXPIRED_MESSAGE);
      setRestorationError("");
      setTariffError("");
      setToast("");
      navigate("/login", { replace: true });
    };
    window.addEventListener("ws-session-expired", expired);
    return () => window.removeEventListener("ws-session-expired", expired);
  }, [navigate]);

  useEffect(() => {
    let active = true;
    const originalToken = getAccessToken();
    if (originalToken)
      (restorationRequest.current ??= apiRequest<{ user: User }>("/auth/me"))
        .then(async (r) => {
          if (!active || getAccessToken() !== originalToken) return;
          try {
            requireAdministrator(r.user);
          } catch (e) {
            try {
              await apiRequest("/auth/logout", { method: "POST", body: "{}" });
            } catch {}
            setAccessToken(null);
            throw e;
          }
          if (active) setUser(r.user);
        })
        .catch((e) => {
          if (
            !active ||
            e.code === "SESSION_CHANGED" ||
            (getAccessToken() && getAccessToken() !== originalToken)
          )
            return;
          if (e.status === 401) {
            setAccessToken(null);
            setUser(null);
            setAccessError(SESSION_EXPIRED_MESSAGE);
            setRestorationError("");
            navigate("/login", { replace: true });
          } else if (getAccessToken() === originalToken) {
            setUser(null);
            setRestorationError(
              e.status >= 500
                ? "WorkStudio is temporarily unavailable. Please try again."
                : "We could not connect to WorkStudio. Check your connection and try again.",
            );
          } else if (!getAccessToken()) {
            setAccessError(e instanceof Error ? e.message : "Access denied.");
          }
        })
        .finally(() => {
          if (active) setAuthReady(true);
        });
    else setAuthReady(true);
    return () => {
      active = false;
    };
  }, [restoreAttempt]);

  useEffect(() => {
    if (user?.role === "ADMINISTRATOR") {
      void loadWorkspaces().catch((e) => notify(e.message));
      void loadTariffs().catch((e) => notify(e.message));
    }
  }, [user]);

  async function saveWorkspace(w: Workspace) {
    const payload = {
      name: w.name,
      type: w.type,
      location: w.zone,
      description: w.description,
    };
    if (w.id)
      await apiRequest(`/admin/workspaces/${w.id}`, {
        method: "PATCH",
        headers: idempotencyHeaders(),
        body: JSON.stringify({ ...payload, version: w.version }),
      });
    else
      await apiRequest("/admin/workspaces", {
        method: "POST",
        headers: idempotencyHeaders(),
        body: JSON.stringify(payload),
      });
    await loadWorkspaces();
    notify("Workspace saved on the server.");
  }

  async function deleteWorkspace(w: Workspace) {
    await apiRequest(`/admin/workspaces/${w.id}`, {
      method: "DELETE",
      headers: idempotencyHeaders(),
      body: JSON.stringify({ version: w.version, confirm: true }),
    });
    await loadWorkspaces();
    notify("Workspace deleted.");
  }

  async function saveTariff(t: Tariff) {
    const payload = tariffPayload(t);
    if (t.id)
      await apiRequest(`/admin/tariffs/${t.id}`, {
        method: "PATCH",
        headers: idempotencyHeaders(),
        body: JSON.stringify({ ...payload, version: t.version }),
      });
    else
      await apiRequest("/admin/tariffs", {
        method: "POST",
        headers: idempotencyHeaders(),
        body: JSON.stringify(payload),
      });
    await loadTariffs();
    notify("Tariff saved on the server.");
  }

  async function deleteTariff(t: Tariff) {
    await apiRequest(`/admin/tariffs/${t.id}`, {
      method: "DELETE",
      headers: idempotencyHeaders(),
      body: JSON.stringify({ version: t.version, confirm: true }),
    });
    await loadTariffs();
    notify("Tariff deleted.");
  }

  async function logout() {
    try {
      await apiRequest("/auth/logout", { method: "POST", body: "{}" });
    } catch {}
    setAccessToken(null);
    setUser(null);
    setWorkspaces([]);
    setTariffs([]);
    navigate("/login", { replace: true });
  }

  if (!authReady || restorationError)
    return (
      <div className="session-loading">
        <section className="session-loading-card" aria-busy={!authReady}>
          {!restorationError ? (
            <div role="status" aria-live="polite">
              <span className="session-spinner" aria-hidden="true" />
              <h1>Restoring your session</h1>
              <p>Please wait while we securely sign you in.</p>
            </div>
          ) : (
            <>
              <h1>Unable to restore your session</h1>
              <p role="alert">{restorationError}</p>
              <button
                className="button primary"
                onClick={() => {
                  restorationRequest.current = null;
                  setRestorationError("");
                  setAuthReady(false);
                  setRestoreAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
            </>
          )}
        </section>
      </div>
    );
  const admin = user?.role === "ADMINISTRATOR";

  return (
    <div className={admin ? "app-shell" : "app-shell auth-shell"}>
      {admin && (
        <>
          <div className={`sidebar-wrap ${mobileMenu ? "open" : ""}`}>
            <Sidebar onLogout={() => void logout()} />
            <button
              className="mobile-close"
              onClick={() => setMobileMenu(false)}
              aria-label="Close menu"
            >
              <X />
            </button>
          </div>
          <div className="mobile-topbar">
            <button
              onClick={() => setMobileMenu(!mobileMenu)}
              aria-label="Toggle menu"
            >
              <Menu />
            </button>
            <strong>WorkStudio</strong>
          </div>
          {mobileMenu && (
            <button
              className="mobile-menu-overlay"
              aria-label="Close navigation"
              onClick={() => setMobileMenu(false)}
            />
          )}
        </>
      )}
      <main className={admin ? "main-content" : "auth-main"}>
        <Routes>
          <Route
            path="/login"
            element={
              admin ? (
                <Navigate to="/workspaces" replace />
              ) : (
                <AuthPage
                  accessError={accessError}
                  onLogin={(u) => {
                    setAccessError("");
                    setUser(u);
                  }}
                />
              )
            }
          />
          {ADMIN_SECTIONS.map((section) => (
            <Route
              key={section.path}
              path={section.path}
              element={
                admin ? (
                  <AdminPage
                    key={section.path}
                    section={section.id}
                    title={section.title}
                    tariffsLoading={tariffsLoading}
                    tariffError={tariffError}
                    workspaces={workspaces}
                    tariffs={tariffs}
                    onSaveWorkspace={saveWorkspace}
                    onDeleteWorkspace={deleteWorkspace}
                    onSaveTariff={saveTariff}
                    onDeleteTariff={deleteTariff}
                    onReloadWorkspaces={loadWorkspaces}
                    notify={notify}
                  />
                ) : (
                  <Navigate to="/login" replace />
                )
              }
            />
          ))}
          <Route
            path="*"
            element={<Navigate to={admin ? "/workspaces" : "/login"} replace />}
          />
        </Routes>
        {admin && tariffError && (
          <p className="form-error" role="alert">
            {tariffError}{" "}
            <button
              className="button outline"
              onClick={() => void loadTariffs().catch(() => {})}
            >
              Retry tariffs
            </button>
          </p>
        )}
      </main>
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {toast}
        </div>
      )}
    </div>
  );
}
