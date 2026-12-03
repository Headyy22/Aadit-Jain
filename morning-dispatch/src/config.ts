import { readFileSync } from "node:fs";
import { parse } from "yaml";

export interface FeedCfg { name: string; url: string }
export interface SectionCfg {
  id: string; title: string; kicker: string; brief: string;
  feeds: FeedCfg[]; newsapi?: { q: string; domains?: string }; stories: number; more: number;
}
export interface PageCfg { name: string; url: string; kind: "rss" | "html" }
export interface Config {
  schedule: string; max_age_hours: number;
  markets: { quotes: { name: string; symbol: string; decimals?: number }[] };
  sections: SectionCfg[];
  culture: { london_sources: PageCfg[]; world_feeds: FeedCfg[]; max_london: number; max_world: number };
}

export function loadConfig(path = process.env.TOPICS_FILE ?? new URL("../config/topics.yaml", import.meta.url).pathname): Config {
  const raw = parse(readFileSync(path, "utf8"));
  const bad = (m: string): never => { throw new Error(`topics config: ${m}`); };
  if (!/^\d\d:\d\d$/.test(raw?.schedule ?? "")) bad("schedule must be HH:MM");
  if (!Array.isArray(raw.sections) || !raw.sections.length) bad("sections required");
  for (const s of raw.sections) {
    for (const k of ["id", "title", "kicker", "brief"]) if (!s[k]) bad(`section missing ${k}`);
    if (!Array.isArray(s.feeds) && !s.newsapi) bad(`section ${s.id} needs feeds or newsapi`);
    s.feeds ??= []; s.stories ??= 6; s.more ??= 8;
  }
  raw.max_age_hours ??= 48;
  raw.markets ??= { quotes: [] };
  raw.culture ??= { london_sources: [], world_feeds: [] };
  raw.culture.max_london ??= 24; raw.culture.max_world ??= 8;
  return raw as Config;
}
