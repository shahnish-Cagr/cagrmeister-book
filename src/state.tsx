import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import toast, { dismissAll } from "toast-anchor";
import { booksFromOutput } from "./client/adapt";
import { isPassword, loadClient } from "./client/api";
import { readClient, saveClient } from "./client/db";
import { setMarketOffline } from "./client/spark";
import { BOOKS, bookGroups, installBooks, type Book, type BookId, type ContextId, type PeriodId } from "./data/book";
import { clearState, readState, writeState } from "./persist";

export type SyncStatus = "ready" | "offline" | "syncing" | "failed" | "done";

type Portal = {
  bookId: BookId;
  setBook: (id: BookId) => void;
  context: ContextId;
  setContext: (id: ContextId) => void;
  hidden: boolean;
  setHidden: (value: boolean) => void;
  expenses: boolean;
  period: PeriodId;
  setPeriod: (id: PeriodId) => void;
  offline: boolean;
  setOffline: (value: boolean) => void;
  status: SyncStatus;
  lastSync: string;
  syncNow: () => void;
  contextOpen: boolean;
  setContextOpen: (value: boolean) => void;
  code: string | null;
  booting: boolean;
  gateError: string | null;
  signIn: (code: string) => Promise<string | null>;
  signOut: () => void;
};

const Ctx = createContext<Portal | null>(null);
const CODE_KEY = "cagr-client-code";
const SESSION_KEY = "cagr-session-at";
const IDLE_FLAG = "cagr-session-idle";
const SESSION_LIMIT = 30 * 60 * 1000;
const SESSION_WRITE_GAP = 15 * 1000;
const IDLE_MESSAGE = "You were signed out because the book was left idle.";
const PERIODS = new Set<PeriodId>(["1m", "3m", "6m", "1y", "3y", "5y", "all"]);

function sessionStamp() {
  const at = Number(localStorage.getItem(SESSION_KEY));
  return Number.isFinite(at) ? at : null;
}

function sessionIsIdle(now = Date.now()) {
  const at = sessionStamp();
  return at != null && now - at >= SESSION_LIMIT;
}

function touchSession(now = Date.now()) {
  localStorage.setItem(SESSION_KEY, String(now));
}

function clearSession() {
  localStorage.removeItem(CODE_KEY);
  localStorage.removeItem(SESSION_KEY);
}

function idleMarked() {
  return sessionStorage.getItem(IDLE_FLAG) === "1";
}

type ViewState = { context: string; hidden: boolean; period: PeriodId };

const EMPTY_VIEW: ViewState = { context: "family", hidden: false, period: "1y" };

function isView(value: unknown): value is ViewState {
  if (!value || typeof value !== "object") return false;
  const row = value as ViewState;
  return typeof row.context === "string" && typeof row.hidden === "boolean" && PERIODS.has(row.period);
}

