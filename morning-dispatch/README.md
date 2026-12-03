# The Morning Dispatch

Self-hosted daily broadsheet: Markets, Tech & AI firms, Culture. Node 22 + TypeScript (run directly, no build step), SQLite via `node:sqlite`.

## How it works
- **Data**: index/ticker/Brent quotes come from a market-data API (Yahoo chart endpoint by default, in `src/fetchers.ts`, swap for a paid provider if you like). Headlines come from RSS feeds plus optional NewsAPI (`NEWSAPI_KEY`). London exhibitions come from IanVisits/Londonist feeds and venue pages (Time Out, Tate, V&A, National Gallery, Barbican, Design Museum).
- **Freshness**: every item stores its source URL and fetch time. News older than 48h, or undated, is rejected (`src/dates.ts`). Exhibitions are evergreen listings, so they are filtered by closing date instead.
- **LLM step** (`src/generate.ts`): ranks, de-duplicates and writes briefs from fetched items only. Stories cite item ids, so URLs cannot be invented. Code then checks that every figure appears in the cited source text and that quotes are 14 words or fewer. A failing story is dropped; a failing lead triggers one retry, then the section falls back. Index levels and changes are computed by code, never by the model.
- **Failure handling**: each section/feed fails independently, is logged (`runs` table) and the previous edition's section is kept and marked "carried over".
- **Schedule**: the server generates at 06:30 Europe/London (catches up if asleep, max 3 failed attempts a day). External crons can use `npm run generate` or `GET /api/cron` with `Authorization: Bearer $CRON_SECRET`.
- **Go deeper / find more like this**: `/api/expand` (Anthropic API, from the backend only, cached, from stored sources, falls back to stored text if the checks fail) and `/api/related` (searches the feeds).
- **Delivery**: email (`SMTP_URL`, `MAIL_TO`) and/or push via ntfy (`NTFY_TOPIC`) with the lead headlines and a link, once per edition.
- **Config**: `config/topics.yaml` holds topics, feeds, tickers, venues and the schedule.
- **Auth**: HTTP basic auth on everything but `/healthz`. The server refuses to start in production without credentials.

## Run
```
npm install
cp .env.example .env   # export these vars into your shell or host
npm run seed           # optional: fictional sample edition for the UI
BASIC_AUTH_USER=me BASIC_AUTH_PASS=pw ANTHROPIC_API_KEY=... npm start
npm run generate       # build today's edition now
npm test && npm run typecheck
npm run visual         # screenshots at 390px and 1280px into docs/
```

## Deploy (Fly.io)
```
fly launch --no-deploy && fly volumes create dispatch_data --size 1 --region lhr
fly secrets set ANTHROPIC_API_KEY=... BASIC_AUTH_USER=... BASIC_AUTH_PASS=... SMTP_URL=... MAIL_TO=...
fly deploy
```
Railway works the same with a volume at `/data`. Vercel has no persistent disk for SQLite, so use Fly or Railway.

## Known limits
- Live fetchers (feeds, venue pages, Yahoo, Anthropic) could not be exercised in the build sandbox, which blocks outbound hosts; they are covered by fixture tests only. Run `npm run generate` once with real keys and check the log. Venue page URLs and the `ANT`/`SPCX` symbols are unverified.
- Venue pages are read as text by the LLM, so a redesigned site degrades to "carried over" rather than breaking.
- Yahoo's chart endpoint is unofficial.
- Exhibitions with no stated price show "See venue" (appear under All only), rather than a guessed price.
- The prototype `index.html` was not in the repo, so the UI is rebuilt from the written spec.
- Screenshots in `docs/` use fallback fonts because the sandbox could not load Google Fonts.
