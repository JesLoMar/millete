# Reconcile guides with the implementation
Objective: retire completed ODD logs and reconcile the existing guides; branch: `docs/reconcile-guides`.
Delivery: local work units only; structural and source checks, then repository build checks. The archival deletions exceed the advisory 400-line budget; no pull request is in scope.

## Specs

- S1 — “si ya está terminada esa cosa de la que se ha hecho un odd,  quiero que lo borres”; verify completion against the repository and keep unresolved work.
- S2 — “si hay algo importante a saber a futuro crea un archivo en la raiz en el que anotes todo esto que veas relevante.”
- S3 — “revisa la carpeta documentation, empieza por el back y después por el front, quiero que compares que todo lo que hay escrito en esas guías sea realmente cómo funciona el código.”
- S4 — “Si no lo es, corrigelo para adaptar la guía al código, nunca al revés.”

## Tasks

- [x] T1 | S1–S2 | inline | Retired five integrated logs and created `MAINTAINER-NOTES.md`; group-goal runtime proof remains pending.
- [ ] T2 | S3–S4 | read-only mapping then inline edits | Reconcile backend guides.
- [ ] T3 | S3–S4 | read-only mapping then inline edits | Reconcile frontend guides and run final checks.

## Log

L1 — Quiero que revises toda la documentación tuya de los odds que has ido generando, si ya está terminada esa cosa de la que se ha hecho un odd,  quiero que lo borres, si hay algo importante a saber a futuro crea un archivo en la raiz en el que anotes todo esto que veas relevante. Después, revisa la carpeta documentation, empieza por el back y después por el front, quiero que compares que todo lo que hay escrito en esas guías sea realmente cómo funciona el código. Si no lo es, corrigelo para adaptar la guía al código, nunca al revés. Si tienes dudas sobre tus labores mientras ejecutas tareas puedes consultarme sin problema, las solventaré.

L2 — Baseline `ebc658d`; preserve pre-existing unstaged deletions of `REVISION` and `scripts/tests/web-session-smoke.py`. Passive documentation only; deterministic behavioral RED is not applicable.

L3 — The audit, previous guide refresh and opening positions are ancestors of the baseline. The daily close and session cleanup shipped via `ebc658d`; their matching product trees confirm integration despite stale task boxes. Group-goal reset shipped in `844c4f2`, but its log explicitly leaves user Docker proof pending and remains in place.
