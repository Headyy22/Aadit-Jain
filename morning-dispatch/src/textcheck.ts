// Guards for the "no invented figures" and "quotes under 15 words" rules.

export const MAX_QUOTE_WORDS = 14;

export function extractQuotes(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/“([^”]+)”|"([^"]+)"|‘([^’]{12,})’/g)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export function overlongQuotes(text: string): string[] {
  return extractQuotes(text).filter((q) => q.trim().split(/\s+/).length > MAX_QUOTE_WORDS);
}

const norm = (n: string) => { const x = n.replace(/,/g, ""); return x.includes(".") ? x.replace(/0+$/, "").replace(/\.$/, "") : x; };

/** Numeric tokens worth checking: skips single digits and plausible years. */
export function figuresIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = norm(m[0].replace(/,$/, ""));
    if (/^\d$/.test(n)) continue;
    if (/^(19|20)\d\d$/.test(n)) continue;
    out.add(n);
  }
  return [...out];
}

/** Figures present in `text` that never appear in `source`. */
export function unsupportedFigures(text: string, source: string): string[] {
  const have = new Set(figuresIn(source));
  return figuresIn(text).filter((f) => !have.has(f));
}

export function checkText(text: string, source: string): string[] {
  const p: string[] = [];
  for (const q of overlongQuotes(text)) p.push(`quote over ${MAX_QUOTE_WORDS} words: "${q.slice(0, 60)}…"`);
  for (const f of unsupportedFigures(text, source)) p.push(`figure ${f} not found in the cited sources`);
  return p;
}
