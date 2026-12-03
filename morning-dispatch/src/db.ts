import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Edition } from "./schema.ts";
import type { Item } from "./fetchers.ts";

export class Store {
  db: DatabaseSync;
  constructor(path = process.env.DB_PATH ?? "data/dispatch.db") {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS editions(date TEXT PRIMARY KEY, issue INTEGER NOT NULL, json TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS items(url TEXT PRIMARY KEY, title TEXT, source TEXT, section TEXT, published TEXT, fetched_at TEXT, summary TEXT, text TEXT);
      CREATE TABLE IF NOT EXISTS expansions(date TEXT, ref TEXT, json TEXT, created_at TEXT, PRIMARY KEY(date, ref));
      CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT, finished_at TEXT, date TEXT, status TEXT, log TEXT);
      CREATE TABLE IF NOT EXISTS deliveries(date TEXT PRIMARY KEY, at TEXT, channels TEXT);
    `);
  }
  saveEdition(e: Edition, issueNo?: number) {
    const existing = this.db.prepare("SELECT issue FROM editions WHERE date=?").get(e.date) as { issue: number } | undefined;
    const issue = existing?.issue ?? issueNo ?? this.nextIssue();
    this.db.prepare("INSERT OR REPLACE INTO editions(date,issue,json,created_at) VALUES(?,?,?,?)")
      .run(e.date, issue, JSON.stringify(e), new Date().toISOString());
    return issue;
  }
  nextIssue() { return ((this.db.prepare("SELECT MAX(issue) m FROM editions").get() as any).m ?? 0) + 1; }
  getEdition(date: string): Edition | undefined {
    const r = this.db.prepare("SELECT json FROM editions WHERE date=?").get(date) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : undefined;
  }
  latest(): Edition | undefined {
    const r = this.db.prepare("SELECT json FROM editions ORDER BY date DESC LIMIT 1").get() as { json: string } | undefined;
    return r ? JSON.parse(r.json) : undefined;
  }
  latestBefore(date: string): Edition | undefined {
    const r = this.db.prepare("SELECT json FROM editions WHERE date<? ORDER BY date DESC LIMIT 1").get(date) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : undefined;
  }
  listEditions() {
    return (this.db.prepare("SELECT date, issue, json FROM editions ORDER BY date DESC").all() as any[]).map((r) => {
      const e: Edition = JSON.parse(r.json);
      return { date: r.date, issue: r.issue, dateline: e.dateline, leads: e.sections.map((s) => s.lead.h) };
    });
  }
  upsertItems(items: Item[]) {
    const st = this.db.prepare(`INSERT INTO items(url,title,source,section,published,fetched_at,summary,text) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(url) DO UPDATE SET title=excluded.title, summary=excluded.summary, fetched_at=excluded.fetched_at, section=excluded.section,
      text=COALESCE(excluded.text, items.text)`);
    for (const i of items) st.run(i.url, i.title, i.source, i.section ?? null, i.published ?? null, i.fetchedAt, i.summary, i.text ?? null);
  }
  getItem(url: string): Item | undefined {
    const r = this.db.prepare("SELECT * FROM items WHERE url=?").get(url) as any;
    return r && { url: r.url, title: r.title, source: r.source, section: r.section, published: r.published ?? undefined, fetchedAt: r.fetched_at, summary: r.summary ?? "", text: r.text ?? undefined };
  }
  recentItems(sinceIso: string, section?: string): Item[] {
    const rows = this.db.prepare(`SELECT * FROM items WHERE published>=? ${section ? "AND section=?" : ""}`).all(...(section ? [sinceIso, section] : [sinceIso])) as any[];
    return rows.map((r) => ({ url: r.url, title: r.title, source: r.source, section: r.section, published: r.published, fetchedAt: r.fetched_at, summary: r.summary ?? "" }));
  }
  pruneItems(beforeIso: string) { this.db.prepare("DELETE FROM items WHERE fetched_at<?").run(beforeIso); }
  getExpansion(date: string, ref: string) {
    const r = this.db.prepare("SELECT json FROM expansions WHERE date=? AND ref=?").get(date, ref) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : undefined;
  }
  saveExpansion(date: string, ref: string, v: unknown) {
    this.db.prepare("INSERT OR REPLACE INTO expansions VALUES(?,?,?,?)").run(date, ref, JSON.stringify(v), new Date().toISOString());
  }
  logRun(date: string, status: string, log: string[], startedAt: string) {
    this.db.prepare("INSERT INTO runs(started_at,finished_at,date,status,log) VALUES(?,?,?,?,?)").run(startedAt, new Date().toISOString(), date, status, log.join("\n"));
  }
  lastRunAt(date: string): string | undefined {
    return (this.db.prepare("SELECT started_at s FROM runs WHERE date=? ORDER BY id DESC LIMIT 1").get(date) as any)?.s;
  }
  failedRuns(date: string): number {
    return (this.db.prepare("SELECT COUNT(*) c FROM runs WHERE date=? AND status!='ok'").get(date) as any).c;
  }
  delivered(date: string) { return !!this.db.prepare("SELECT 1 FROM deliveries WHERE date=?").get(date); }
  markDelivered(date: string, channels: string[]) {
    this.db.prepare("INSERT OR REPLACE INTO deliveries VALUES(?,?,?)").run(date, new Date().toISOString(), channels.join(","));
  }
}
