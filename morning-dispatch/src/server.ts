import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { timingSafeEqual, createHash } from "node:crypto";
import { extname, join, normalize } from "node:path";
import { loadConfig } from "./config.ts";
import { Store } from "./db.ts";
import { anthropicLlm } from "./llm.ts";
import { generateEdition, type Deps } from "./generate.ts";
import { expand, related } from "./expand.ts";
import { deliver } from "./notify.ts";
import { londonDate, londonHM } from "./dates.ts";

const PUBLIC = new URL("../public/", import.meta.url).pathname;
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
const sha = (s: string) => createHash("sha256").update(s).digest();
const safeEq = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

export function authorised(req: IncomingMessage, env = process.env): boolean {
  const user = env.BASIC_AUTH_USER, pass = env.BASIC_AUTH_PASS;
  if (!user || !pass) return false;
  const h = req.headers.authorization ?? "";
  if (!h.startsWith("Basic ")) return false;
  const [u, ...p] = Buffer.from(h.slice(6), "base64").toString().split(":");
  return safeEq(u ?? "", user) && safeEq(p.join(":"), pass);
}

export function buildApp(db: Store, mkDeps: () => Deps, env = process.env) {
  const cfg = loadConfig();
  const json = (res: ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const body = async (req: IncomingMessage) => {
    let s = ""; for await (const c of req) { s += c; if (s.length > 20_000) throw new Error("body too large"); }
    return s ? JSON.parse(s) : {};
  };
  let running = false;
  const run = async () => {
    if (running) return false;
    running = true;
    try { const d = mkDeps(); const e = await generateEdition(d); await deliver(db, e, d.log); }
    catch (e) { console.error("generation failed:", (e as Error).message); }
    finally { running = false; }
    return true;
  };

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://x");
    try {
      if (url.pathname === "/healthz") return json(res, 200, { ok: true });
      // Cron hook for hosts whose scheduler can only call a URL (Vercel/Railway cron).
      if (url.pathname === "/api/cron" && env.CRON_SECRET && req.headers.authorization === `Bearer ${env.CRON_SECRET}`) {
        return json(res, 202, { started: db.getEdition(londonDate(new Date())) ? false : await run() });
      }
      if (!authorised(req, env)) {
        res.writeHead(401, { "www-authenticate": 'Basic realm="The Morning Dispatch", charset="UTF-8"' });
        return void res.end("Authentication required");
      }
      if (url.pathname === "/api/editions" && req.method === "GET") return json(res, 200, db.listEditions());
      const m = url.pathname.match(/^\/api\/editions\/(latest|\d{4}-\d{2}-\d{2})$/);
      if (m && req.method === "GET") {
        const e = m[1] === "latest" ? db.latest() : db.getEdition(m[1]);
        return e ? json(res, 200, e) : json(res, 404, { error: "no such edition" });
      }
      if ((url.pathname === "/api/expand" || url.pathname === "/api/related") && req.method === "POST") {
        const { date, ref } = await body(req);
        const e = typeof date === "string" && db.getEdition(date);
        if (!e || typeof ref !== "string") return json(res, 400, { error: "date and ref required" });
        const d = mkDeps();
        return json(res, 200, url.pathname === "/api/expand" ? await expand(db, d.llm, e, ref) : await related(cfg, db, d.fetch, e, ref));
      }
      if (url.pathname === "/api/generate" && req.method === "POST") return json(res, 202, { started: await Promise.race([run(), new Promise((r) => setTimeout(() => r(true), 50))]) });

      // static
      const rel = normalize(url.pathname === "/" ? "/index.html" : url.pathname).replace(/^(\.\.[/\\])+/, "");
      const file = join(PUBLIC, rel);
      if (!file.startsWith(PUBLIC)) { res.writeHead(403); return void res.end(); }
      try {
        const data = await readFile(file);
        res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
        res.end(data);
      } catch { res.writeHead(404); res.end("Not found"); }
    } catch (e) {
      console.error(e);
      json(res, 500, { error: (e as Error).message });
    }
  };

  /** In-process scheduler: runs once the London clock passes the scheduled time, catching up if the host was asleep. */
  const tick = () => {
    const now = new Date(), date = londonDate(now), { h, m } = londonHM(now);
    const [sh, sm] = cfg.schedule.split(":").map(Number);
    if (h * 60 + m < sh * 60 + sm) return;
    if (db.getEdition(date)) return; // stored (even if partly carried over) counts as done
    const last = db.lastRunAt(date);
    if (db.failedRuns(date) >= 3 || (last && Date.now() - Date.parse(last) < 30 * 60e3)) return;
    void run();
  };
  return { handler, tick, run };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = process.env;
  if (env.NODE_ENV === "production" && (!env.BASIC_AUTH_USER || !env.BASIC_AUTH_PASS)) {
    console.error("Refusing to start in production without BASIC_AUTH_USER and BASIC_AUTH_PASS"); process.exit(1);
  }
  if (!env.BASIC_AUTH_USER) console.warn("BASIC_AUTH_USER/PASS not set: every request will be refused (401).");
  const db = new Store();
  const cfg = loadConfig();
  const mkDeps = (): Deps => ({ cfg, db, now: () => new Date(), fetch: (u, i) => fetch(u, i), llm: anthropicLlm(), log: (m) => console.log(`[dispatch] ${m}`) });
  const app = buildApp(db, mkDeps);
  createServer(app.handler).listen(Number(env.PORT ?? 8080), "0.0.0.0", () => console.log(`listening on :${env.PORT ?? 8080}`));
  if (env.DISABLE_SCHEDULER !== "1") setInterval(app.tick, 60_000);
}
