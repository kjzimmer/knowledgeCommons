# CLAUDE.md: the knowledge commons

*Read this file at the start of every session, then `docs/STATUS.md` ("Resume here" first).*

## What this is

A **concept demo** of an independent knowledge commons on living, complex adaptive systems (including human
societies) and what helps them flourish. Its purpose right now is to show the idea to potential collaborators and
test for buy-in, so build lean and label everything that isn't real. The commons' name is undecided: keep the
`[COMMONS NAME]` placeholder everywhere.

- **The definition** (what the commons is, its rules): `README.md` (draft 0.2, not adopted). It is the source of
  truth for the commons' principles.
- **Holon** is the commons' AI agent. It answers under the *state-of-knowledge standard*: sources, where they
  agree or conflict, agreement status with its reason, strongest objection, what we don't know.
- **Abundance Architecture (AA)** started and funds the commons but has **no privileged access**: it uses only the
  public interface (`/api/v1`), identified by its site key, like any other site.
- The commons is meant to become its own entity. This repo is **public**: never commit secrets or private material.

Owner: Karl Zimmer. The briefs this was built from live in the AA repo:
`abundanceArchitecture/docs/wip/knowledge-commons/` (build brief v0.2, definition v0.2, seed list, open questions)
with AA's side of the status in `abundanceArchitecture/docs/wip/knowledge-commons.md`.

## Layout

See `STRUCTURE.md`. In short: content as plain files (`map/`, `artifacts/`, `entries/`, `questions/`,
`agents/`, `growth/`, `permissions/`, `demo/` for labelled sample data), requirements and decisions
(`requirements/`, `decisions/`, `tests/acceptance.yaml`), the web app in `app/` (Express 5 + TypeScript,
server-rendered pages), and `prisma/` for the database. **Plain files are the canonical record of knowledge;
operational and dialog data live in the database with full exports** (decision 0007, interim: how the whole
commons is kept is an open question in `docs/STATUS.md`).

**Change brief 0.1** (the question loop) is the current work: `docs/incoming/changeBrief_v0_1/` with Karl's
answers, built in stages with his go-ahead at each. Its development standard is `requirements/00-standard.md`:
requirements in EARS form with parents and tests; every agent has `agents/<name>/spec.md`, `config.yaml`,
`CHANGELOG.md`, and `instructions.md` and `tests/` once it runs. When the brief and the design documents disagree,
the design documents win; when they disagree with each other or with what is built, stop and ask.

| Code | What it does |
|---|---|
| `app/src/content/load.ts` | Reads and validates every content file; `npm run content:check` runs it |
| `app/src/content/search.ts` | BM25 full-text search (no vector store, by design) |
| `app/src/holon/provider.ts` | Provider interface: agent code never names a provider |
| `app/src/holon/anthropic.ts` | Anthropic provider (prompt caching, `fallbacks: "default"` refusal fallback) |
| `app/src/holon/holon.ts` | Holon ask mode: system prompt (instructions + layer-1 map + entry index), tools, loop, sessions |
| `app/src/holon/usage.ts` | Cost per call from `config/prices.yaml`, call log, fair-use limits |
| `app/src/ops/scheduler.ts` | In-process job runner; every run recorded in `JobRun` (decision 0006) |
| `app/src/ops/monitor.ts` | The monitor's checks and email alerts (Resend); results in `MonitorRun`, shown on `/operations` |
| `app/src/ops/budget.ts` | Budget shares from `growth/budget.yaml` and month-to-date spend per share |
| `app/src/ops/events.ts` | Events and the worker (decision 0006): `emit()` inside the causing transaction; leases, retries, per-subject order; handlers must be safe to run twice |
| `app/src/ops/record-mode.ts` | `RECORD_MODE` (sandbox by default), the sandbox flag, the wipe |
| `app/src/ops/export.ts` | The full export (tar.gz + manifest), nightly to R2 and at `/export.tar.gz` |
| `app/src/ops/storage.ts`, `artifact-files.ts` | R2 through the S3 interface; who may read an artifact's file (rights) |
| `app/src/loop/format.ts` | Plain-text shapes of the question record (reading Markdown, provenance summary) |
| `app/src/agents/run.ts`, `schemas.ts` | One agent call: published instructions + map, material as `<data>`, output through one tool, validated by code (sources from the material only; "verified" only where text was given) |
| `app/src/loop/material.ts`, `steps.ts` | What an agent is given for a question; the curator, challenger and auditor steps (shared with the harness) |
| `app/src/loop/handlers.ts` | The loop on events: reading requested → drafted → challenged → audited (→ one automatic revision); seeding on the allowance |
| `app/src/site/pages/question.ts`, `design.ts` | The question page components; `/design` shows them with sample data |
| `app/src/scripts/check-trace.ts` | Traceability check; writes `requirements/traceability.md` |
| `app/src/scripts/readings-pull.ts` | Writes recorded readings from an export to `questions/<id>/reading.md` for a person to commit |
| `app/src/routes/pages.ts` | Reviewer pages, `POST /ask`, `POST /operations/run` (steward) |
| `app/src/routes/api.ts` | Public interface `/api/v1` (site keys) |
| `app/src/site/pages/*.ts` | One file per group of pages |
| `app/public/` | `style.css`, `ask.js` |

