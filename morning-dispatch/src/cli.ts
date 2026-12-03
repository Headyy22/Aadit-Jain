import { readFileSync } from "node:fs";
import { loadConfig } from "./config.ts";
import { Store } from "./db.ts";
import { anthropicLlm } from "./llm.ts";
import { generateEdition } from "./generate.ts";
import { deliver } from "./notify.ts";
import { assertEdition } from "./schema.ts";

const [cmd] = process.argv.slice(2);
const db = new Store();

if (cmd === "generate") {
  // Use from an external cron (Railway/Vercel/Fly scheduled machine) as well as manually.
  const d = { cfg: loadConfig(), db, now: () => new Date(), fetch: (u: string, i?: RequestInit) => fetch(u, i), llm: anthropicLlm(), log: (m: string) => console.log(`[dispatch] ${m}`) };
  const e = await generateEdition(d);
  await deliver(db, e, d.log);
} else if (cmd === "seed") {
  const e = assertEdition(JSON.parse(readFileSync(new URL("../data/sample-edition.json", import.meta.url), "utf8")));
  db.saveEdition(e, Number(e.issue.match(/\d+/)![0]));
  console.log(`seeded sample edition ${e.date}`);
} else {
  console.error("usage: node src/cli.ts generate|seed"); process.exit(2);
}
