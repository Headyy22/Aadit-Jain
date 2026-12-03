// Edition schema. Fields from the prototype are unchanged; additions are optional
// (`at`, `pub`, `stale`, `end`) so older editions still validate.

export interface Src { n: string; u: string; at?: string; pub?: string }
export interface Lead { h: string; dek: string; body: string[]; src: Src[] }
export interface Story { h: string; s: string; src: Src }
export interface Index { name: string; px: string; chg: string; dir: "up" | "down" | "flat" }
export interface Section {
  id: string; title: string; kicker: string; lead: Lead; stories: Story[]; more: Story[];
  stale?: string; // ISO date of the edition this section was carried over from
}
export interface Exhibit {
  t: string; v: string; p: string; u: string; until: string; note: string;
  at?: string; end?: string;
}
export interface Culture { london: Exhibit[]; world: Exhibit[]; stale?: string }
export interface Edition {
  date: string; dateline: string; issue: string; asof: string;
  indices: Index[]; sections: Section[]; culture: Culture; sources: Src[];
}

const isStr = (x: unknown): x is string => typeof x === "string" && x.trim().length > 0;
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isUrl = (x: unknown) => { try { return /^https?:$/.test(new URL(String(x)).protocol); } catch { return false; } };
export const isPrice = (p: string) => p === "Free" || p === "See venue" || /^£\d[\d,]*(\.\d{2})?(–£?\d[\d,]*)?$/.test(p);

function checkSrc(s: unknown, path: string, e: string[]) {
  if (!isObj(s)) return e.push(`${path}: missing source`);
  if (!isStr(s.n)) e.push(`${path}.n missing`);
  if (!isUrl(s.u)) e.push(`${path}.u not an http(s) URL`);
  if (s.at !== undefined && Number.isNaN(Date.parse(String(s.at)))) e.push(`${path}.at not a timestamp`);
}

function checkExhibit(x: unknown, path: string, e: string[]) {
  if (!isObj(x)) return e.push(`${path}: not an object`);
  for (const k of ["t", "v", "note"]) if (!isStr(x[k])) e.push(`${path}.${k} missing`);
  if (!isStr(x.p) || !isPrice(x.p)) e.push(`${path}.p must be "Free" or a price like "£20"`);
  if (!isUrl(x.u)) e.push(`${path}.u not an http(s) URL`);
  if (typeof x.until !== "string") e.push(`${path}.until must be a string`);
}

/** Returns a list of problems; empty means valid. */
export function validateEdition(x: unknown): string[] {
  const e: string[] = [];
  if (!isObj(x)) return ["edition is not an object"];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date))) e.push("date must be YYYY-MM-DD");
  for (const k of ["dateline", "issue", "asof"]) if (!isStr(x[k])) e.push(`${k} missing`);

  if (!Array.isArray(x.indices)) e.push("indices must be an array");
  else x.indices.forEach((i, n) => {
    if (!isObj(i) || !isStr(i.name) || !isStr(i.px) || typeof i.chg !== "string" || !["up", "down", "flat"].includes(String(i.dir)))
      e.push(`indices[${n}] needs name, px, chg, dir(up|down|flat)`);
  });

  if (!Array.isArray(x.sections) || x.sections.length === 0) e.push("sections must be a non-empty array");
  else x.sections.forEach((s, n) => {
    const p = `sections[${n}]`;
    if (!isObj(s)) return e.push(`${p}: not an object`);
    for (const k of ["id", "title", "kicker"]) if (!isStr(s[k])) e.push(`${p}.${k} missing`);
    const l = s.lead;
    if (!isObj(l)) e.push(`${p}.lead missing`);
    else {
      if (!isStr(l.h)) e.push(`${p}.lead.h missing`);
      if (!isStr(l.dek)) e.push(`${p}.lead.dek missing`);
      if (!Array.isArray(l.body) || !l.body.length || !l.body.every(isStr)) e.push(`${p}.lead.body must be non-empty string[]`);
      if (!Array.isArray(l.src) || !l.src.length) e.push(`${p}.lead.src must list at least one source`);
      else l.src.forEach((q, i) => checkSrc(q, `${p}.lead.src[${i}]`, e));
    }
    for (const list of ["stories", "more"] as const) {
      const arr = s[list];
      if (!Array.isArray(arr)) { e.push(`${p}.${list} must be an array`); continue; }
      arr.forEach((it, i) => {
        if (!isObj(it) || !isStr(it.h) || !isStr(it.s)) e.push(`${p}.${list}[${i}] needs h and s`);
        else checkSrc(it.src, `${p}.${list}[${i}].src`, e);
      });
    }
  });

  const c = x.culture;
  if (!isObj(c)) e.push("culture missing");
  else for (const k of ["london", "world"] as const) {
    if (!Array.isArray(c[k])) e.push(`culture.${k} must be an array`);
    else c[k].forEach((it, i) => checkExhibit(it, `culture.${k}[${i}]`, e));
  }
  if (!Array.isArray(x.sources)) e.push("sources must be an array");
  else x.sources.forEach((s, i) => checkSrc(s, `sources[${i}]`, e));
  return e;
}

export function assertEdition(x: unknown): Edition {
  const p = validateEdition(x);
  if (p.length) throw new Error("Invalid edition:\n- " + p.join("\n- "));
  return x as Edition;
}
