# Daily asset close and V5 consolidation
Objective: store one market price per asset and session date; branch: `feat/web-session-cleanup`; delivery: single local merge into `v0.2.0`.
Verification: provider fixtures, isolated PostgreSQL/Flyway, offline Maven, pnpm and Node checks.

## Specs

- S1. “quiero eliminar todas menos close” and “tampoco me interesan la columna volume así que eliminala también” — store one price, with date, observation time, quality and source as metadata.
- S2. “ver el precio de cierre a una hora concreta” and “guarda una muestra intradía como sustituto, el adjusted_close es para no dejar precios vacios y haya algo de donde tirar.” — prefer a confirmed close over adjusted close and the last usable intraday sample; never make a price available before its observation or replace a better price with a fallback.
- S3. “quiero que fusiones en la migración V5 las que estén por arriba, V6, V7...” — consolidate draft migrations, preserve V1–V4 and their checksums, and verify V4 upgrades. No deployed database beyond V4 per L2. Do not apply to the user's database.
- S4. “Para los precios, el cierre real tendrá prioridad. Si no está disponible, usaremos el cierre ajustado o una muestra intradía, pero guardaremos un solo valor de precio. Estoy comprobando cómo distingue cada proveedor esos casos para que un dato provisional no sobrescriba un cierre real.” — reproduce verbatim in the price documentation after verification.
- S5. “mergees en la rama v0.2.0 esta rama que has decidido crear” — merge locally only after verification and applicable gates. No push.

## Tasks

- [x] T1 (S1–S2) — inline; daily price providers, persistence, API and offline seed compatibility; Risk: items 1 and 3; `b6dbae2`.
- [x] T2 (S3) — inline; consolidate V5, validate fresh install and upgrade from V4; Risk: item 1; `b6dbae2`.
- [ ] T3 (S4–S5) — inline; exact documentation, verification and local merge.

## Log

L1 — Ahora he visto que en la columna asset_prices tengo: open high low y close, quiero eliminar todas menos close, solo me interesa el precio de cierre de un activo cada día, tampoco me interesan la columna volume así que eliminala también. Después de esto, comprueba en el código que la optención de precios de activos ya sean criptos, etf o cualquiera se obtenga de esa forma : ver el precio de cierre a una hora concreta. Cuando tengas esto comprobado, quiero que fusiones en la migración V5 las que estén por arriba, V6, V7... Porque¿ Porque esta será la migración definitiva de esta versión.

L2 — Todas las bases son descartables puesto que no hay en producción ninguna base de datos con v5, termina en v4. Sobre lo de los precios, guarda una muestra intradía como sustituto, el adjusted_close es para no dejar precios vacios y haya algo de donde tirar.

L3 — Perfecto, cuando termines añades esto: Para los precios, el cierre real tendrá prioridad. Si no está disponible, usaremos el cierre ajustado o una muestra intradía, pero guardaremos un solo valor de precio. Estoy comprobando cómo distingue cada proveedor esos casos para que un dato provisional no sobrescriba un cierre real. tal como lo has dicho.

L4 — Ah y por ultimo, quiero que una vez termines esto, mergees en la rama v0.2.0 esta rama que has decidido crear

L5 — Baseline `9d49c78`. Observed three RED fixture cases against the prior providers: multiple crypto samples, missing adjusted-close fallback and use of exchange opening timestamp for the daily close.

L6 — `mvn -o clean package` passed five provider tests, including no backdating when the historic close time is unknown and unchanged FX behavior; `pnpm type-check`, `pnpm build`, and `node --check scripts/market-data/lib/seed-builder.mjs` passed.

L7 — Isolated fresh Flyway run and independent V4 upgrade smoke modes passed locally. The populated V4 upgrade preserved prior history checksums, users and active/revoked sessions. The bundled 33,327 seed values imported twice without duplicates. The persisted price priority test executed the production upsert SQL on PostgreSQL and verified the API cannot expose the selected close before its timestamp. No external market API calls or user database changes were needed.

L8 — The requested paragraph is present verbatim in `scripts/market-data/README.md`. The feature exceeds the advisory line forecast because it changes vendor parsing, storage, the API, and verification together. The requested delivery is a single local merge, not a PR.

L9 — Independent verification confirmed S1, S3 and S4 and reproduced an S2 blocker: HTTP 422 from the optional Yahoo `1h` lookup discarded a valid daily price. Reproduced RED in `DailyPriceVerifierTest`, isolated the optional failure without changing the primary request, and observed all eight Maven tests pass. The expanded populated-V4 SQL/API probe passed, including digest preservation after all six rejected operations. Focused independent recheck pending.

L10 — The focused independent recheck cleared S2. Retained the verifier's regression that a primary Yahoo request failure still propagates, and reran `mvn -o package` with nine passing tests. Work unit `b6dbae2`; the local merge is not yet executed.
