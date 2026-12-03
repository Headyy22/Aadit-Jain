const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const safeUrl = (u) => (/^https?:\/\//i.test(u) ? u : "#");
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const fmt = (iso) => iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

let edition = null;
let filter = "all";

async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
  return r.json();
}

function srcLinks(srcs) {
  const p = el("p", "srcs");
  p.append("Source: ");
  srcs.forEach((s, i) => {
    if (i) p.append(" · ");
    const a = el("a", null, s.n); a.href = safeUrl(s.u); a.target = "_blank"; a.rel = "noopener noreferrer";
    a.addEventListener("click", (e) => e.stopPropagation());
    if (s.at) a.title = `Fetched ${fmt(s.at)}`;
    p.append(a);
  });
  return p;
}

function renderTicker(ix) {
  const t = $("ticker"); t.replaceChildren();
  for (const i of ix) {
    const d = el("div"); d.append(el("b", null, i.name), `${i.px} `, el("span", i.dir, i.chg));
    t.append(d);
  }
}

function renderSection(s) {
  const sec = el("section", "section"); sec.id = s.id;
  const head = el("div", "sec-head");
  head.append(el("h2", null, s.title), el("span", "kicker", s.kicker));
  if (s.stale) head.append(el("span", "carry", `Carried over from ${s.stale}`));
  sec.append(head);

  const lead = el("article", "lead"); lead.tabIndex = 0; lead.setAttribute("role", "button");
  lead.append(el("h3", null, s.lead.h), el("p", "dek", s.lead.dek));
  const body = el("div", "body"); s.lead.body.forEach((p) => body.append(el("p", null, p)));
  lead.append(body, srcLinks(s.lead.src));
  open(lead, () => openSheet({ ref: `${s.id}:lead`, kicker: s.title, h: s.lead.h, dek: s.lead.dek, body: s.lead.body, src: s.lead.src }));
  sec.append(lead);

  const grid = el("div", "grid");
  s.stories.forEach((st, i) => {
    const a = el("article", "story"); a.tabIndex = 0; a.setAttribute("role", "button");
    a.append(el("h4", null, st.h), el("p", null, st.s), srcLinks([st.src]));
    open(a, () => openSheet({ ref: `${s.id}:s:${i}`, kicker: s.title, h: st.h, body: [st.s], src: [st.src] }));
    grid.append(a);
  });
  if (s.stories.length) sec.append(grid);

  if (s.more.length) {
    const more = el("div", "more"); more.append(el("h3", null, "More — from the margins"));
    const ul = el("ul");
    s.more.forEach((m, i) => {
      const li = el("li"); li.tabIndex = 0; li.setAttribute("role", "button");
      li.append(el("b", null, m.h), " — " + m.s, srcLinks([m.src]));
      open(li, () => openSheet({ ref: `${s.id}:m:${i}`, kicker: `${s.title} · More`, h: m.h, body: [m.s], src: [m.src] }));
      ul.append(li);
    });
    more.append(ul); sec.append(more);
  }
  return sec;
}

function open(node, fn) {
  node.addEventListener("click", fn);
  node.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } });
}

const isFree = (e) => e.p === "Free";
const isPaid = (e) => e.p !== "Free" && e.p !== "See venue";

function eventCard(e, ref) {
  const c = el("article", "event"); c.tabIndex = 0; c.setAttribute("role", "button");
  c.append(el("div", "t", e.t), el("div", "v", e.v), el("p", null, e.note));
  const meta = el("div", "meta");
  meta.append(isFree(e) ? el("span", "stamp", "Free") : el("span", "price", e.p));
  if (e.until) meta.append(el("span", e.until.startsWith("closes") ? "closing" : "", e.until));
  c.append(meta, srcLinks([{ n: host(e.u), u: e.u, at: e.at }]));
  open(c, () => openSheet({ ref, kicker: "Culture", h: e.t, dek: `${e.v} · ${isFree(e) ? "Free" : e.p}${e.until ? " · " + e.until : ""}`, body: [e.note], src: [{ n: host(e.u), u: e.u, at: e.at }] }));
  return c;
}

function renderCulture(c) {
  const sec = el("section", "section"); sec.id = "culture";
  const head = el("div", "sec-head");
  head.append(el("h2", null, "Culture"), el("span", "kicker", "London exhibitions and notable events worldwide"));
  if (c.stale) head.append(el("span", "carry", `Some listings carried over from ${c.stale}`));
  sec.append(head);

  const bar = el("div", "filters"); bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "Price filter");
  const list = el("div", "events");
  const draw = () => {
    list.replaceChildren();
    c.london.forEach((e, i) => {
      if (filter === "free" && !isFree(e)) return;
      if (filter === "paid" && !isPaid(e)) return;
      list.append(eventCard(e, `london:${i}`));
    });
    if (!list.childElementCount) list.append(el("p", "fine", "No exhibitions match this filter."));
    for (const b of bar.children) b.setAttribute("aria-pressed", String(b.dataset.f === filter));
  };
  for (const [f, label] of [["all", "All"], ["free", "Free"], ["paid", "Paid"]]) {
    const b = el("button", null, label); b.type = "button"; b.dataset.f = f;
    b.addEventListener("click", () => { filter = f; draw(); });
    bar.append(b);
  }
  sec.append(el("h3", "sub", "In London"), bar, list);
  draw();

  if (c.world.length) {
    const w = el("div", "events");
    c.world.forEach((e, i) => w.append(eventCard(e, `world:${i}`)));
    sec.append(el("h3", "sub", "Worldwide"), w);
  }
  return sec;
}

