# Findings from change brief 0.1, for the next revision

Started 28 Nov 2026. Claude Code, for Karl Zimmer and the next revision of the design documents (with Claude in
the commons project). Karl's direction (2026-11-28): **keep track of everything, change nothing now, finish and test
this version, then forward all findings to be folded into the next major revision.** Each finding says what was
found, what is proposed, and its status. Nothing here is being built unless marked otherwise.

| # | Finding | Found | Status |
|---|---|---|---|
| F1 | Holon should always answer; gaps become scout tasks | Stage 1 testing | Proposal written; pending second review |
| F2 | Alert on errors when they happen, not only on schedule | Stage 1 testing | Proposed |
| F3 | An independent watchdog outside the commons | Stage 1 testing | Proposed, with options |
| F4 | Steward or reviewer: which link you're signed in with is easy to miss | Stage 1 testing | Proposed |
| F5 | The first scheduled monitor run was not seen on deploy day | Stage 1 testing | To investigate |
| F6 | Who holds the commons' provider accounts and keys | Setting up keys | For a decision when the commons becomes its own entity |
| F7 | Alert email runs on AA's domain and a shared Resend account | Setting up keys | Temporary, by Karl's choice |
| F8 | Short key lifetimes make the expiry warning fire often | Setting up keys | Note |
| F9 | Decision records and requirements are not shown on the site | Stage 1 review | Proposed |
| F10 | Events must not be lost when the app stops; how events scale | Review of decision 0006 | Decision 0006 revised and accepted (2026-11-28) |
| F11 | A rule for discoveries that should stop a version | Review of decision 0006 | Adopted as a working rule |
| F12 | Small corrections made while building stage 2 | Stage 2 build | Done; listed for the record |
| F13 | The monitor checks only that R2 is configured, not that it answers; R2 token expiry is not tracked | Setting up R2 | Proposed |
| F14 | After a deploy, the Operations page shows the last run of the old code's checks | Stage 2 testing | Proposed |
| F15 | The export download and the steward page are hard to find | Stage 2 testing | Proposed; for the design-system pass |
| F16 | Which machine access the commons allows, and what goes through the API | Review of decision 0005 | For a decision before the site is public |
| F17 | One responsive site, phone and desktop, before any native app | Review of decision 0005 | Agreed direction; revisit with early adopters |
| F18 | The scout comes after Q6's first reading, not before | Stage 3 build | Order changed within the stage; continue |
| F19 | New questions agents propose are created but not started | Stage 3 build | Built this way; rule for the next revision |
| F20 | A failed audit gets one automatic revision, then waits for a person | Stage 3 build | Built this way; rule for the next revision |
| F21 | Agents can only check text the commons holds as text; acquired PDFs need text extraction | Stage 3 build | For the scout (next in stage 3) |
| F22 | Test-harness runs from a local copy are not in the app's call log | Stage 3 build | Proposed |

## F12 · Corrections made while building stage 2

None of these changes what the version delivers (F11: continue).

- **Decision 0010's field name.** It named an artifact's stored file `file:`, but `file` is already the artifact
  record's own path in the loader. Renamed `storedFile: { key, bytes, sha256, contentType }`, and the decision's
  text updated to match.
- **Record mode changes.** The brief makes switching to `keep` a steward action. The mode is a deployment setting
  (`RECORD_MODE` on Railway), so the app cannot know which steward changed it; it records each change it sees at
  start-up as "set in the deployment settings". Proposal for the next revision: a steward control in the app that
  records who switched, with the variable as a fallback.
- **The export is open to every invitee**, not stewards only: P-01 (a complete copy always available), and it
  excludes everything private. Worth confirming in the next revision, together with how the export is offered once
  the site is public (a heavy download on demand may need a cached copy).
