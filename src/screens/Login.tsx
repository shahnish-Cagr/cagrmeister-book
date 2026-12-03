import { useState, type FormEvent } from "react";
import { isPassword } from "../client/api";
import logo from "../assets/logo.png";
import { usePortal } from "../state";

export function Login() {
  const portal = usePortal();
  const [code, setCode] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(portal.gateError);
  const [busy, setBusy] = useState(false);
  const opening = portal.booting || busy;
  const digits = code.replace(/\D/g, "").length;
  const formatError = code && !isPassword(code) && digits < 4 ? "The code is too short." : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const message = await portal.signIn(code);
    setError(message);
    setBusy(false);
  }

  return (
    <main className="gate">
      <form className="gate-card" onSubmit={(event) => void submit(event)}>
        <div className="gate-brand">
          <img src={logo} alt="CAGRMEISTER" className="mark" />
          <header className="page-head">
            <h1>Open your book</h1>
            <p>Enter the code from your adviser.</p>
          </header>
        </div>
        <div className="gate-form">
          <label className="field">
            Code
            <span className="code-entry">
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 32))}
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                autoFocus
                disabled={opening}
                aria-label="Code"
              />
              <button
                type="button"
                className="code-eye"
                aria-label={visible ? "Hide code" : "Show code"}
                aria-pressed={visible}
                disabled={opening}
                onClick={() => setVisible((current) => !current)}
              >
                <Eye off={visible} />
              </button>
            </span>
          </label>
          <button type="submit" className="primary" disabled={opening || !isPassword(code)}>
            {opening ? "Checking version" : "Open book"}
          </button>
          {error || formatError ? <p className="gate-error" role="status">{error || formatError}</p> : null}
        </div>
      </form>
    </main>
  );
}

function Eye({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off ? <path d="M4 4 20 20" /> : null}
    </svg>
  );
}
