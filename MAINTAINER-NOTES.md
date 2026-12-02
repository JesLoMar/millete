# Notas de mantenimiento de Millete

Estas notas conservan decisiones y verificaciones que conviene recordar al retomar el código. Los contratos de cada módulo están en [`documentation/back`](documentation/back) y [`documentation/front`](documentation/front).

## Sesiones y migraciones

- El JWT y su cookie duran 48 horas por defecto. Un JWT sin caducar no basta: el filtro comprueba que la sesión siga activa. `user_sessions` conserva `id`, `user_id`, `active` y `created_at`; la lista del perfil solo devuelve `id`, `active` y `createdAt`.
- Al consolidar las migraciones, V4 era la última versión aplicada en producción. V5 se verificó tanto en una base nueva como sobre una V4 poblada, con sesiones activas y revocadas. Esa decisión no permite reescribir una V5 que ya se haya aplicado en otro entorno.

## Inversiones

- Los precios del catálogo guardan un solo valor por activo y día de mercado. El cierre real tiene prioridad sobre el ajustado y la muestra intradía. Si falla la consulta intradía opcional de Yahoo, se conserva el cierre diario válido; un fallo de la consulta diaria principal sí se propaga. No se debe exponer un precio antes de su marca temporal.
- Un activo propio puede registrarse sin posición inicial. Si se indica una, activo, precio y posición se guardan en la misma transacción bajo el bloqueo de la cartera. La posición inicial no genera actividad ni altera el efectivo. Commit de referencia: `119c187`.

## Comprobaciones al retomar

- Los retiros de una meta grupal toman el bloqueo del miembro activo antes de consultar el saldo. Las pruebas con repositorios simulados no prueban el bloqueo real de PostgreSQL; esa integración quedó aplazada. Para el borrado de movimientos de una meta, la prueba del usuario en su Docker sigue pendiente en [`odd/tasks/group-goal-reset.md`](odd/tasks/group-goal-reset.md).
- El limitador de inicio de sesión usa el proxy de confianza configurado. Un CIDR inválido en `MILLETE_TRUSTED_PROXIES` puede impedir que arranque la aplicación; validar esa configuración antes de desplegar.
- Las recurrencias se evalúan según la fecha local de cada usuario; las series finitas recuperan las ocurrencias pendientes sin sobrepasar sus límites. Referencia: `4bfdb9a`.