function render(e) {
  edition = e;
  $("issue").textContent = e.issue;
  $("dateline").textContent = e.dateline;
  $("asof").textContent = e.asof;
  renderTicker(e.indices);
  const main = $("main"); main.replaceChildren();
  e.sections.forEach((s) => main.append(renderSection(s)));
  main.append(renderCulture(e.culture));
  const src = $("sources"); src.replaceChildren();
  e.sources.forEach((s, i) => { if (i) src.append(" · "); const a = el("a", null, s.n); a.href = safeUrl(s.u); a.target = "_blank"; a.rel = "noopener noreferrer"; src.append(a); });
  const stale = e.sections.filter((s) => s.stale);
  $("stale").hidden = !stale.length;
  $("stale").textContent = stale.length ? `Today's ${stale.map((s) => s.title).join(" and ")} could not be refreshed; the previous edition's section is shown.` : "";
  document.title = `The Morning Dispatch — ${e.date}`;
}

// ---- story sheet ----
let current = null;
function openSheet(t) {
  current = t;
  $("sheet-kicker").textContent = t.kicker;
  $("sheet-h").textContent = t.h;
  $("sheet-dek").textContent = t.dek || ""; $("sheet-dek").hidden = !t.dek;
  const b = $("sheet-body"); b.replaceChildren(); t.body.forEach((p) => b.append(el("p", null, p)));
  const s = $("sheet-src"); s.replaceChildren(); s.append(srcLinks(t.src));
  $("sheet-extra").replaceChildren();
  $("deeper").disabled = $("similar").disabled = false;
  $("sheet").showModal();
}

async function withBusy(btn, fn) {
  const label = btn.textContent; btn.disabled = true; btn.textContent = "Working…";
  const out = $("sheet-extra");
  try { await fn(out); } catch (e) { out.replaceChildren(el("p", "err", `Could not load: ${e.message}`)); }
  finally { btn.disabled = false; btn.textContent = label; }
}

$("deeper").addEventListener("click", (ev) => withBusy(ev.target, async (out) => {
  const r = await api("/api/expand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: edition.date, ref: current.ref }) });
  out.replaceChildren();
  out.append(el("h5", null, r.generated === "llm" ? "In more detail" : "From the stored sources"));
  r.paragraphs.forEach((p) => out.append(el("p", null, p)));
  if (r.unknown?.length) { out.append(el("h5", null, "Not answered by the sources")); const ul = el("ul"); r.unknown.forEach((u) => ul.append(el("li", null, u))); out.append(ul); }
  out.append(srcLinks(r.src));
}));

$("similar").addEventListener("click", (ev) => withBusy(ev.target, async (out) => {
  const r = await api("/api/related", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: edition.date, ref: current.ref }) });
  out.replaceChildren(el("h5", null, "More like this"));
  if (!r.length) return out.append(el("p", "fine", "Nothing related in the feeds in the last 48 hours."));
  const ul = el("ul");
  r.forEach((x) => { const li = el("li"); const a = el("a", "h", x.h); a.href = safeUrl(x.src.u); a.target = "_blank"; a.rel = "noopener noreferrer"; li.append(a); if (x.s) li.append(el("p", null, x.s)); li.append(srcLinks([x.src])); ul.append(li); });
  out.append(ul);
}));

$("sheet-close").addEventListener("click", () => $("sheet").close());
$("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) $("sheet").close(); });

// ---- boot ----
async function load(date) {
  try { render(await api(date ? `/api/editions/${date}` : "/api/editions/latest")); }
  catch (e) { $("main").replaceChildren(el("p", "loading", `No edition to show yet (${e.message}).`)); }
}
(async () => {
  const list = await api("/api/editions").catch(() => []);
  const picker = $("picker");
  list.forEach((x) => { const o = el("option", null, `${x.date} · ${x.issue}`); o.value = x.date; picker.append(o); });
  const want = new URLSearchParams(location.search).get("date");
  if (want && list.some((x) => x.date === want)) picker.value = want;
  picker.addEventListener("change", () => { history.replaceState(null, "", `?date=${picker.value}`); load(picker.value); });
  load(picker.value || undefined);
})();
