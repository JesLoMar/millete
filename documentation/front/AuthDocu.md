# Autenticación

El cliente mantiene la identidad autenticada en memoria. La sesión la gestiona una cookie HTTP-only del servidor; no se guarda ningún JWT en almacenamiento web.

## Arranque y sesión

[`AuthContext.tsx`](../../frontend/src/features/auth/context/AuthContext.tsx) comprueba primero que `GET /health` devuelve `204` y luego consulta `GET /auth/me/topnav`. Si falla la primera consulta, marca el servidor como no disponible; si la segunda devuelve `401`, limpia la sesión. Otros fallos de la consulta de sesión se distinguen de un `401`. `retryAuth` repite la comprobación. `sessionCache` conserva datos de presentación en `sessionStorage`, no credenciales ([`sessionCache.ts`](../../frontend/src/shared/utils/sessionCache.ts)).

El cliente Axios usa `withCredentials: true`; no añade un encabezado Bearer ([`axiosClient.ts`](../../frontend/src/shared/api/axiosClient.ts)). Un 401 de rutas no-auth puede emitir `auth:logout`; los errores de autenticación y solicitudes que lo omiten siguen rutas específicas.

## Login y registro

La página [`page.tsx`](../../frontend/src/features/auth/pages/page.tsx) ofrece login y registro. Los esquemas de [`auth.schema.ts`](../../frontend/src/features/auth/schemas/auth.schema.ts) validan contraseña y campos. Tras enviar credenciales, el contexto reutiliza la respuesta del login si contiene `sessionId`; de lo contrario consulta `GET /auth/me/topnav`. `handlePostAuthSuccess` y `sanitizeRedirect` resuelven el destino posterior al login.

[`auth.service.ts`](../../frontend/src/features/auth/services/auth.service.ts) envía `POST /auth/login` y `POST /auth/register`; las comprobaciones y el logout pertenecen al contexto de autenticación.

## Cierre

`logout` limpia usuario, sesión y caché de React Query, y solicita `POST /auth/logout`. Llamadas concurrentes esperan la misma operación de logout. No hay persistencia de credenciales local.

## Validación y secuencias

`auth.schema.ts`: contraseña requiere al menos ocho caracteres; login exige `identifier` no vacío; registro exige username o email y valida formato de email solo si se proporciona. `AuthForm` selecciona esquema y campos para login/registro; campos se deshabilitan durante la mutación.

| Acción | Flujo |
|---|---|
| Login | `POST /auth/login` con `{identifier,password}`; `handlePostAuthSuccess` actualiza contexto y resuelve ruta interna mediante destino previo o parámetro redirect sanitizado. Error muestra mensaje API/fallback. |
| Registro | `POST /auth/register` con username/email/password y la zona horaria del navegador. La cuenta se crea con EUR como moneda local. Después se inicia sesión con el nombre de usuario o el correo; si falla el inicio automático, se informa y se permite continuar manualmente. |
| Rehidratación | `GET /health` y, si responde `204`, `GET /auth/me/topnav`, cada una con timeout de 6 s. El `401` de la segunda significa que no hay sesión autenticada. |
| Logout | Limpieza inmediata local, incremento de auth epoch, vaciado de React Query y `POST /auth/logout` con timeout corto; fallo de red no impide limpiar UI. |

`username`, `email` y `sessionId` se aceptan como campos opcionales o nulos. El nombre visible usa `username`, la parte local del email o, en su defecto, `Usuario`. `isAuthenticated` se deriva de que haya usuario en memoria.