function contextExists(book: Book, id: string) {
  if (id === "family") return true;
  if (id.startsWith("g:")) return bookGroups(book).some((group) => group.id === id.slice(2));
  return book.members.some((member) => member.id === id);
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function versionLabel(iso: string, now = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const today = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
  if (today) return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function PortalProvider({ children }: { children: ReactNode }) {
  const [bookId, setBookId] = useState<BookId>("bhuta");
  const [context, setContext] = useState<ContextId>("family");
  const [hidden, setHidden] = useState(false);
  const expenses = true;
  const [period, setPeriod] = useState<PeriodId>("1y");
  const [forcedOffline, setForcedOffline] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [phase, setPhase] = useState<"idle" | "syncing" | "done" | "failed">("idle");
  const [lastSync, setLastSync] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [booting, setBooting] = useState(() => Boolean(localStorage.getItem(CODE_KEY)) && !sessionIsIdle());
  const [gateError, setGateError] = useState<string | null>(() => (
    (Boolean(localStorage.getItem(CODE_KEY)) && sessionIsIdle()) || idleMarked() ? IDLE_MESSAGE : null
  ));
  const viewReady = useRef(false);
  const codeRef = useRef<string | null>(null);
  const endSessionRef = useRef<(message: string | null) => void>(() => {});
  codeRef.current = code;
  endSessionRef.current = (message) => {
    const current = codeRef.current;
    viewReady.current = false;
    if (current) clearState(current);
    clearSession();
    if (message) sessionStorage.setItem(IDLE_FLAG, "1");
    else sessionStorage.removeItem(IDLE_FLAG);
    setCode(null);
    setContext("family");
    setHidden(false);
    setPeriod("1y");
    setContextOpen(false);
    setPhase("idle");
    setGateError(message);
    dismissAll();
  };
  const offline = forcedOffline || browserOffline;
  const status: SyncStatus = phase === "syncing"
    ? "syncing"
    : phase === "done"
      ? "done"
      : phase === "failed"
        ? "failed"
        : offline
          ? "offline"
          : "ready";

  function showBook(output: unknown, updatedAt: string, nextCode: string, applySaved: boolean) {
    const books = booksFromOutput(output);
    if (!books.length) return "This client's file could not be read.";
    installBooks(books);
    setBookId(books[0].id);
    if (applySaved) {
      const saved = readState(nextCode, "view", EMPTY_VIEW, isView);
      setContext(contextExists(books[0], saved.context) ? saved.context as ContextId : "family");
      setHidden(saved.hidden);
      setPeriod(saved.period);
    }
    viewReady.current = true;
    setCode(nextCode);
    setLastSync(updatedAt ? versionLabel(updatedAt) : lastSync);
    localStorage.setItem(CODE_KEY, nextCode);
    touchSession();
    sessionStorage.removeItem(IDLE_FLAG);
    setGateError(null);
    return null;
  }

  async function openCode(nextCode: string, allowNetwork: boolean, resetContext: boolean) {
    const saved = await readClient(nextCode).catch(() => null);
    if (!allowNetwork) {
      if (!saved) return "You're offline, and this code is not saved on this device.";
      return showBook(saved.output, saved.updatedAt, nextCode, resetContext);
    }
    const result = await loadClient(nextCode, saved?.updatedAt ?? null, saved?.output ?? null);
    if (result.kind === "missing") return "That code was not found.";
    if (result.kind === "unreachable") {
      if (result.output != null) {
        return showBook(result.output, result.version?.updatedAt ?? saved?.updatedAt ?? "", nextCode, resetContext);
      }
      return "The book could not be reached. Try again.";
    }
    if (result.kind === "imported") {
      const updatedAt = result.version.updatedAt ?? "";
      try {
        await saveClient({
          code: nextCode,
          updatedAt,
          clientId: result.version.clientId ?? "",
          file: result.version.file ?? "",
          output: result.output,
          savedAt: new Date().toISOString(),
        });
      } catch {
        // The book still opens. The next login will import it again.
      }
      return showBook(result.output, updatedAt, nextCode, resetContext);
    }
    return showBook(result.output, result.version.updatedAt ?? saved?.updatedAt ?? "", nextCode, resetContext);
  }

  useEffect(() => {
    const on = () => setBrowserOffline(false);
    const off = () => setBrowserOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  useEffect(() => {
    setMarketOffline(offline);
  }, [offline]);

  useEffect(() => {
    if (!offline && phase === "failed") setPhase("idle");
  }, [offline, phase]);

  useEffect(() => {
    const stored = localStorage.getItem(CODE_KEY);
    if (!stored) {
      setBooting(false);
      return;
    }
    if (sessionIsIdle()) {
      clearState(stored);
      clearSession();
      sessionStorage.setItem(IDLE_FLAG, "1");
      setCode(null);
      setGateError(IDLE_MESSAGE);
      setBooting(false);
      return;
    }
    touchSession();
    let cancel = false;
    setPhase("syncing");
    void openCode(stored, navigator.onLine, true).then((error) => {
      if (cancel) return;
      if (error) {
        clearSession();
        setCode(null);
        setGateError(error);
        setPhase("idle");
      } else {
        setPhase("idle");
      }
      setBooting(false);
    });
    return () => {
      cancel = true;
    };
    // Restore the saved code once, when the portal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!code) return;
    let lastWrite = sessionStamp() ?? Date.now();
    const mark = () => {
      const now = Date.now();
      if (now - lastWrite < SESSION_WRITE_GAP) return;
      lastWrite = now;
      touchSession(now);
    };
    const look = () => {
      if (sessionIsIdle()) endSessionRef.current(IDLE_MESSAGE);
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (sessionIsIdle()) endSessionRef.current(IDLE_MESSAGE);
      else mark();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === CODE_KEY && !event.newValue) endSessionRef.current(null);
    };
    const timer = window.setInterval(look, 60_000);
    window.addEventListener("pointerdown", mark, true);
    window.addEventListener("keydown", mark, true);
    window.addEventListener("scroll", mark, true);
    window.addEventListener("visibilitychange", onVisible);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", mark, true);
      window.removeEventListener("keydown", mark, true);
      window.removeEventListener("scroll", mark, true);
      window.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("storage", onStorage);
    };
  }, [code]);

  useEffect(() => {
    if (!code || !viewReady.current) return;
    writeState(code, "view", { context, hidden, period });
  }, [code, context, hidden, period]);

  const api = useMemo<Portal>(() => ({
    bookId,
    setBook: (id: BookId) => {
      setBookId(id);
      setContext("family");
    },
    context,
    setContext,
    hidden,
    setHidden,
    expenses,
    period,
    setPeriod,
    offline,
    setOffline: setForcedOffline,
    status: offline && status !== "syncing" && status !== "failed" ? "offline" : status,
    lastSync,
    contextOpen,
    setContextOpen,
    code,
    booting,
    gateError,
    signIn: async (raw: string) => {
      const nextCode = raw.trim();
      if (!isPassword(nextCode)) return (nextCode.match(/\d/g)?.length ?? 0) < 4 ? "The code is too short." : "That code was not found.";
      setPhase("syncing");
      const error = await openCode(nextCode, !offline, true);
      if (error) {
        setPhase("idle");
        return error;
      }
      setPhase("done");
      const name = BOOKS[0]?.name;
      toast.success(name ? `Signed in to ${name}` : "Signed in", {
        description: "Your book is open.",
        showProgress: true,
      });
      window.setTimeout(() => setPhase("idle"), 1800);
      return null;
    },
    signOut: () => endSessionRef.current(null),
    syncNow: () => {
      if (!code) return;
      if (offline) {
        setPhase("failed");
        return;
      }
      setPhase("syncing");
      void openCode(code, true, false).then((error) => {
        if (error) {
          setPhase("failed");
          return;
        }
        setPhase("done");
        window.setTimeout(() => setPhase("idle"), 1800);
      });
    },
  }), [bookId, context, hidden, expenses, period, offline, status, lastSync, contextOpen, code, booting, gateError]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function usePortal() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("usePortal outside PortalProvider");
  return ctx;
}
