# Web session cleanup
Objective: simplify web session storage without weakening revocation; branch: `v0.2.0`; delivery: ask-on-risk, forecast under 400 authored lines.
Verification: isolated PostgreSQL, Maven backend checks, and pnpm frontend checks.

## Specs

- S1. “elimina todas las referencias al uso de telegram en el código” — remove stale runtime references; preserve immutable Flyway history and historical records.
- S2. “manteniendo la funcionalidad actual de revocar sesiones no caducadas antes de tiempo” — retain live session IDs, active state, and existing revocation behavior.
- S3. “haz que el jwt dure 2 días en vez de 12h si esto no supone mucho lío” — align default JWT and browser-cookie lifetime at 48 hours.
- S4. “reduce en lo posible las columnas de esta tabla eliminando lo no necesario” — remove redundant `channel` and unused `modified_at` in a new migration. “Si hay que tocar lo de channel en el front para que no sea necesario enviar "WEB" (ya que no hay otra forma xd) adelante.” — omit `channel` from the session-list response and frontend type.

## Tasks

- [ ] T1 (S1, S2, S4) — inline; remove obsolete runtime paths and reduce stored columns; omit `channel` in the session-list API; verify with isolated PostgreSQL and frontend/backend checks. Risk: items 1, 2 and 3.
- [ ] T2 (S3) — inline; align JWT and cookie lifetime; verify emitted token and cookie. Risk: item 2.

## Log

L1 — Vale pues elimina todas las referencias al uso de telegram en el código pero manteniendo la funcionalidad actual de revocar sesiones no caducadas antes de tiempo. Por otro lado, haz que el jwt dure 2 días en vez de 12h si esto no supone mucho lío y reduce en lo posible las columnas de esta tabla eliminando lo no necesario.

L2 — Baseline `026cc41`; the pre-existing untracked V6 premium-column migration is out of this feature's edit scope. Runtime deployment and migration of the user's database are out of scope.

L3 — RED: isolated V5 had six session columns; configured JWT and cookie were both 12 hours. GREEN: V7 reduced the table to four columns and preserved both seeded session rows with identical retained values. Used `mvn -o "-Dmaven.test.skip=true" package`, `pnpm type-check`, and `pnpm build` successfully.

L4 — The isolated HTTP smoke test passed with Flyway V7, actual 48-hour token and cookie, session listing, single and bulk revocation, password change, logout, and account deactivation. Initial harness attempts used an unsupported assistant-disabled startup and an overly strict health readiness check; the final test uses the default app configuration in a network-isolated container and does not invoke assistant endpoints. Independent verification pending.

L5 — Si hay que tocar lo de channel en el front para que no sea necesario enviar "WEB" (ya que no hay otra forma xd) adelante.

L6 — Independent baseline-versus-candidate verification passed the original S1–S4, including preservation of active and inactive legacy sessions, expiry and cookie policy, and unchanged data after rejected requests. The original API expectation is superseded by L5. RED for L5: the isolated HTTP assertion that `channel` is absent failed against the previous JAR.

L7 — GREEN for L5: backend package, frontend type check and build, and the isolated HTTP smoke test passed; the session response contains exactly `id`, `active`, and `createdAt`, and the revocation cases still pass.
