# =========================================================================
# STAGE 1: BUILD (Compile the React application using Node.js and pnpm)
# =========================================================================
FROM node:26.13.1-alpine3.24@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS builder
WORKDIR /app

# Install pnpm globally (exact version required)
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install --global pnpm@12.23.0

# Copy dependency definition files first (Leverages Docker layer caching)
COPY package.json pnpm-lock.yaml* ./

# Install dependencies freezing the lockfile
RUN pnpm install --frozen-lockfile

# Copy the remaining frontend source code
COPY . .

# Environment variables for the Vite build process
ARG VITE_API_URL
ARG VITE_APP_VERSION

ENV VITE_API_URL=${VITE_API_URL:-/api/v1}
ENV VITE_APP_VERSION=${VITE_APP_VERSION:-0.0.1}

# Build the application (Vite outputs static files to /app/dist)
RUN pnpm run build

# =========================================================================
# STAGE 2: RUNTIME (Secure Rootless Nginx Server for Production)
# =========================================================================
FROM nginx:1.30.8-alpine3.24@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3

# Require the Alpine security fixes for OpenSSL, libxml2, and zlib.
RUN apk add --no-cache \
    'libcrypto3>=3.5.10-r0' \
    'libssl3>=3.5.10-r0' \
    'libxml2>=2.13.9-r5' \
    'zlib>=1.4-r0'

# Create a non-root user with an explicit ID for security
RUN addgroup -g 1001 -S millete-group && \
    adduser -S millete-user -u 1001 -G millete-group

# Copy your optimized, rootless-ready Nginx configuration
COPY nginx.conf /etc/nginx/nginx.conf

# Copy the compiled static files from the build stage
COPY --from=builder --chown=millete-user:millete-group /app/dist /usr/share/nginx/html

# Ensure proper permissions on temporary directories used by unprivileged Nginx
RUN chown -R millete-user:millete-group /usr/share/nginx/html /var/cache/nginx /var/log/nginx /etc/nginx && \
    touch /tmp/nginx.pid && \
    chown millete-user:millete-group /tmp/nginx.pid && \
    mkdir -p /tmp/client_body /tmp/fastcgi_temp /tmp/proxy_temp /tmp/scgi_temp /tmp/uwsgi_temp && \
    chown -R millete-user:millete-group /tmp

# Switch to the secure unprivileged user
USER millete-user

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