- **Waiting events hold back their subject.** An event whose type has no handler yet (for example "question
  created" before the curator exists) waits, and holds back later events on the same subject (SYS-EVT-006). Correct
  for now; the next revision may want an explicit "parked" state for events no handler will ever take.

## F1 · Holon should always answer; gaps become scout tasks

Asked "Who is Elinor Ostrom?", Holon said the biography was missing instead of answering. Karl's direction:
Holon answers every question from its own training where the commons falls short (labelled), and the sources it
relied on become scout tasks. Full proposal and seven questions for a second review:
`docs/reviews/2026-11-27-holon-gaps-to-scout.md`. Proposed requirements CAP-ASK-007 to 009, CAP-GRW-015 to 017
(marked "pending second review").

## F2 · Alert on errors when they happen

**Found.** The monitor runs active checks on a schedule (every six hours): it queries the database, sends each
model a one-line request, reads the key's recorded expiry, reads our job and call tables. It reads no logs, ours or
any provider's. A failure during use (say, a revoked key on a real question) can go unnoticed for up to six hours.

**Proposed.** Catch errors where they occur and alert at once, through the same de-duplication as the monitor:

- every model call: authentication errors (401/403) alert immediately; rate limits (429) and provider errors (5xx)
  alert when repeated past a threshold;
- every scheduled job that fails;
- every recorded cost: alert when a budget share crosses 80% and 100%;
- a failed alert email cannot itself be emailed, so it is recorded on the Operations page.

Keep the scheduled checks as the safety net for what produces no error: a broken key while nobody is asking, a key
about to expire, a stopped scheduler. With error alerts in place, the schedule could drop to once a day.

**Later, optional:** a short AI summary of the error in each alert (Haiku, about $0.001 an alert). Diagnosis and
proposed fixes belong to the improvement agent (agent definitions 0.2, 6.6), which proposes and never acts.

## F3 · An independent watchdog

**Found.** Nothing inside the app can report that the app itself is down, or that its scheduler has stopped.

**Karl's proposal (2026-11-28):** a watchdog timer, a separate service the commons must reset regularly; if it
isn't reset in time, a human operations lead is notified. Keep outside services to a minimum: build it ourselves or
use a third party.

**Assessment.** A watchdog ("dead man's switch" or heartbeat) is the right pattern and enough for now, and better
than a plain uptime check, provided the heartbeat is sent by the monitor's scheduled job *after its core checks
pass*. Then a missed heartbeat means one of: the app is down, the scheduler has stopped, or a core check is failing.
An uptime check only sees whether a page answers.

What matters most is that the watchdog does **not** run where the commons runs. A watchdog on the same Railway
project fails with it (same outage, same account, same billing problem), so building it as another Railway service
would not give independence.

| Option | Independent of Railway | New outside service | Work | Notes |
|---|---|---|---|---|
| **A. A Cloudflare Worker with a cron trigger** | Yes | No: Cloudflare is coming anyway for R2 | Small: ~50 lines; stores the last heartbeat, checks it every few minutes, emails through Resend | Ours, in this repository, forkable. Recommended |
| B. Healthchecks.io (hosted) | Yes | Yes | None: create a check, the commons pings its URL | Open source, so it can be self-hosted later; free tier enough |
| C. Another hosted service (Better Stack, Cronitor, UptimeRobot heartbeat) | Yes | Yes | None | Closed source |
| D. A watchdog service on Railway | **No** | No | Small | Not independent; not recommended |

**Recommendation: A**, since it adds no new provider once R2 is on Cloudflare and keeps the watchdog's code in the
commons' own repository. B is the fallback if a zero-code option is preferred. Either way the watchdog alerts by
email; a second channel (an SMS or a second address) is worth considering, because Resend could be the thing that
failed. Who the "operations lead" is today: Karl.

Also available at no cost: Railway's own email notifications for failed deploys and crashed services (account
settings), worth turning on now since it changes nothing in the commons.

## F4 · Steward or reviewer

**Found.** "Run the checks now" did not appear on `/operations`: Karl was signed in with a reviewer link (likely
through the AA site), not his steward link. The only sign is "· Sessions" in the header.

**Proposed.** Show the role plainly in the header ("Karl Zimmer · steward"), and on steward-only controls show a
note to reviewers ("Stewards can run the checks from here"). Keep links somewhere safe: the 2026-10-23 links are in
`claudeSites/review-links-2026-10-23.txt`, outside the repository, which says to delete it once the links are sent.
Invitations and joining (stage 5) replace these links for participants.

