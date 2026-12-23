import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Brand from "../components/Brand";
import { apiRequest, setAccessToken } from "../services/api";
import { requireAdministrator } from "../services/adminAccess";
import type { User } from "../types";

export default function AuthPage({
  onLogin,
  accessError,
}: {
  onLogin: (user: User) => void;
  accessError?: string;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    
    try {
      const result = await apiRequest<{ accessToken: string; user: User }>(
        "/auth/login",
        { method: "POST", body: JSON.stringify({ email, password }) },
      );
      setAccessToken(result.accessToken);
      try {
        requireAdministrator(result.user);
      } catch (e) {
        try {
          await apiRequest("/auth/logout", { method: "POST", body: "{}" });
        } catch {}
        setAccessToken(null);
        throw e;
      }
      onLogin(result.user);
      navigate("/workspaces", { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <Brand />
        <div className="auth-heading">
          <h1>Welcome back!</h1>
          <p>Sign in to WorkStudio administration</p>
        </div>
        <form onSubmit={submit} className="form-stack">
          <label>
            Email address
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              minLength={8}
              required
            />
          </label>
          {(error || accessError) && (
            <p className="form-error" role="alert">
              {error || accessError}
            </p>
          )}
          <button className="button primary full" type="submit" disabled={busy}>
            {busy ? "Please wait..." : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
