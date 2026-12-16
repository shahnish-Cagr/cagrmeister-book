import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

const root = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = path.resolve(root, "client_wise_data");

function clientBooks(): Plugin {
  const handle = async (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => {
    const url = req.url?.split("?")[0];
    if (url === "/api/reports/month-end-values" || url === "/api/reports/month-end-values/dates") {
      await monthEndValues(req, res);
      return;
    }
    if (url !== "/api/client/version" && url !== "/api/client/data" && url !== "/api/client/report") {
      next();
      return;
    }
    if (req.method !== "POST") {
      send(res, 405, { error: "POST only" });
      return;
    }
    try {
      const body = JSON.parse(await readBody(req)) as { code?: unknown; year?: unknown; endYear?: unknown };
      const code = typeof body.code === "string" ? body.code.trim() : "";
      if (!/^[A-Za-z][A-Za-z]*_[0-9]{4}$/.test(code)) {
        send(res, 404, { error: "not-found" });
        return;
      }
      const located = locate(code);
      if (!located) {
        send(res, 404, { error: "not-found" });
        return;
      }
      if (url === "/api/client/report") {
        const year = yearOf(body.year);
        const endYear = yearOf(body.endYear) ?? year;
        if (year == null || endYear == null) {
          send(res, 404, { error: "not-found" });
          return;
        }
        const file = portfolioReport(path.dirname(located.book), year, endYear);
        if (!file) {
          send(res, 404, { error: "not-found" });
          return;
        }
        sendFile(res, file);
        return;
      }
      const version = JSON.parse(fs.readFileSync(located.versionPath, "utf8")) as Record<string, unknown>;
      if (url === "/api/client/version") {
        send(res, 200, publicVersion(version, path.basename(located.book)));
        return;
      }
      if (!fs.existsSync(located.book)) {
        send(res, 404, { error: "not-found" });
        return;
      }
      send(res, 200, JSON.parse(fs.readFileSync(located.book, "utf8")));
    } catch {
      send(res, 400, { error: "unreadable" });
    }
  };
  return {
    name: "client-books",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void handle(req, res, next);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void handle(req, res, next);
      });
    },
  };
}

const MONTH_END_VALUES = "http://127.0.0.1:8095";

async function monthEndValues(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "GET") {
    send(res, 405, { message: "Something went wrong" });
    return;
  }
  const query = new URL(req.url ?? "/", "http://localhost").searchParams;
  const appCode = query.get("appCode")?.trim() ?? "";
  if (!/^[A-Za-z][A-Za-z]*_[0-9]{4}$/.test(appCode) || !locate(appCode)) {
    send(res, 403, { message: "Not allowed" });
    return;
  }
  const dates = req.url?.split("?")[0] === "/api/reports/month-end-values/dates";
  const target = dates
    ? `${MONTH_END_VALUES}/month-end-values/dates?appCode=${encodeURIComponent(appCode)}`
    : `${MONTH_END_VALUES}/month-end-values?${new URLSearchParams({
      appCode,
      date: query.get("date") ?? "",
      format: query.get("format") ?? "",
    })}`;
  try {
    const response = await fetch(target, { signal: AbortSignal.timeout(120_000) });
    res.statusCode = response.status;
    const type = response.headers.get("content-type");
    const disposition = response.headers.get("content-disposition");
    if (type) res.setHeader("content-type", type);
    if (disposition) res.setHeader("content-disposition", disposition);
    res.setHeader("cache-control", "no-store");
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    send(res, 503, { message: "Please try again in a minute" });
  }
}

function locate(password: string) {
  const dir = path.join(dataRoot, `client_${password}`);
  const book = path.join(dir, `${password}.json`);
  const versionPath = path.join(dir, `${password}.version.json`);
  if (!fs.existsSync(book) || !fs.existsSync(versionPath)) return null;
  return { book, versionPath };
}

function yearOf(value: unknown) {
  const year = typeof value === "number" ? value : Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

function portfolioReport(clientDir: string, year: number, endYear: number) {
  const dir = path.resolve(clientDir, "reports");
  const root = path.resolve(dataRoot);
  if (dir !== root && !dir.startsWith(root + path.sep)) return null;
  if (!fs.existsSync(dir)) return null;
  const span = `${year}-${endYear}`;
  const short = `${year}-${String(endYear).slice(2)}`;
  const files = fs.readdirSync(dir).filter((name) => name.toLowerCase().endsWith(".pdf"));
  const ranked = files.map((name) => {
    const lower = name.toLowerCase();
    let score = 0;
    if (lower.includes(span) || lower.includes(short)) score += 10;
    if (lower === `${year}.pdf` || lower === `${endYear}.pdf`) score += 8;
    if (hasYear(lower, year)) score += 5;
    if (endYear !== year && hasYear(lower, endYear)) score += 3;
    if (lower.includes("portfolio")) score += 1;
    return { name, score };
  }).filter((item) => item.score >= 5);
  ranked.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const chosen = ranked[0];
  if (!chosen) return null;
  const file = path.resolve(dir, chosen.name);
  return file.startsWith(dir + path.sep) ? file : null;
}

function hasYear(name: string, year: number) {
  return new RegExp(`(?:^|[^0-9])${year}(?:[^0-9]|$)`).test(name);
}

function publicVersion(version: Record<string, unknown>, file: string) {
  const text = (camel: string, snake: string) => {
    const value = version[camel] ?? version[snake];
    return typeof value === "string" ? value : undefined;
  };
  return {
    clientId: text("clientId", "client_id"),
    updatedAt: text("updatedAt", "updated_at"),
    asOf: text("asOf", "as_of"),
    file,
  };
}

function readBody(req: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 4096) {
        reject(new Error("body"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

function sendFile(res: ServerResponse, file: string) {
  const name = path.basename(file).replace(/["\r\n]/g, "");
  res.statusCode = 200;
  res.setHeader("content-type", "application/pdf");
  res.setHeader("content-disposition", `attachment; filename="${name}"`);
  res.setHeader("cache-control", "no-store");
  fs.createReadStream(file).pipe(res);
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    clientBooks(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      registerType: "autoUpdate",
      injectRegister: false,
      manifest: false,
      includeAssets: ["icon.svg", "icon-192.png", "icon-512.png", "manifest.webmanifest"],
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest,woff,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    dedupe: ["react", "react-dom", "react-router"],
  },
  server: {
    port: 5176,
    strictPort: true,
    host: true,
    allowedHosts: true,
    watch: { ignored: ["**/client_wise_data/**"] },
  },
  preview: {
    port: 4173,
    host: true,
    allowedHosts: true,
  },
});
