# 0005: UX framework and design system

- **Status:** accepted as provisional, for the prototype
- **Date:** 2026-11-27 (drafted); 2026-11-29 (accepted as provisional)
- **Drafted by:** Claude Code (claude-opus-5-5), change brief 0.1, stage 1
- **Decision:** option A, provisionally. Accepted by Karl Zimmer, 2026-11-29: we don't yet know enough about how the
  functionality will play out to settle the design question, so the prototype keeps the cheapest approach to
  change later (no front-end framework, one design system in CSS). **Revisit when Karl has a group of early adopters,
  or when live text arrives, whichever comes first.** The stage 3 design pass is a quick look for Karl, not a
  sign-off.

**From Karl's review (2026-11-29; findings F16, F17):**
- *Using the front-end technology to keep agents from scraping the site* was considered and set aside. Scraping is
  controlled by access (sign-in, rate limits, robots rules, terms), not by how pages are built. Pages that are hard
  for machines are also hard for assistive technology (P-10), and the commons' knowledge is meant to spread (P-01,
  P-02). Which machine access the commons allows, and which goes through the API, is its own question (F16).
- *A desktop website plus a separate mobile app* was considered and set aside for now. It would mean two codebases,
  dependence on app stores, and work against P-10 (phone first). The plan is one responsive site: phone-first for
  reading and dialog, wide layouts for stewards; an installable web app before any native app; revisit with early
  adopters (F17).

## Question

How are the commons' pages built and styled, so every surface shares one look and works first on a phone?

## Context

Change brief 0.1 (section 12) asks for a first-pass design system: one set of type, colour, spacing and components
for every surface, phone first, and **not Abundance Architecture's look**. The demo already has one stylesheet
(`app/public/style.css`) with colour tokens as CSS custom properties for light and dark schemes, a serif and sans
pairing, and components such as cards, badges, tables and notices. The question page in this slice needs: a reading
that collapses on a phone and sits beside the thread on a wide screen; points with status, level and provenance
badges; endorsement buttons; posts with replies; collapsed extractions; source cards.

## Options

| Option | For | Against |
|---|---|---|
| **A. Server-rendered HTML, one hand-written design system in CSS** (tokens, components), with small progressive JavaScript for interaction | Matches the stack (0002); fast and light on phones; works without JavaScript for reading; no dependency; tokens make the look easy to change in one place | Components are written by hand; consistency depends on discipline (the L2 design-system file and a review check help) |
| B. A utility CSS framework (e.g. Tailwind) | Fast to build with; consistent spacing | A build step; class-heavy markup; the look tends toward the framework's defaults |
| C. A component framework (React plus a component library) | Rich components ready-made | Decision 0002 recommends against a front-end framework; heavier pages |

## Recommendation

**A.** In stage 3, before the question page is built:

1. Move the tokens into their own file (`app/public/tokens.css`): type scale, colour (light and dark), spacing,
   radius, with names by role (ink, surface, accent, warn, bad, ok, ai) rather than by colour.
2. Document each component with its states in `requirements/20-system/design-system/` (L2), starting with the
   ones the question page needs: point, level badge, provenance summary, endorsement control, post, source card,
   collapsible panel.
3. A distinct look of the commons' own: Karl to review a first pass before it spreads to every page.

## Consequences

- The question page is the first page built on the documented components; other pages move over as they change.
- SRF-PUB-008 (no sideways scrolling at 360 px) and SRF-PUB-009 (one design system) are checked by hand until
  there is a pipeline.

## Traces to

P-10, P-11.
