---
name: app-development
description: How to build and change market-view in the owner's house style and architecture. Use for any feature, fix, refactor or review in this repository (viewer, collector, extension, worker, docs, commits). Points to the shared app-development skill in the private skills repo and adds this repo's specifics.
---

# App development (market-view)

The canonical skill lives in the private repo
https://github.com/digvijay-gavas/skills (`app-development/`). This file only
points to it and lists what is specific to market-view.

## Load the shared skill first

Read these from the local clone (sibling of this repo):

- `../skills/app-development/SKILL.md`
- `../skills/app-development/references/architecture.md`
- `../skills/app-development/references/conventions.md`
- `../skills/app-development/references/arc-template.md` (only when writing an ARC)
- `../skills/app-development/references/protecting-live-calls.md` (price relay, PC access)

If `../skills` is missing, clone it next to this repo
(`git clone https://github.com/digvijay-gavas/skills.git ../skills`); if it exists,
`git -C ../skills pull` when the content looks stale. If cloning fails (private repo,
no credentials), tell the user instead of guessing the conventions.

## How market-view maps onto the architecture

| Piece | Here |
| --- | --- |
| Static viewer | `index.html` + `src/` (`app.js` shell; pure modules `model.js`, `xirr.js`, `progressive.js`, `charts.js`, ...) |
| Store | Google Drive `market-data` (Market store v1) and `market-view-data` |
| Shared cache / status | `_market-view-dashboard-cache.json`, `_market-view-collector-status.json` |
| Edge relay | `worker/price-proxy.js` (live prices: Yahoo, then Groww) |
| Local collector | `automation/` (`cli.mjs`, `worker.mjs`, `admin.mjs` on 127.0.0.1, `vault.mjs`) |
| Extension | `extension/` (Groww holdings, P&L lots, BM weights; bridge on 127.0.0.1:5186) |
| Decisions | `docs/ARC-0001.md` (progressive collector), `docs/ARC-0002.md` (extension lane) |

Ports: `npm run dev` / `dev:local` on 5174, `test:preview` on 5175 (the app's preview
tool moves `dev:local` to 5175 when 5174 is busy). `dev:local` reloads everything from
Drive on each page load, so allow up to a minute before the tabs fill.
Bump `extension/manifest.json` version for every extension change and put it in the
commit subject, e.g. `(extension 1.4.1)`.

## Market-view specifics learned the hard way

- **Deploy:** every push to `main` publishes. Confirm with
  `https://digvijay-gavas.github.io/market-view/version.json` (`commit` = pushed HEAD).
- **Collector-built files** in `market-view-data`: `_market-view-history.json` (daily
  value ÷ invested, XIRR, plus Nifty 50 closes from Yahoo `^NSEI`) and
  `_market-view-trends.json` (per-holding closes with 200 DMA). Both are rebuilt after
  the 20:00 daily capture; `node automation/cli.mjs history` rebuilds them by hand.
- **Admin API from a script:** read `%LOCALAPPDATA%\MarketViewCollector\admin-instance.json`
  (port, key), POST `/api/session` with `X-Admin-Key` and `Origin`, then send the
  cookie plus `X-Collector-Admin: 1` and `Origin` on every call. Useful actions:
  `start`, `pause`, `capture-extension` (manual capture, also fetches P&L older than
  12 h), `capture-bm`, `open-account-chrome`.
- **Script runner:** `node automation/cli.mjs script <account> <url> <file>` after
  enabling it (`/api/script` op `enable`, minutes); it only runs while that account's
  Chrome profile is open (`open-account-chrome`). Switch it off afterwards.
- **P&L timing:** positions are captured once a day (20:00 IST). Groww's P&L export
  runs to the previous day, so a trade's lots reach XIRR at the second evening capture
  after it; `coverFrom` in the account's P&L status marks the catch-up. The viewer also
  reads the separate Market app's captures, which can show buys the collector has not
  seen yet.
- **Google login:** if Drive access stops (`GOOGLE_LOGIN_REQUIRED`), the OAuth app is
  probably in Testing (7-day refresh tokens); the owner reconnects on the admin page.
- **Never:** approve Groww's "Authorize SmallCase" consent, enter PINs/passwords, or
  click order/buy/sell controls, including from the script runner.
