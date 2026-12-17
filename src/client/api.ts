export type ClientVersion = {
  clientId?: string;
  updatedAt?: string;
  asOf?: string;
  file?: string;
};

export type LoadResult =
  | { kind: "cached"; version: ClientVersion; output: unknown }
  | { kind: "imported"; version: ClientVersion; output: unknown }
  | { kind: "missing" }
  | { kind: "unreachable"; output: unknown | null; version: ClientVersion | null };

const CODE = /^[A-Za-z][A-Za-z]*_[0-9]{4}$/;
const API_TIMEOUT_MS = 8000;

function abortAfter(ms: number) {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

export function isPassword(code: string) {
  return CODE.test(code);
}

export function sameVersion(savedUpdatedAt: string | null, remoteUpdatedAt: string | undefined) {
  return Boolean(remoteUpdatedAt) && savedUpdatedAt === remoteUpdatedAt;
}

async function post(path: string, code: string): Promise<Response> {
  return fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
    signal: abortAfter(API_TIMEOUT_MS),
  });
}

export type MonthEndDates = { from: string; to: string };

const TRY_AGAIN = "Could not get the report. Please try again in a minute";

export async function loadMonthEndDates(appCode: string): Promise<MonthEndDates | { message: string }> {
  try {
    const response = await fetch(
      `/api/reports/month-end-values/dates?${new URLSearchParams({ appCode })}`,
      { signal: abortAfter(15_000) },
    );
    if (!response.ok) return { message: await reportMessage(response) };
    const body = await response.json() as { from?: unknown; to?: unknown };
    if (typeof body.from !== "string" || typeof body.to !== "string") return { message: TRY_AGAIN };
    return { from: body.from, to: body.to };
  } catch {
    return { message: TRY_AGAIN };
  }
}

export async function downloadMonthEndValues(appCode: string, date: string, format: "pdf" | "xlsx") {
  const response = await fetch(
    `/api/reports/month-end-values?${new URLSearchParams({ appCode, date, format })}`,
    { signal: abortAfter(130_000) },
  ).catch(() => { throw new Error(TRY_AGAIN); });
  if (!response.ok) throw new Error(await reportMessage(response));
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes(format === "pdf" ? "pdf" : "spreadsheet")) throw new Error(TRY_AGAIN);
  const header = response.headers.get("content-disposition") ?? "";
  const encoded = /filename\*=UTF-8''([^;]+)/.exec(header)?.[1];
  const plain = /filename="([^"]+)"/.exec(header)?.[1];
  const name = encoded ? decodeURIComponent(encoded) : plain || `Month End Values - ${date}.${format}`;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

async function reportMessage(response: Response) {
  const body = await response.json().catch(() => null) as { message?: unknown } | null;
  const message = body && typeof body.message === "string" ? body.message : "";
  if (response.status === 503) return message || "Please try again in a minute";
  if (response.status === 500) return "Something went wrong";
  return message || "Something went wrong";
}

export async function downloadPortfolioReport(code: string, year: number, endYear: number) {
  const response = await fetch("/api/client/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, year, endYear }),
    signal: abortAfter(API_TIMEOUT_MS),
  });
  if (response.status === 404) return "missing" as const;
  if (!response.ok) return "failed" as const;
  const blob = await response.blob();
  const named = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "");
  const file = named?.[1] || `Portfolio report ${year}.pdf`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file;
  link.click();
  URL.revokeObjectURL(url);
  return "saved" as const;
}

export async function loadClient(code: string, savedUpdatedAt: string | null, savedOutput: unknown | null): Promise<LoadResult> {
  if (!isPassword(code)) return { kind: "missing" };
  let response: Response;
  try {
    response = await post("/api/client/version", code);
  } catch {
    return { kind: "unreachable", output: savedOutput, version: savedUpdatedAt ? { updatedAt: savedUpdatedAt } : null };
  }
  if (response.status === 404) return { kind: "missing" };
  if (!response.ok) return { kind: "unreachable", output: savedOutput, version: null };
  const version = versionFrom(await response.json());
  if (sameVersion(savedUpdatedAt, version.updatedAt) && savedOutput != null) {
    return { kind: "cached", version, output: savedOutput };
  }
  try {
    const data = await post("/api/client/data", code);
    if (data.status === 404) return { kind: "missing" };
    if (!data.ok) return { kind: "unreachable", output: savedOutput, version };
    return { kind: "imported", version, output: await data.json() };
  } catch {
    return { kind: "unreachable", output: savedOutput, version };
  }
}

function versionFrom(raw: unknown): ClientVersion {
  const row = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const text = (value: unknown) => typeof value === "string" ? value : undefined;
  return {
    clientId: text(row.clientId) ?? text(row.client_id),
    updatedAt: text(row.updatedAt) ?? text(row.updated_at),
    asOf: text(row.asOf) ?? text(row.as_of),
    file: text(row.file),
  };
}