## F5 · The first scheduled monitor run

**Found.** On deploy day (2026-11-27) Karl saw no scheduled run on `/operations`; on 2026-11-28 the page showed one
three hours earlier. The scheduler is meant to run the monitor about 30 seconds after the app starts, then every six
hours.

**To investigate** (when convenient; no change now): the Operations history (trigger "schedule") and the app's
start-up log line `[scheduler] started` for 2026-11-27. Possible causes: the page was opened before the first run
finished; or a restart, or an overlap of the old and new deployments, delayed it. If the first run is not reliable,
F2 and F3 cover the risk.

## F6 · Who holds the commons' provider accounts and keys

Today the Anthropic key is the commons' own key, linked to Karl's user, in the Default workspace of an organization
not owned by the commons. Once the app is operational: link the key to a **service account**, in a **dedicated
workspace** with its own spend limit, in an **organization the commons owns** with at least two admins. The same
question applies to Resend, Railway, Cloudflare and GitHub. A governance matter (people only: keys, money, D27);
to become a decision record when the commons becomes its own entity.

## F7 · Alert email on AA's domain

Alerts are sent through Karl's existing Resend account (shared with other projects), with a sending-only key
restricted to `abundancearchitecture.world`. Karl's choice for prototyping and demos (2026-11-27). Undo when the
commons settles: an AA subdomain or the commons' own domain, ideally in a Resend account of the commons' own; then
change `RESEND_API_KEY` and `MONITOR_ALERT_FROM` (no code change).

## F8 · Key lifetimes

The Anthropic key expires 30 days after creation, and the monitor warns from 14 days before expiry, so it starts
failing the check after about 16 days and the key needs renewing monthly. A 90-day key would cut the churn. Every
renewal: update `ANTHROPIC_API_KEY` and `ANTHROPIC_KEY_EXPIRES` together.

## F9 · Decisions and requirements on the site

**Found.** Karl looked for decisions 0006 and 0007 (2026-11-28). They exist only in the repository (`decisions/`),
as do the requirements and principles; the site shows neither. SRF-PUB-002 already asks for the principles to be
shown.

**Proposed.** Pages for the decision records (list with status and recommendation; each record rendered) and for
the requirements (principles, each area, the traceability summary), linked from the footer, so stewards can read
and decide without the repository, and so the commons' design is as transparent as its content (P-02).

## F10 · Events: nothing lost when the app stops, and scale

**Found** (Karl's review of decision 0006, 2026-11-28). Karl's reading: parts of the app communicate by events; a
recipient acts on a message, which can lead to further events; the process breaks if the app loses track of events
created but not delivered or not acted on, and there was no stated mechanism to record events, recipients and
results. His two questions: can an event still be lost if the app stops, and does this scale to many people at
once?

**Answers.**
- The draft implied but did not state the rules that prevent loss. Four are needed: the event is saved in the
  same transaction as the change; the worker claims events with a lease and retries, marking an event failed and
  alerting after repeated failures; handlers are safe to run twice; waiting is stored as data, not as timers in
  memory. Plus: events about one subject are handled in order. Remaining gaps (losing the database itself; the
  worker stopping entirely; a repeated model call after a stop; outside callers, none yet) are named, with what
  covers each.
- Scale: the queue is not the limit (Postgres handles thousands of events a second); the AI calls are. Path:
  the worker as its own service or several copies (claims with `FOR UPDATE SKIP LOCKED`), then priorities and
  concurrency limits, then archiving, then a broker only if Postgres becomes the bottleneck. Live text is a
  separate delivery path (server-sent events with `LISTEN/NOTIFY`).

**Done.** Decision 0006 revised to state all of this (still proposed; Karl decides). It changes how stage 2 builds
the event table and worker, not what this version delivers, so it did not stop the version (F11).

**For the next revision.** Fold the four rules into the app design's architecture section (app design 0.1,
section 3) and an L2 standard (`requirements/20-system/data-model.md` or a new `events.md`), so they bind every
future handler, not only this record.

