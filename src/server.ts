import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { loadHardwareValidation } from "./catalog.ts";
import { defaultDbPath, getDb } from "./db.ts";
import { loadEnv } from "./env.ts";
import { handleRequest } from "./index.ts";

const env = loadEnv();
if (env.LAB_DB_PATH) process.env.LAB_DB_PATH = env.LAB_DB_PATH;
const port = Number(process.env.PORT || "8787") || 8787;

// Open SQLite + load SPECTRE-shaped hardware-validation files at boot.
getDb();
loadHardwareValidation();

async function readBody(req: IncomingMessage): Promise<Uint8Array | undefined> {
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const buf = Buffer.concat(chunks);
  return buf.length > 0 ? new Uint8Array(buf) : undefined;
}

function toNodeHeaders(headers: Headers): http.OutgoingHttpHeaders {
  const out: http.OutgoingHttpHeaders = {};
  headers.forEach((value, key) => {
    const prev = out[key];
    if (prev === undefined) out[key] = value;
    else if (Array.isArray(prev)) out[key] = [...prev, value];
    else out[key] = [String(prev), value];
  });
  return out;
}

async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const host = req.headers.host || `127.0.0.1:${port}`;
    const url = new URL(req.url || "/", `http://${host}`);
    const body = await readBody(req);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v);
      } else {
        headers.set(key, value);
      }
    }

    const init: RequestInit = {
      method: req.method || "GET",
      headers,
    };
    if (body) {
      init.body = body;
      // Required by undici when sending a body from a non-stream source in some Node versions.
      (init as RequestInit & { duplex: "half" }).duplex = "half";
    }

    const response = await handleRequest(new Request(url, init), env);
    res.writeHead(response.status, toNodeHeaders(response.headers));
    const ab = Buffer.from(await response.arrayBuffer());
    res.end(ab);
  } catch (err) {
    console.error("[lab]", err);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
    }
    const message = err instanceof Error ? err.message : String(err);
    res.end(JSON.stringify({ error: "internal_error", message }));
  }
}

const server = http.createServer((req, res) => {
  void onRequest(req, res);
});

server.listen(port, () => {
  console.log(`chronos-hw-test-dashboard listening on http://127.0.0.1:${port}`);
  console.log(`PUBLIC_BASE_URL=${env.PUBLIC_BASE_URL}`);
  console.log(`LAB_DB_PATH=${defaultDbPath()}`);
});
