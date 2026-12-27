import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import {
  createEmptyDocument,
  exportToLatex,
  normalizeSchematicDocument,
  renderSchematicToSvg,
  TEMPLATES,
  type SchematicDocument,
} from "@circuitikz-editor/core";

export interface BridgeServerOptions {
  host?: string;
  port?: number;
  staticDir?: string;
  filePath?: string;
  initialDocument?: SchematicDocument;
}

export interface RunningBridge {
  url: string;
  wsUrl: string;
  port: number;
  getDocument(): SchematicDocument;
  setDocument(doc: SchematicDocument): void;
  close(): Promise<void>;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

const ALLOWED_THEMES = new Set(["dark", "light", "cream", "transparent"] as const);
const LOOPBACK_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

function isLoopbackHost(hostHeader: string | undefined, expectedPort: number): boolean {
  if (!hostHeader) return false;
  const h = hostHeader.trim().toLowerCase();
  return (
    h === `127.0.0.1:${expectedPort}` ||
    h === `localhost:${expectedPort}` ||
    h === "127.0.0.1" ||
    h === "localhost"
  );
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // non-browser clients (Node fetch, curl) omit Origin
  return LOOPBACK_ORIGIN_RE.test(origin.trim());
}

/**
 * Starts the local HTTP + WebSocket live-sync hub bound strictly to loopback.
 * Enforces Host + Origin validation to prevent DNS rebinding and cross-site access.
 */
export async function startBridgeServer(
  options: BridgeServerOptions = {},
): Promise<RunningBridge> {
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 4178;
  const filePath = options.filePath;

  let currentDoc: SchematicDocument;
  if (options.initialDocument) {
    currentDoc = options.initialDocument;
  } else if (filePath && fs.existsSync(filePath)) {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    const normalized = normalizeSchematicDocument(parsed);
    if (!normalized.ok) {
      throw new Error(`Invalid schematic file ${filePath}: ${normalized.error}`);
    }
    currentDoc = normalized.document;
  } else {
    currentDoc = TEMPLATES[0]?.document
      ? structuredClone(TEMPLATES[0].document)
      : createEmptyDocument();
  }

  let rev = 1;
  let actualPort = requestedPort;
  const clients = new Set<WebSocket>();

  const persistIfConfigured = () => {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(currentDoc, null, 2), "utf8");
  };

  const broadcast = (sender?: WebSocket) => {
    const payload = JSON.stringify({ type: "doc:sync", document: currentDoc, rev });
    for (const client of clients) {
      if (client !== sender && client.readyState === client.OPEN) {
        client.send(payload);
      }
    }
  };

  const setDocument = (doc: SchematicDocument, sender?: WebSocket) => {
    currentDoc = doc;
    rev += 1;
    persistIfConfigured();
    broadcast(sender);
  };

  const sendJson = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    try {
      if (!isLoopbackHost(req.headers.host, actualPort)) {
        sendJson(res, 403, { error: "Forbidden host" });
        return;
      }

      const origin = req.headers.origin;
      if (!isAllowedOrigin(origin)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      if (origin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "content-type");
      }

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      let reqUrl: URL;
      try {
        reqUrl = new URL(req.url ?? "/", `http://${host}:${actualPort}`);
      } catch {
        sendJson(res, 400, { error: "Malformed request URL" });
        return;
      }
      const pathname = reqUrl.pathname;

      if (pathname === "/api/health") {
        sendJson(res, 200, { ok: true, rev, clients: clients.size });
        return;
      }

      if (pathname === "/api/doc" && req.method === "GET") {
        sendJson(res, 200, { document: currentDoc, rev });
        return;
      }

      if (pathname === "/api/doc" && req.method === "POST") {
        const ct = (req.headers["content-type"] ?? "").toLowerCase();
        if (!ct.startsWith("application/json")) {
          sendJson(res, 415, { error: "Content-Type must be application/json" });
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        let overflow = false;
        req.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total <= 10 * 1024 * 1024) chunks.push(chunk);
          else overflow = true;
        });
        req.on("end", () => {
          if (overflow) {
            sendJson(res, 413, { error: "Payload too large" });
            return;
          }
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
              document?: unknown;
            };
            const normalized = normalizeSchematicDocument(parsed?.document);
            if (!normalized.ok) {
              sendJson(res, 400, { error: normalized.error });
              return;
            }
            setDocument(normalized.document);
            sendJson(res, 200, { ok: true, rev, dropped: normalized.dropped });
          } catch {
            sendJson(res, 400, { error: "Invalid JSON body" });
          }
        });
        return;
      }

      if (pathname === "/api/latex" && req.method === "GET") {
        const standalone = reqUrl.searchParams.get("standalone") === "1";
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
        res.end(exportToLatex(currentDoc, { standalone }));
        return;
      }

      if (pathname === "/api/svg" && req.method === "GET") {
        const rawTheme = reqUrl.searchParams.get("theme") ?? "light";
        const theme = ALLOWED_THEMES.has(rawTheme as "dark" | "light" | "cream" | "transparent")
          ? (rawTheme as "dark" | "light" | "cream" | "transparent")
          : "light";
        res.writeHead(200, {
          "content-type": "image/svg+xml; charset=utf-8",
          "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
        });
        res.end(renderSchematicToSvg(currentDoc, { theme }));
        return;
      }

      if (options.staticDir && fs.existsSync(options.staticDir)) {
        const rootDir = path.resolve(options.staticDir);
        const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        const candidate = path.resolve(rootDir, rel);
        if (candidate.startsWith(rootDir + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          const ext = path.extname(candidate).toLowerCase();
          res.writeHead(200, {
            "content-type": MIME_TYPES[ext] ?? "application/octet-stream",
            "cache-control": "no-cache",
          });
          fs.createReadStream(candidate).pipe(res);
          return;
        }
        const fallback = path.join(rootDir, "index.html");
        if (fs.existsSync(fallback)) {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
          fs.createReadStream(fallback).pipe(res);
          return;
        }
      }

      sendJson(res, 404, { error: "Not found" });
    } catch {
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal bridge error" });
      }
    }
  });

  const wss = new WebSocketServer({
    server,
    path: "/ws",
    verifyClient: (info, done) => {
      const ok =
        isLoopbackHost(info.req.headers.host, actualPort) &&
        isAllowedOrigin(info.origin);
      done(ok, ok ? undefined : 403, ok ? undefined : "Forbidden");
    },
  });

  wss.on("connection", (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: "doc:sync", document: currentDoc, rev }));

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8")) as {
          type?: string;
          document?: unknown;
        };
        if (msg.type === "doc:update") {
          const normalized = normalizeSchematicDocument(msg.document);
          if (normalized.ok) setDocument(normalized.document, ws);
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on("close", () => {
      clients.delete(ws);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, host, () => resolve());
  });

  const addr = server.address();
  actualPort = typeof addr === "object" && addr ? addr.port : requestedPort;

  return {
    url: `http://${host}:${actualPort}`,
    wsUrl: `ws://${host}:${actualPort}/ws`,
    port: actualPort,
    getDocument: () => currentDoc,
    setDocument: (doc: SchematicDocument) => setDocument(doc),
    close: async () => {
      for (const client of clients) client.close();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
