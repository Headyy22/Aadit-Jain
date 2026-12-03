import nodemailer from "nodemailer";
import type { Store } from "./db.ts";
import type { Edition } from "./schema.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function leadHeadlines(e: Edition): string[] {
  return e.sections.slice(0, 3).map((s) => s.lead.h);
}

export function renderEmail(e: Edition, baseUrl: string) {
  const url = `${baseUrl.replace(/\/$/, "")}/?date=${e.date}`;
  const heads = leadHeadlines(e);
  const text = `The Morning Dispatch — ${e.dateline}\n\n${heads.map((h, i) => `${i + 1}. ${h}`).join("\n")}\n\nRead the edition: ${url}\n`;
  const html = `<div style="font-family:Georgia,serif;background:#f4ecd8;color:#1a1612;padding:24px;max-width:560px">
<h1 style="font-weight:normal;margin:0">The Morning Dispatch</h1><p style="margin:4px 0 16px;font-size:13px">${esc(e.dateline)} · ${esc(e.issue)}</p>
<ol>${heads.map((h) => `<li style="margin:8px 0;font-size:18px">${esc(h)}</li>`).join("")}</ol>
<p><a href="${esc(url)}" style="color:#9b1c1c">Read the full edition →</a></p></div>`;
  return { subject: `The Morning Dispatch: ${heads[0] ?? e.dateline}`, text, html, url };
}

/** Sends once per edition date. Channels are enabled by env vars; with none set this is a no-op. */
export async function deliver(db: Store, e: Edition, log: (m: string) => void = console.log) {
  if (db.delivered(e.date)) return;
  const base = process.env.BASE_URL ?? "http://localhost:8080";
  const msg = renderEmail(e, base), sent: string[] = [];
  if (process.env.SMTP_URL && process.env.MAIL_TO) {
    try {
      await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
        from: process.env.MAIL_FROM ?? process.env.MAIL_TO, to: process.env.MAIL_TO, subject: msg.subject, text: msg.text, html: msg.html,
      });
      sent.push("email");
    } catch (err) { log(`email failed: ${(err as Error).message}`); }
  }
  if (process.env.NTFY_TOPIC) {
    try {
      const r = await fetch(`${process.env.NTFY_SERVER ?? "https://ntfy.sh"}/${encodeURIComponent(process.env.NTFY_TOPIC)}`, {
        method: "POST", body: leadHeadlines(e).map((h, i) => `${i + 1}. ${h}`).join("\n"),
        headers: { Title: `Morning Dispatch ${e.date}`, Click: msg.url },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      sent.push("push");
    } catch (err) { log(`push failed: ${(err as Error).message}`); }
  }
  if (sent.length) db.markDelivered(e.date, sent);
  log(sent.length ? `delivered via ${sent.join(", ")}` : "no delivery channel configured");
}
