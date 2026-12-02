# Daily market seed and script corrections
Objective: correct audited scripts and deliver a daily seed for fresh installations, directly on `v0.2.0`.
Delivery: local only; Node built-in tests, Bash syntax, disposable verification where available. No branch, live provider, production database or publication is authorized.

## Specs

- S1 — “quiero que corrijas los scripts”; address the reviewed generator, initialization, and restoration defects without executing a real restoration.
- S2 — “en seed-builder.mjs:117–126 (scripts/market-data/lib/seed-builder.mjs#L117)  quiero que se use lo que mejor funcione para la lógica de mi backend”; prefer real close, adjusted close, then a truthful fallback; do not make a price visible before it exists.
- S3 — “para los generadores cripto y de divisas, quiero que compruebes si queda algún activo sin datos”; report missing assets and FX pairs, without replacing valid outputs on a fatal incomplete run.
- S4 — “algo para ir actualizando el seed fácilmente cada día con los datos del día anterior para que el usuario que lo descargue nuevo solo tenga que sincronizar los datos de 1 día.”
- S5 — “Importación automática”; import crypto and FX on fresh Docker installations after migrations, not on existing databases.
- S6 — “deja de crear ramas, trabaja sobre la v0.2.0”.

## Tasks

- [x] T1 | S2–S3 | inline | Market date, timestamp, quality and missing-data checks; focused RED→GREEN and independent recheck passed.
- [ ] T2 | S4–S5 | inline after read-only install map | Actual clean bootstrap and ordinary existing DB no-op verified; late review reported a restore/import overlap not covered by the probes.
- [ ] T3 | S1 | inline | Staged restore and app password update independently verified; late review found that selecting the PostgreSQL admin as the app role would also change its password.

## Log

L1 — Vale pues quiero que corrijas los scripts, en seed-builder.mjs:117–126 (scripts/market-data/lib/seed-builder.mjs#L117)  quiero que se use lo que mejor funcione para la lógica de mi backend y para los generadores cripto y de divisas, quiero que compruebes si queda algún activo sin datos. También quiero algo para ir actualizando el seed fácilmente cada día con los datos del día anterior para que el usuario que lo descargue nuevo solo tenga que sincronizar los datos de 1 día.

L2 — Baseline `fefcab4`. Preserve the five pre-existing unstaged deletions. The bundled crypto seed contains 33,327 rows for 50/50 assets; all last timestamps are `2026-11-04` (`price_date` is one day earlier). FX has 886 rows for 4/4 pairs, with last timestamps on `2026-11-06` or `2026-11-07`. No current series is entirely missing.

L3 — The user selected “Importación automática”. Only new Docker installations are in scope for import; existing databases stay unchanged. Local generation and distributing the resulting files are separate. Do not query providers or publish generated data without separate permission.

L4 — Five offline Node tests passed after observing four pre-fix behavioral failures and the missing updater entry point. Shell fixtures passed for old database skip, failed import retaining the marker, successful import, safe role creation, and failed/valid restore flow. Docker Compose config parsed with the example env file and no env resolution. Independent isolated PostgreSQL verification is still pending.

L5 — Independent PostgreSQL restore retained original OID and data on three failures; successful swap kept the old DB nameable and the app able to read restored rows. Independent tests found four blockers: existing-role password, unfinished Gate candle, missing weekday FX/duplicate limit, and wrong Compose credential binding. Applied one correction batch. Eight Node tests, both shell fixtures, and sentinel Compose credential check passed. A day of new data can still involve one day of intentional backend overlap. Independent recheck pending.

L6 — Independent recheck passed all blockers. Actual SCRAM accepted the new password on the same role and rejected the old one; the fresh-DB bootstrap imported 50 assets, 33,327 prices and 886 rates. The unmarked database's state was unchanged. Offline Maven package and frontend type check/build passed (Vite bundle warning). No live provider backfill, publishing, branch or commit. Risk: item 1 (database identity swap); items 2, 4 and 5 apply to credentials, lock and deployment respectively.

L7 — Native high-risk review was consented for the staged script-only candidate, excluding the existing deletions. The four bound reviewer calls did not dispatch; exact status reoffered the same slots and one grouped retry also did not dispatch. No review result or approval exists. Preserve the staged candidate and unrelated edits pending the user's disposition.

L8 — The user agreed not to wait for the additional review. A late risk result then reported that `DATABASE_USER=postgres` can change the administrative password during initialization and that the seed's check-by-name can race with a concurrent restore. Both code paths are visible in source but were not exercised in the independent run. The same bound STATUS still requested reviewer artifacts; no native verdict or correction authority was issued. Leave both findings open and do not recommend deployment of this candidate yet.

L9 — A late readability result also reported silent password rotation on an init rerun, whitespace-strict backup selection, and shell assertions that do not fail where intended. These are unadjudicated findings, not an accepted native verdict or an authorized correction plan.

L10 — Further late results reported automatic superuser replay of seed files, inability to recover when the original database is already absent, possible compatibility problems for SQL dumps with explicit ownership, and inconsistent FX holiday exclusion/retry. These remain review leads, not a native verdict. No deployment or source edit was undertaken.

L11 — User: “Haz las correcciones de los nuevos hallazgos”; later explicitly authorized abandonment: “Sí, autorizo”. The provider confirmed the previous review was quarantined without approval. The staged tree was identical before and after the operation. Resume T1–T3 on `v0.2.0`; exclude existing deletions.

L12 — Follow-up RED observed: explicit holidays still appeared in FX SQL and administrator provisioning was accepted. Applied ISO dates from structured Intl parts, bounded redacted diagnostics, reproducible SQL timestamps, named price quality, holiday filtering and retry metadata, and corrected FX reporting. Removed the admin credential from the importer; rechecked the fresh marker and imported in the same session. Init rejects privileged roles and avoids password rotation unless requested. Restore validates gzip, streams it with pipefail into staging, supports missing original and explicit-ownership archives, and retains any original. Strengthened shell assertions. Eight Node tests, both shell fixtures, and Compose config passed. Fresh independent database probes pending.