## F11 · When a discovery should stop the version

**Karl's rule (2026-11-28):** if a discovery is significant enough that it no longer makes sense to continue
implementing this version, decide so, record the decision, and stop. Otherwise record the finding and continue.

**How it is applied.** Each finding gets a line in this log. A finding stops the version when continuing would
build on something now known to be wrong, so that the work would have to be redone: a principle that fails, a
data model that cannot hold what the loop needs, a decision that reverses. Then: record it here and in
`CHANGELOG.md` as a Decision, update `docs/STATUS.md`, and stop for Karl. A finding that refines or adds to the
design (most findings) is recorded and the version continues. Claude Code proposes which kind a finding is; Karl
decides.

**Assessment of F1 to F10 against this rule:** none stops the version. F10 changes how the event table and worker
are built in stage 2, and decision 0006 now says so; F1 changes Holon's behaviour, which is stage 8's work and
waits for its second review; the rest are additions or later work.

## F13 · Checking the object store, and its token's expiry

**Found** (setting up R2, 2026-11-28; bucket `living-systems-knowledge-commons`, a bucket-scoped token with Object
Read & Write). The monitor's object-store check only looks at whether the four `R2_*` variables are set. A wrong
key, a deleted bucket or an expired token would show as ok until an export or a file read fails. And an R2 token
can be given an expiry that nothing tracks, unlike the Anthropic key (`ANTHROPIC_KEY_EXPIRES`).

**Proposed.** The check writes, reads and deletes a small test object (`ops/monitor-check.txt`), so it fails when
the store does not answer; and an optional `R2_TOKEN_EXPIRES` checked like the Anthropic key's expiry. More
generally (with F6): one list of every key the commons depends on, with its expiry, checked by the monitor.

## F14 · Checks after a deploy

**Found** (stage 2 testing, 2026-11-28). After the stage 2 deploy, the new checks (event queue, object store) were
not on `/operations`: the page shows the latest stored run, and the scheduler does not run the monitor at start-up
when its last run is less than six hours old, so the latest run was made by the previous version's code.

**Proposed.** Run the monitor once at start-up when the code has changed since its last run (store the commit,
`RAILWAY_GIT_COMMIT_SHA`, with each run), and show on the page which code version made the results shown. That also
makes every deploy end with a full check, alerting if the new version broke something.

## F15 · Finding the export and the steward view

**Found** (stage 2 testing, 2026-11-28). Karl could not find "download the export now" on `/operations`: it is a
few words at the end of a paragraph, below the events table. The steward view (`/steward`) is linked from nowhere
but the Operations page text.

