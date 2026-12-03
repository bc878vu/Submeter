# Sub-Meter Electricity Billing — Future Fashion Pvt Ltd, Lahore

Static web app (no build step, no npm) for managing sub-meter electricity
billing: customers, WAPDA + generator records, dynamic monthly bills,
payments, reports, backup/restore. All amounts in PKR.

## Files

| File | Purpose |
|---|---|
| `index.html` | App shell: dashboard, customers, WAPDA, generator, bills, reports, bill preview modal |
| `styles.css` | Responsive professional theme + A4 print stylesheet (`@page A4`) |
| `app.js` | All logic: billing maths, CRUD, Supabase sync, bill view/print, reports |
| `export-utils.js` | CSV export / JSON backup / restore — **loaded lazily on first use only** |
| `config.js` | Supabase URL + anon key (empty placeholders — fill in to enable cloud sync) |
| `manifest.json` | PWA manifest (name, icons, theme) — makes the app installable |
| `sw.js` | Service worker: caches the app shell for offline use (cache `submeter-v1`) |
| `icons/icon-192.png`, `icons/icon-512.png` | App icons (192/512 PNG); `icons/icon-512-maskable.png` is the maskable icon — PNGs live in the local working copy; they are **not in the repo yet** (binary upload is blocked — see below) |
| `icons/icon.svg`, `icons/icon-maskable.svg` | SVG versions of the same mark — these are what the live manifest references today (Chromium accepts an SVG with `sizes: any` for the install check) |
| `vercel.json` | Security headers only; no serverless functions (`api/` count = 0) |

## Setup

1. Deploy the folder as a static site (Vercel or any static host).
2. In Supabase, create the project and run the project SQL (tables:
   `customers`, `wapda_records`, `generator_records`, `bills`, `payments` —
   supplied separately).
3. Put the Supabase URL + anon key in `config.js`.
   Until then the app shows a **"Supabase not connected yet"** banner and
   works fully on local browser storage (localStorage) — it never crashes.

## How billing works (dynamic bill)

1. Enter a partial-period reading (e.g. meter installed 19 Nov, read 30 Nov:
   0 → 127.2 units over 12 days).
2. The app projects to the full month: daily average × days in month
   (10.6 × 30 = **318.0 units**).
3. Units are split by generator-hours share of the month's total hours
   (125.6 / 720 = 17.44% → **55.47 generator units**, **262.53 WAPDA units**).
4. Each part is priced at its own rate; previous balances carry forward;
   bill numbers are unique per month (`FF-YYYYMM-###`, e.g. `FF-202611-001`).
5. The printed bill is presented as the **full month's bill** — it never
   mentions the reading-period day count, period dates, or how it was
   calculated. Previous / Current readings are shown as plain meter readings.

### Verified maths (November 2026, Mr Amir, meter 021633368)

| Item | Value |
|---|---|
| Daily average | 127.2 / 12 = 10.6 / day |
| Full-month units | 10.6 × 30 = 318.0 |
| Generator units | 318 × 17.44% = 55.47 × Rs 120.02 = Rs 6,657.91 |
| WAPDA units | 262.53 × Rs 50 = Rs 13,126.33 |
| Electricity charges | Rs 19,784.24 |
| Blended rate | Rs 62.21 / unit |

Amounts are computed from the **unrounded** split (262.5267 × 50 =
13,126.33, not 13,126.50) and rounded only for display. Verified by
`node /tmp/submeter-maths-test.js` — 29/29 assertions pass (see handoff).

Generator cost/unit = total diesel cost ÷ kWh (Nov: 5,559,504 ÷ 46,323 =
Rs 120.02). A manual combined-rate override can be set per bill.

## Features

- **Dashboard** — customers, current-month units, total cost, bills
  generated, pending/paid bills + amounts, generator hours.
- **Customers** — name, company/department, contact, unique sub-meter no.,
  install date, address, per-customer custom rate.
- **WAPDA records** — prev/curr reading, rate, install + reading dates;
  auto units, cost, daily average, next-month estimate; actual vs estimated.
- **Generator records** — one per month (shared building generator): hours,
  kWh, fuel litres, diesel cost, auto cost/unit.
- **Bills** — dynamic projection form (existing or new customer inline),
  live calculation preview, edit/view/print, unique bill numbers, readings +
  balances carried forward, estimated bills, payment recording (partial /
  full), full history.
