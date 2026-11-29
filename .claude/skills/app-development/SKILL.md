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

Ports: `npm run dev` / `dev:local` on 5174, `test:preview` on 5175.
Bump `extension/manifest.json` version for every extension change and put it in the
commit subject, e.g. `(extension 1.4.1)`.
