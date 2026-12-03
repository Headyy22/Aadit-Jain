// Regenerates data/sample-edition.json: clearly fictional placeholder content for UI development and visual checks.
import { writeFileSync } from "node:fs";
const at = "2026-12-03T06:30:00.000Z";
const S = (n, p) => ({ n, u: `https://example.com/${p}`, at, pub: "2026-12-03T05:10:00.000Z" });
const st = (h, s, n, p) => ({ h, s, src: S(n, p) });
const sec = (id, title, kicker, lead, stories, more) => ({ id, title, kicker, lead, stories, more });
const X = (t, v, p, until, note, slug, end) => ({ t, v, p, u: `https://example.com/${slug}`, until, note, at, ...(end ? { end } : {}) });
const ed = {
  date: "2026-12-03", dateline: "London, Thursday 3 December 2026", issue: "No. 1",
  asof: "SAMPLE EDITION: placeholder figures and stories for layout testing only",
  indices: [
    ["S&P 500", "6,000.00", "+0.40%", "up"], ["Nasdaq", "20,000.00", "+0.65%", "up"], ["Dow", "44,000.00", "−0.10%", "down"],
    ["FTSE 100", "8,500.00", "+0.20%", "up"], ["Brent", "70.00", "−1.10%", "down"], ["NVDA", "140.00", "+1.80%", "up"],
    ["MSFT", "430.00", "+0.30%", "up"], ["GOOGL", "175.00", "0.00%", "flat"], ["META", "600.00", "−0.40%", "down"],
    ["AAPL", "240.00", "+0.50%", "up"], ["AMZN", "220.00", "+0.90%", "up"], ["TSLA", "350.00", "−2.00%", "down"],
  ].map(([name, px, chg, dir]) => ({ name, px, chg, dir })),
  sections: [
    sec("markets", "Markets", "Indices, rates and the City",
      { h: "Sample: Equities edge higher as oil slips", dek: "Placeholder standfirst. Real editions are written from fetched sources only.",
        body: ["This is placeholder copy used to check the layout of the lead column, including the drop cap on the first paragraph and the ruled columns beneath.", "A second paragraph shows paragraph spacing. Nothing on this page is real news."], src: [S("Example Wire", "markets-lead"), S("Example Post", "markets-lead-2")] },
      [st("Sample: Small caps lag the index", "Placeholder brief on UK small and mid caps, written to test wrapping across three columns on desktop and one on a phone.", "Example Wire", "m1"),
       st("Sample: Gilt yields steady before data", "Another placeholder brief with a source shown on every story.", "Example Post", "m2"),
       st("Sample: Copper hits a two-month high", "Placeholder commodity brief.", "Example Metals", "m3"),
       st("Sample: Sterling little changed", "Placeholder currency brief.", "Example FX", "m4")],
      [st("Sample: A niche lender reports quietly", "Lesser-covered placeholder item.", "Example Trade", "mm1"),
       st("Sample: Shipping rates ease on one route", "Lesser-covered placeholder item.", "Example Freight", "mm2"),
       st("Sample: Investment trust discount narrows", "Lesser-covered placeholder item.", "Example Trusts", "mm3")]),
    sec("tech", "Tech & AI firms", "Chips, models, platforms and the companies behind them",
      { h: "Sample: Chipmaker unveils new accelerator", dek: "Placeholder standfirst for the technology lead.",
        body: ["Placeholder paragraph one for the technology lead story, testing the drop cap and column rules.", "Placeholder paragraph two. This edition is fictional."], src: [S("Example Tech", "tech-lead")] },
      [st("Sample: Open-source model release draws interest", "Placeholder brief.", "Example Tech", "t1"),
       st("Sample: Regulator opens a cloud market review", "Placeholder brief.", "Example Post", "t2"),
       st("Sample: Startup raises seed funding for robotics", "Placeholder brief.", "Example Wire", "t3")],
      [st("Sample: A maintainers' note on a popular library", "Lesser-covered placeholder item.", "Example Dev", "tm1"),
       st("Sample: Data-centre planning row in a county", "Lesser-covered placeholder item.", "Example Local", "tm2")]),
  ],
  culture: {
    london: [
      X("Sample: Photographs from the Thames", "Example Gallery, Bankside", "Free", "closes 12 Dec", "Placeholder entry for a free show closing within two weeks.", "l1", "2026-12-12"),
      X("Sample: Textiles of the Silk Road", "Example Museum, South Kensington", "£20", "closes 10 Dec", "Placeholder entry for a paid show closing soon.", "l2", "2026-12-10"),
      X("Sample: Modern Sculpture Now", "Example Gallery, Pimlico", "Free", "to 14 Mar 2027", "Placeholder entry for a free show running into the spring.", "l3", "2027-03-14"),
      X("Sample: The Art of the Poster", "Example Design Centre, Shoreditch", "£14", "to 28 Feb 2027", "Placeholder entry for a paid show.", "l4", "2027-02-28"),
      X("Sample: Drawings from the Archive", "Example Library, King's Cross", "Free", "to 31 Jan 2027", "Placeholder entry.", "l5", "2027-01-31"),
      X("Sample: Impressionists in the Capital", "Example National Collection, Trafalgar Square", "£22", "to 21 Feb 2027", "Placeholder entry.", "l6", "2027-02-21"),
      X("Sample: Brutalism at Fifty", "Example Arts Centre, Barbican", "See venue", "to 8 Jan 2027", "Placeholder entry where the price was not stated in the source.", "l7", "2027-01-08"),
    ],
    world: [
      X("Sample: Biennale of Paper Art", "Example City, Venue One", "See venue", "to 30 Jan 2027", "Placeholder notable event outside London.", "w1", "2027-01-30"),
      X("Sample: Retrospective of a Printmaker", "Example City, Venue Two", "Free", "closes 15 Dec", "Placeholder notable event outside London.", "w2", "2026-12-15"),
      X("Sample: Winter Light Festival", "Example Town", "See venue", "", "Placeholder festival entry with no end date.", "w3"),
    ],
  },
  sources: ["Example Wire", "Example Post", "Example Tech"].map((n) => ({ n, u: "https://example.com" })),
};
writeFileSync(new URL("../data/sample-edition.json", import.meta.url), JSON.stringify(ed, null, 2) + "\n");