- **Bill print/PDF** — single-page A4 professional bill (header, billing
  month, bill no., customer, meter no., issue date, status; generator hours,
  generator units, cost per generator unit, WAPDA units, WAPDA cost, total
  units, electricity charges, other charges, previous balance, amount paid,
  TOTAL PAYABLE). Print via `@page A4` stylesheet; **Download PDF** produces
  a real `.pdf` via jsPDF with the same line items.
- **Reports** — customer-wise bills, monthly consumption, WAPDA cost,
  generator cost, payment history, outstanding bills, monthly cost
  comparison; **Export CSV** (opens in Excel).
- **Backup / Restore** — full data as JSON download / upload.

## Performance

- **Fast initial load:** only ~85 KB of first-party code
  (`index.html` 13.9 KB + `styles.css` 8.1 KB + `app.js` 62 KB +
  `config.js` 0.5 KB). No framework, no images, no webfonts.
- **Deferred scripts:** Supabase client, `config.js` and `app.js` are all
  `defer`red (in that order) — first paint is the dashboard shell, never
  blocked on the CDN.
- **Lazy jsPDF (~356 KB):** not loaded on initial load at all; fetched from
  cdnjs only the first time a PDF is requested, then cached. Print works
  without it (browser "Save as PDF").
- **Lazy export code:** `export-utils.js` (CSV/backup/restore, 2 KB) loads
  only on the first Backup / Restore / CSV click.
- **Efficient Supabase access:** one parallel `Promise.all` fetch at boot
  with explicit column lists (no `select("*")`, no N+1 per-customer
  queries); every screen renders from the single in-memory snapshot.
  Saves are debounced (300 ms) and upsert **only the table that changed**;
  deletes go out as single-row deletes.
- **No render jank:** every list renders with a single `innerHTML` batch
  write (no per-row DOM appends); long tables use
  `content-visibility: auto` so off-screen rows skip layout/paint.
- **Measured (this VM, 3 Dec 2026):** local files served in 1–7 ms each;
  Supabase CDN client 223 KB in ~0.68 s, jsPDF CDN 356 KB in ~0.65 s
  (both deferred/lazy, so neither blocks first paint). No live-browser
  timing was possible from this build worker — verify in a real browser
  after deploy.

## Install on a phone (PWA)

- The app is installable: `manifest.json` + `sw.js` (service worker) +
  an in-app **Install App** button in the header (appears in Chrome on
  Android when the browser offers installation).
- Android / Chrome: open the site → tap **Install App** in the header,
  or Chrome menu → **Install app** / **Add to Home screen**. The installed
  app opens full-screen (standalone), with its own icon.
- iPhone / Safari: Share → **Add to Home Screen** (iOS has no install
  prompt button).
- Offline + cache: the service worker caches only the app shell
  (HTML/CSS/JS/manifest/icons). Supabase API traffic is never cached and
  `config.js` is network-first, so wiring in the Supabase URL/key later
  always takes effect. Bump `CACHE_VERSION` in `sw.js` whenever the shell
  changes so old caches are dropped.
- PNG icons pending: the 192/512 PNG icons are generated locally
  (`icons/icon-192.png`, `icons/icon-512.png`,
  `icons/icon-512-maskable.png`) but could **not** be pushed — the
  `push-files` tool rejects non-UTF-8 files, the MCP has no binary
  upload, and the legacy `custom.github` credential used by the tree
  script returns 401 Bad credentials. Until the PNGs land, the manifest
  references the SVG icons (install prompt works in Chromium); add the
  PNG entries back to `manifest.json`, the PNG paths to the `SHELL` list
  in `sw.js`, and the `apple-touch-icon` link in `index.html` when they
  are uploaded.
- Sessions/data: in local mode all data lives in `localStorage`
  (`submeter_billing_v1`) and survives reloads and reinstalls of the
  browser cache; in cloud mode the same data syncs to Supabase. Clearing
  the browser's site data removes local-only data — use **Backup (JSON)**
  before clearing anything.

## Notes / limits

- Real customer/bill data is **not** hardcoded as demo data; the app starts
  empty until data is entered or Supabase is seeded.
- If Supabase tables are missing, cloud sync fails soft: banner shows,
  local storage keeps working, sync retries on the next save.
- PDF/print output needs a real-browser check after deploy (not verifiable
  from this build worker).
