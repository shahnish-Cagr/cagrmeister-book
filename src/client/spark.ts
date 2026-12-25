import type { Position } from "../data/book";

const cache = new Map<string, number[]>();
const pending = new Map<string, Promise<number[] | null>>();
const refreshed = new Set<string>();
const SPARK_STORE = "cagr-sparks";
const LOGO_CACHE = "cagr-logos";
const logoUrls = new Map<string, string>();
const logoPending = new Map<string, Promise<string | null>>();
let forcedOffline = false;

export function setMarketOffline(value: boolean) {
  forcedOffline = value;
}

function canNetwork() {
  return navigator.onLine && !forcedOffline;
}

export function logoUrl(row: Pick<Position, "symbol" | "isin">) {
  const isin = row.isin.trim().toUpperCase();
  if (/^INE[A-Z0-9]{9}$/.test(isin)) {
    return `https://api.dharun.dev/v1/logos/${encodeURIComponent(isin)}.png?size=64&fallback=none`;
  }
  const symbol = row.symbol.trim().toUpperCase();
  if (symbol) {
    return `https://api.dharun.dev/v1/logos/${encodeURIComponent(symbol)}.png?size=64&fallback=none`;
  }
  return null;
}

export function sparkKey(row: Pick<Position, "symbol" | "isin" | "name" | "sleeve" | "asset">) {
  if (row.sleeve === "mf-equity" || row.sleeve === "mf-debt" || row.asset === "equity-mf" || row.asset === "liquid") {
    return `mf:${row.isin || row.name}`;
  }
  return `stock:${row.symbol || row.isin}`;
}

export function peekSpark(row: Pick<Position, "symbol" | "isin" | "name" | "sleeve" | "asset">) {
  const key = sparkKey(row);
  return cache.get(key) ?? readStoredSpark(key);
}

export function loadSpark(row: Pick<Position, "symbol" | "isin" | "name" | "sleeve" | "asset">) {
  const key = sparkKey(row);
  const stored = peekSpark(row);
  if (stored) cache.set(key, stored);
  const existing = pending.get(key);
  if (existing) return existing;
  if (!canNetwork() || (stored && refreshed.has(key))) return Promise.resolve(stored);
  const request = fetchSpark(row).then((points) => {
    pending.delete(key);
    if (points) {
      cache.set(key, points);
      writeStoredSpark(key, points);
      refreshed.add(key);
      return points;
    }
    return stored;
  }).catch(() => {
    pending.delete(key);
    return stored;
  });
  pending.set(key, request);
  return request;
}

export function loadLogo(row: Pick<Position, "symbol" | "isin">) {
  const src = logoUrl(row);
  if (!src) return Promise.resolve(null);
  const ready = logoUrls.get(src);
  if (ready) return Promise.resolve(ready);
  const existing = logoPending.get(src);
  if (existing) return existing;
  const request = readLogo(src).then(async (cached) => {
    if (cached) {
      logoUrls.set(src, cached);
      return cached;
    }
    if (!canNetwork()) return null;
    return refreshLogo(src);
  }).finally(() => {
    logoPending.delete(src);
  });
  logoPending.set(src, request);
  return request;
}

export function rememberMarket(rows: Pick<Position, "symbol" | "isin" | "name" | "sleeve" | "asset">[]) {
  for (const row of rows) {
    void loadSpark(row);
    void loadLogo(row);
  }
}

async function fetchSpark(row: Pick<Position, "symbol" | "isin" | "name" | "sleeve" | "asset">) {
  const params = new URLSearchParams();
  const fund = row.sleeve === "mf-equity" || row.sleeve === "mf-debt" || row.asset === "equity-mf" || row.asset === "liquid";
  if (fund) {
    params.set("kind", "mf");
    if (row.isin) params.set("isin", row.isin);
    if (row.name) params.set("name", row.name);
  } else {
    params.set("kind", "stock");
    if (row.symbol) params.set("symbol", row.symbol);
    if (row.isin) params.set("isin", row.isin);
  }
  const response = await fetch(`/api/market/spark?${params}`, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const body = await response.json() as { points?: unknown };
  if (!Array.isArray(body.points)) return null;
  const points = body.points.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return points.length >= 2 ? points : null;
}

async function refreshLogo(src: string) {
  try {
    const response = await fetch(src, { mode: "cors", signal: AbortSignal.timeout(8000) });
    if (!response.ok) return logoUrls.get(src) ?? null;
    const blob = await response.blob();
    if (blob.type && !blob.type.startsWith("image/")) return logoUrls.get(src) ?? null;
    await writeLogo(src, blob);
    const existing = logoUrls.get(src);
    if (existing) return existing;
    const next = URL.createObjectURL(blob);
    logoUrls.set(src, next);
    return next;
  } catch {
    return logoUrls.get(src) ?? null;
  }
}

async function readLogo(src: string) {
  if (typeof caches === "undefined") return null;
  try {
    const cacheStore = await caches.open(LOGO_CACHE);
    const hit = await cacheStore.match(src);
    if (!hit) return null;
    const blob = await hit.blob();
    if (!blob.size) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

async function writeLogo(src: string, blob: Blob) {
  if (typeof caches === "undefined") return;
  try {
    const cacheStore = await caches.open(LOGO_CACHE);
    await cacheStore.put(src, new Response(blob, { headers: { "content-type": blob.type || "image/png" } }));
  } catch {
    // The logo still shows for this visit.
  }
}

function readStoredSpark(key: string) {
  try {
    const raw = localStorage.getItem(SPARK_STORE);
    if (!raw) return null;
    const store = JSON.parse(raw) as Record<string, unknown>;
    const points = store[key];
    if (!Array.isArray(points)) return null;
    const clean = points.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    return clean.length >= 2 ? clean : null;
  } catch {
    return null;
  }
}

function writeStoredSpark(key: string, points: number[]) {
  try {
    const raw = localStorage.getItem(SPARK_STORE);
    const store = raw ? JSON.parse(raw) as Record<string, number[]> : {};
    store[key] = points;
    localStorage.setItem(SPARK_STORE, JSON.stringify(store));
  } catch {
    // Charts still show for this visit.
  }
}
