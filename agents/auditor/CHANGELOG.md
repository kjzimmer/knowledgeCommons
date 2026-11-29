# Auditor: change history

| Version | Date | Change | By | Approved by |
|---|---|---|---|---|
| 0.2.0 | 2026-11-29 | Instructions rewritten from the specification for readings and challenges: four checks per point, provenance per source (verified only where the text was given), challenge audits. Common prompt structure; output through `submit_audit` and `submit_challenge_audit`, validated by code (which also fails self-reinforcement for points resting on entries alone) | Claude Code (claude-opus-5-5) | Not yet approved |
| — | 2026-11-27 | Files renamed to the development standard (`model.yaml` → `config.yaml`, `history.md` → `CHANGELOG.md`, test examples moved to `tests/`); `spec.md` added from agent definitions 0.2. Model now set per kind of work checked, never the model that did the work (Opus audits Sonnet's work, Sonnet audits Opus's challenges, Haiku for mechanical checks). Instructions unchanged until stage 3 | Claude Code (claude-opus-5-5) | Not yet approved |
| 0.1.0 | 2026-10-20 | First draft from brief v0.2 | Claude Code (claude-opus-5-5) | Not yet approved |
