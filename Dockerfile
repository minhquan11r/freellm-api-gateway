# Build custom FreeLLM API Gateway overlay on top of upstream runtime image.
FROM ghcr.io/tashfeenahmed/freellmapi:latest

LABEL org.opencontainers.image.title="freellm-api-gateway" \
      org.opencontainers.image.description="Self-hosted multi-provider LLM API gateway with key rotation, fallback routing, RBAC, and zero-trust conditional RAG." \
      org.opencontainers.image.authors="Duong Minh Quan <112812954+minhquan11r@users.noreply.github.com>" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app/server
RUN npm install --no-audit --no-fund pg

# Overlay custom Express server modules (RBAC, user-scoped conversations, conditional RAG)
COPY custom-server/app.js /app/server/dist/app.js
COPY custom-server/routes/admin.js /app/server/dist/routes/admin.js
COPY custom-server/routes/auth.js /app/server/dist/routes/auth.js
COPY custom-server/routes/conversations.js /app/server/dist/routes/conversations.js
COPY custom-server/services/auth.js /app/server/dist/services/auth.js
COPY custom-server/middleware/auth-policy.js /app/server/dist/middleware/auth-policy.js
COPY custom-server/middleware/requireAuth.js /app/server/dist/middleware/requireAuth.js
COPY custom-server/middleware/conditionalRag.js /app/server/dist/middleware/conditionalRag.js

# Overlay custom user-management dashboard assets
COPY custom-assets/favicon.svg /app/client/dist/favicon.svg
COPY custom-assets/users.html /app/client/dist/users.html
COPY custom-assets/users.js /app/client/dist/assets/users.js

WORKDIR /app
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/ping').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
