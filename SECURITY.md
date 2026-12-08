# Security Policy

## Report a vulnerability

Email [contact@millete.online](mailto:contact@millete.online) to report security issues privately. **Do not open a public issue or post sensitive details publicly.**

Include the affected version or commit, the deployment setup, a description of the issue, reproducible steps, and the potential impact. Use test data and redact credentials, session cookies, financial records, and other personal information. We aim to acknowledge reports within 24 hours; this is not a deadline for a fix. We coordinate disclosure privately and can credit reporters who want to be acknowledged.

## Supported versions

Security fixes target the current `0.2.x` release line. Versions before `0.2.0` are not supported. Use the latest available release in the supported line.

## Authentication and access control

- **Sessions.** The backend signs JWTs with a symmetric key and sends them in the `__Host-ms_token` cookie by default. The cookie uses `Secure`, `HttpOnly`, `SameSite=Strict`, and `Path=/`. The default lifetime is 48 hours. The frontend does not store the JWT in `sessionStorage` or `localStorage`; it uses `sessionStorage` for display data and the session ID. The backend checks that the session is still active when authenticating protected requests, so revoking a session blocks subsequent authenticated requests.
- **Passwords and login limits.** Passwords are hashed with BCrypt. Five failed login attempts trigger a 15-minute account lockout. Separately, the login endpoint limits requests to 20 per minute per IP address in a bounded in-memory map. This limit is per backend instance, not shared across replicas. Forwarded client addresses are trusted only through proxies explicitly configured with `MILLETE_TRUSTED_PROXIES`.
- **Authorization.** The API requires authentication except for registration, login, the public health endpoint, and `OPTIONS` requests. Resource access must be checked against the authenticated user or, for shared goals, the applicable group membership and role. A resource ID supplied by the client is not proof of ownership.
- **Browser protections.** The Docker deployment serves the frontend and API on the same origin. Spring Security's CSRF protection is disabled; the default `SameSite=Strict` cookie limits cross-site credential use but is not a substitute for reviewing CSRF risk when changing the deployment or cookie settings. Keep the frontend and API on the same origin and restrict credentialed CORS to known origins via `CORS_ALLOWED_ORIGINS`.

See the [backend configuration](backend/src/main/resources/application.yml) and [API security rules](backend/src/main/java/com/puntomartinez/millete/shared/infrastructure/config/SecurityConfig.java) for the current defaults.

## Deploy and operate Millete securely

| Area | What to verify |
| --- | --- |
| HTTPS | The bundled Nginx configuration listens on HTTP. For access beyond local development, terminate TLS at a trusted reverse proxy and keep the `Secure` cookie enabled. Configure HSTS at the TLS edge if appropriate for your domain; the bundled Nginx configuration does not set it. |
| Ports | Docker Compose publishes the frontend on port `3000` by default and the backend on port `8080`. Restrict access to those ports so clients cannot bypass the TLS proxy. PostgreSQL is not published to the host by the default Compose configuration. |
| Browser headers | The bundled Nginx configuration adds `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` on the frontend page route. Its Content Security Policy is **report-only**, not enforced. Check headers on the deployed site; they can vary by route and proxy. |
| Secrets | Replace the example database passwords and `JWT_SECRET` before deploying. For `JWT_SECRET`, use a unique, cryptographically random value of at least 32 bytes. Keep `.env` out of version control and restrict who can read it. Do not rely on the bundled development signing key. The current backend does not use a Jasypt-encrypted `application-prod.yml`; the example `JASYPT_ENCRYPTOR_PASSWORD` setting does not encrypt your secrets. |
| Containers and updates | The frontend and backend images run as non-root users. Do not assume the same for every service. Rebuild and scan the images you actually deploy. An application version or a pinned base image digest is not evidence that the image is free of known vulnerabilities. See the [installation guide](README.md#manage-your-installation) for rebuild commands. |
| Backups | The default backup service writes gzip-compressed SQL files to `backups/` and is configured for a daily backup during the 02:00 hour and seven-day retention. Compression is not encryption. Restrict access to the files, keep a separate protected copy, and verify that backups can be restored. See [Back up and restore your data](README.md#back-up-and-restore-your-data). |
| Optional AI | The assistant is off by default. When enabled with a hosted model, text submitted to the assistant can be sent to that provider. Review the provider's data handling practices and do not submit information you do not want to share. See [AI setup](README.md#enable-the-optional-ai-assistant). |

The [Compose configuration](docker-compose.yml) and [Nginx configuration](frontend/nginx.conf) are the sources for the deployment defaults above.

## Account deactivation and incidents

Account deactivation anonymizes the account, revokes its sessions, and removes its preferences. It is not a promise to erase all associated records or data already present in backups.

If you suspect a security incident, restrict access to the affected deployment and preserve relevant logs without exposing secrets or personal data. Rotate affected credentials and revoke affected sessions as appropriate. Rebuild and deploy patched images rather than restarting containers that still use the old images. Check that the deployed version is running before restoring normal access.