**Proposed** (for the design-system first pass, decision 0005): actions as buttons, not inline links; a "Steward"
link in the header for stewards (with F4's plain role label); the export offered as a button on Operations and in
the footer, since a complete copy is meant to be easy to take (P-01).

## F16 · Machine access: scraping and the API

**Karl's question (2026-11-29):** should the site's front-end technology keep agents from scanning and scraping
it, so that the commons controls what agents see and the API is the way machines use the commons?

**Assessment** (agreed with Karl). The goal of making the API the main way machines use the commons is sound. The
means is not: front-end technology does not stop scraping (agents drive real browsers), and pages that are hard for
machines are hard for assistive technology (P-10). Three kinds of thing need different rules:

- **Knowledge** (readings, artifacts, entries): meant to spread (P-01, P-02); reading it costs almost nothing; the
  full export already offers all of it.
- **AI work** (asking Holon, make mode): costs money; metered through the keyed API and fair-use limits.
- **Private data** (emails, private sessions): behind sign-in, never shown.

**For the next revision:** a decision record on machine access before the site goes public: robots rules (today
everything is disallowed and `noindex`), rate limits for anonymous reading, terms of use for automated access, a
documented read API (and perhaps an `llms.txt`) as the preferred path for agents, and how AI work stays metered.

## F17 · One responsive site, before any native app

**Karl's question (2026-11-29):** make the site work well on desktop and on phones, or focus the website on
desktop and build a separate mobile app?

**Assessment** (agreed with Karl). One responsive site: phone-first for participants (reading, dialog, endorsing),
wide layouts for stewards (the reading beside the thread, operations, review). A separate native app would double
the work, make the commons depend on app stores (against its independence, as with AI providers), and change P-10.
An installable web app (home-screen icon, notifications) covers most of what an app would add. Revisit with early
adopters; a native app stays possible if a real need appears (offline use, device features).

## F18 · The scout after Q6's first reading

**Found** (stage 3 build, 2026-11-29). The brief puts seed acquisition before the first readings. Q6 draws on two
works: Lawrence, Janzwood and Homer-Dixon (2022), with no open licence stated, and Morin and Kern (1999), a book in
copyright. The scout would record both as citation only, so Q6's first reading would be the same either way.
Running Q6 first tests the loop sooner; the scout then answers the reading's "missing" notes, its other job.
Karl's order (answers C) asks for one seed question end to end first, which this keeps. **Continue** (F11).

## F19 · New questions proposed by agents

**Found.** The brief: new questions from the curator's extraction or the challenger "enter as questions with their
origin" (CAP-QR-032), and every new question gets a first reading (CAP-QR-010). Together they would let each reading
start more readings without limit: a cost with no ceiling but the budget shares.

**Built.** Proposed questions are created with their origin (`mined` or `challenge`) and shown in the list, but a
steward starts each first reading. **For the next revision:** a rule for when proposed questions start on their own
(for example within a per-day number, or once a person or a second agent confirms they are worth the cost).

## F20 · Failed audits and automatic revision

**Found.** The brief: a failed check leads the curator to revise (CAP-QR-015), and every revision goes through the
challenger and the auditor again. With thin material, a reading may never pass, and the loop would repeat.

**Built.** One automatic revision after a failed audit (`MAX_AUTO_REVISIONS = 1`); after that the failed checks stay
visible on the reading and nothing more runs until a person or new material prompts it. **For the next revision:**
the rule itself (how many, and whether a failure on thin material should prompt the scout instead of the curator).

## F21 · Checking against stored files

**Found.** The auditor can verify provenance only against text it is given. The commons' repository texts are
Markdown; files the scout stores in R2 will often be PDFs, and the app has no PDF text extraction yet.

**Proposed** (with the scout): store a text version beside each acquired file (from the publisher's HTML or a PDF
text extraction), with its source and method recorded, and give agents that text. Until then, provenance for
acquired PDFs is at best "abstract or metadata only".

## F22 · Harness costs in the call log

**Found.** `npm run harness` runs from a local copy with the production key (`railway run`), where the database is
unreachable, so its model calls are recorded in `agents/<name>/tested-on.yaml` but not in the app's call log or on
the Costs page ($0.23 for the first runs on 2026-11-29).

**Proposed.** Run harnesses on the server (a steward button on an agent's page, as a job) so every call is logged in
one place (P-02); or have the local harness post its usage to the app.

## F23 · Q6's automatic revision failed on a validator crash

**Found** (2026-11-29, Q6, by the read-only browser check). The first pass ran end to end: drafted (6 points, 4
missing, 2 new questions), challenged (6 cases), audited (3 of 6 points failed), and a revision was requested. The
revision event then failed with `(o.points ?? []).entries is not a function`: the curator sent `points` as something
other than a list (most likely the list written as a JSON string, which models sometimes do with large nested tool
input). The validator noticed ("There are no points") but crashed on the next line, so the agent was never told and
given its second try; the worker retried the event, paying for one call each time.

**Fixed** (a bug in what was built, not a design change): the runner reads a list or object sent as a JSON string as
what it holds, and any validator crash becomes a problem the agent is told about (`safeValidate` in
`app/src/agents/run.ts`); test added to T-AGT-002. **For the next revision:** whether a handler that fails for a
code reason should stop retrying at once instead of paying for each retry (decision 0006 retries everything alike).
