# L2: design system (first pass)

Decision 0005, accepted as provisional for the prototype (Karl, 2026-11-29): server-rendered pages, one design
system in CSS, a little progressive JavaScript. Revisit with early adopters or when live text arrives. One
responsive site, phone first, before any native app (findings F17). Shown with sample data at `/design`.

## Tokens (`app/public/style.css`, top)

| Kind | Tokens |
|---|---|
| Colour, by role, light and dark | `--bg`, `--surface`, `--ink`, `--ink-soft`, `--muted`, `--rule`, `--accent`, `--warn`, `--bad`, `--ok`, `--ai`, each with a `-soft` background where used |
| Type | `--serif` (headings), `--sans` (text), `--mono` (code); `--text-s`, `--text-xs` |
| Space | `--space-1` to `--space-5` |
| Shape | `--radius-s`, `--radius-m`, `--radius-pill` |
| Touch | `--tap` (44 px minimum touch target) |

## Components

| Component | Class | Used for |
|---|---|---|
| Badge | `.badge` + `status-*`, `level-*`, `ai`, `ok`, `warn`, `fail` | Agreement status, reading level, AI-made, held or citation only |
| Point | `.point.st-<status>` | One point of a reading: claim, badges, rationale, objection, sources, challenge, audit, endorsement |
| Source card | `.source-card` | A source with "Full text held" or "Citation only", provenance and independence |
| Reading panel | `details.reading-panel` | The reading, folded away on a phone, beside the dialog on a wide screen (`.qpage`) |
| Working draft | `.working-draft` | The banner while a working draft is open |
| Post | `.dialog .post` (`.agent`, `.reply`) | A dialog post; agents' posts are marked and labelled |
| Button | `button`, `a.button` (`.secondary`) | Every action; never a link inside a sentence (F15) |
| Empty state | `.empty-state` | What is not there yet, and why |

## Standards

### SYS-DS-001 · Tokens only

```yaml
statement: The system shall take every colour, size and space in its pages from the design tokens.
rationale: "One place to change the look; dark mode comes with the tokens. The stage 3 components follow it; older rules in style.css still use literal sizes, to move over as pages change."
parents: [P-10, P-11]
phase: now
status: proposed
```

### SYS-DS-002 · Touch targets

```yaml
statement: The system shall give every button and control a touch target of at least 44 pixels.
rationale: "Phone first (P-10). Buttons and the question page's controls meet it; navigation links and form fields do not yet."
parents: [P-10]
phase: now
status: proposed
```