## Commands

```
npm run content:check                     # validate all content files (run before committing content)
npm run trace:check                       # requirements traceability (run after editing requirements/, tests/acceptance.yaml, agents/*/spec.md)
npm test                                  # automated acceptance tests (Node's test runner; no database needed)
npm run readings:pull -- --file export.tar.gz   # or --url …/export.tar.gz with COMMONS_LINK_TOKEN set
npm run harness -- curator|challenger|auditor [--case id] [--dry] [--show]   # an agent's test set; costs money unless --dry
npm run verify:site -- [--url base] [--out dir] [--pages /a,/b]   # Playwright: pages at 360 px and 1280 px, read-only
# needs COMMONS_LINK_TOKEN (Karl's steward link token, from claudeSites/review-links-2026-10-23.txt; never print it,
# send it only to the commons site). Never press anything that changes data, and never ask Holon, unless Karl says so.
# with the production key, from PowerShell (the Railway CLI is linked there, not in Git Bash):
#   railway run --service livingSystems -- npm run harness -- auditor
npm run typecheck
npm run dev                               # needs .env (see .env.example); port 3100
npm run review:link -- --name "X" --email x@y.z [--steward]
npm run ask -- "question"                 # ask Holon from the command line
```
With production variables (from this folder; the Railway CLI is linked to project `knowledgeCommons`):
`railway run --service livingSystems npm run review:link -- …` and, for a CLI Holon test without the
internal-only database: `railway run --service livingSystems -- bash -c 'DATABASE_URL= npm run ask -- "…"'`.

## Deploy

- Railway project **knowledgeCommons**: service **`livingSystems`** (production environment) deploys branch
  **`feat/concept-demo`**, plus a Postgres service. Address: https://livingsystems-production.up.railway.app
  (invite-only, noindex).
- `railway.toml`: nixpacks, `npm run build` (prisma generate + tsc), start runs `prisma migrate deploy` first.
- Variables: `ANTHROPIC_API_KEY`, `DATABASE_URL`, `REVIEW_LINK_SECRET`, `PUBLIC_BASE_URL`, `SITE_KEYS`
  (`Abundance Architecture=<key>`), `NODE_ENV=production`. For the monitor: `ANTHROPIC_KEY_EXPIRES`
  (YYYY-MM-DD, set with each new key), `RESEND_API_KEY`, `MONITOR_ALERT_TO` (Karl's address; never in the repo),
  optional `MONITOR_ALERT_FROM`. Record mode: `RECORD_MODE` (`sandbox` unless `keep`; switching is a steward
  action and a Governance entry). Object store (decision 0010): `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
  `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (optional `R2_ENDPOINT` for another S3-compatible store). Optional: `ANTHROPIC_WORKSPACE_ID`, `HOLON_MODEL`, `DAILY_SPEND_CEILING_USD`,
  `COMMONS_REPO`, `COMMONS_BRANCH`, `SCHEDULER=off`. Karl sets keys and secrets himself.
- Never print secrets. To copy a value between services, read it into a shell variable and pass it on.
- AA staging (`draft.abundancearchitecture.world`) holds `COMMONS_URL` and `COMMONS_SITE_KEY` (the same key as in
  `SITE_KEYS`).

## Rules for content

- Every AI-drafted item records its contributor (see `contributors.yaml`) and its **basis**:
  `checked-against-text` or `model-knowledge` (not checked). `review: unreviewed` until a person reviews it.
- **Never store a copyrighted work's full text without recorded permission.** Full text only for own work, open
  licence, public domain, or permission granted. When unsure, rights status `not-held`.
- **Never invent quotations.** Quote only text actually read; otherwise paraphrase and say so.
- Abundance Architecture's thesis is content (with objections and status), never the commons' conclusion.
- Sample data lives in `demo/` and every page that uses it says so.
- YAML gotcha: quote values that contain `: ` or ` #`. Run `npm run content:check` after editing content.

## Working conventions (carried over from the AA project)

- Feature branches; never push to `main` directly. Commit messages end with the Co-Authored-By line.
- Prisma: `provider = "prisma-client-js"`; never `db push`. Generate migration SQL with
  `prisma migrate diff --from-empty|--from-migrations … --script` + `migrate deploy` (migrate dev is not
  interactive here). Local Node is 20.12 (Railway runs newer): keep dependencies Node-20 compatible.
- Railway skips devDependencies with `NODE_ENV=production`, so build tools are in `dependencies`.
- Karl decides quickly when given a clear recommendation with trade-offs; he adds documentation incrementally.
  He wants changes staged before production (see the open question on access in `docs/STATUS.md`).
- At the end of each working session that changes something, update `docs/STATUS.md` (the working log) and
  `STATE.md` and `CHANGELOG.md` (the commons' public face, written for outsiders).
- Pushing `feat/concept-demo` deploys the draft site; commit and push only when Karl says so.
- Findings made while building or testing a version go to `docs/reviews/findings-<version>.md`, not into the code.
  If a finding means continuing would build on something now known to be wrong, propose stopping the version
  (record it, then wait for Karl); otherwise record it and continue.
