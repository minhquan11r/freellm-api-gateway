# freellm-api-gateway

Self-hosted multi-provider LLM API gateway overlay built on top of `ghcr.io/tashfeenahmed/freellmapi:latest`. Provides unified OpenAI, Anthropic, Gemini, and Ollama-compatible endpoints with multi-key rotation, priority/fallback routing, cooldown probing, multi-user RBAC, and zero-trust conditional RAG.

## Architecture

```mermaid
flowchart TD
    Client["Client Apps / SDKs / Dashboard"] --> Edge["Express Gateway (:3001)"]
    Edge --> HostGuard["DNS Rebinding Guard & Helmet CSP"]
    HostGuard --> Surface{"Request Surface"}

    Surface -->|"/api/*"| DashAuth["Dashboard Session Auth (Bearer / Cookie)"]
    DashAuth --> RBAC["Default-Deny RBAC Whitelist (Admin vs User)"]
    RBAC --> AdminAPI["Admin Users / Keys / Routing / Backups"]
    RBAC --> UserAPI["User-Scoped Playground Conversations"]

    Surface -->|"/v1/* /v1beta/* /mcp"| RateLimit["Per-IP Proxy Rate Limiter"]
    RateLimit --> ZeroTrust{"Zero-Trust RAG Middleware"}

    ZeroTrust -->|"External IP or CORP_KEY"| ExtThrottle["External Key RPM Limiter"]
    ExtThrottle --> Router

    ZeroTrust -->|"Internal IP + docs:/sdk:"| SdkLookup["Context7 API -> SearXNG Fallback"]
    ZeroTrust -->|"Internal IP + search:/web:"| WebSearch["SearXNG Live Search"]
    ZeroTrust -->|"Internal IP + Trigger Match"| RagCache{"In-Memory LRU Cache (30m TTL)"}

    RagCache -->|"Hit"| Inject["Inject Clamped Context (<= 2800 chars)"]
    RagCache -->|"Miss"| EmbedCB{"Embedding 429 Circuit Breaker"}
    EmbedCB -->|"Closed"| VectorDB["Gemini Embedding -> pgvector Cosine Top-K"]
    EmbedCB -->|"Open / Error"| FtsDB["PostgreSQL Full-Text Search Fallback"]
    VectorDB --> Inject
    FtsDB --> Inject
    SdkLookup --> Inject
    WebSearch --> Inject
    Inject --> Router

    Router["Routing Engine (Priority / Bandit Scoring)"] --> KeyPool["Encrypted Multi-Key Pool (SQLite)"]
    KeyPool --> QuotaCheck{"RPM / RPD / TPM / Budget / Cooldown Check"}
    QuotaCheck -->|"Key Available"| Dispatch["Dispatch Upstream Provider"]
    QuotaCheck -->|"Exhausted / Benched"| RotateKey["Rotate Next Healthy Key for Provider"]
    RotateKey -->|"Keys Exhausted"| NextTier["Step Down Fallback Chain"]

    Dispatch -->|"200 OK"| Resp["Stream / JSON Response + Usage Accounting"]
    Dispatch -->|"429 / 5xx / Timeout"| Bench["Bench Key+Model (Escalating Cooldown)"]
    Bench --> RotateKey

    NextTier --> T1["Tier 1: Groq / Cerebras LPUs"]
    NextTier --> T2["Tier 2: Mistral / Cloudflare / Cohere"]
    NextTier --> T3["Tier 3: Google Gemini / NVIDIA NIM"]
    NextTier --> T4["Tier 4: SambaNova / OVH / OpenRouter"]
    NextTier --> T5["Tier 5: Self-Hosted Ollama / Local GPU"]

    Probe["Background Cooldown Probe"] -.->|"Validate Ripe Heuristic Cooldowns"| KeyPool
```

## Key Features

- **Multi-Provider Key Rotation & Fallback Chain**: Distributes traffic across encrypted provider API keys per platform with RPM/RPD/TPM/monthly-budget tracking, automatic key rotation on HTTP 429/5xx, escalating cooldown benches, and background early-recovery probes.
- **Multi-User RBAC & Session Security**: Adds `admin` and `user` roles, a default-deny `/api/*` RBAC whitelist, user-scoped Playground conversation persistence, HttpOnly session cookies, per-email brute-force lockouts, and an Admin User Management UI (`/users.html`).
- **Zero-Trust Conditional RAG**:
  - Segments internal LAN/loopback callers from external keys (`EXTERNAL_KEY_PREFIXES`) with strict RPM ceilings on external callers.
  - Supports bypass safeguards (`x-skip-rag: true`, tool calling `tools`, structured `response_format`, and anti-duplicate context tags).
  - Queries PostgreSQL + `pgvector` using embeddings with a 15-minute HTTP 429 circuit breaker that falls back cleanly to weighted PostgreSQL full-text search (FTS) and an in-memory LRU cache.
  - Supports `docs:` / `sdk:` prefix enrichment (Context7 with SearXNG fallback) and `search:` / `web:` live web search via SearXNG.
- **Operational Tooling**:
  - `scripts/apply_whitelist.py`: Applies a priority-ordered multi-provider model whitelist to the gateway SQLite database.
  - `scripts/toggle_local_priority.sh`: Promotes a self-hosted/local GPU model to top priority or demotes it back to fallback mode.
  - `scripts/patch_client_bundle.js`: Optional client quota-precision formatter patcher.
  - `config/compression_config.json`: Tuned prompt-compression profile for long coding sessions.

## Repository Layout

```text
.
├── .env.example                    # Environment template (API keys, DB/Redis passwords, tunnels)
├── .github/workflows/ci.yml        # CI: Node.js tests, Python tests, Compose & secret checks
├── Dockerfile                      # Custom overlay image built on upstream FreeLLMAPI
├── docker-compose.yml              # Gateway + optional rag (pgvector, searxng) & cache (redis) profiles
├── config/
│   ├── compression_config.json     # Tuned prompt compression settings
│   └── restore_compression_config.sql
├── custom-assets/                  # Custom admin users UI & favicon
├── custom-server/                  # Express app, RBAC auth, scoped conversations, conditional RAG
├── scripts/                        # Whitelist, local priority toggle, bundle patcher
└── tests/                          # Node.js (node:test) & Python (unittest) test suites
```

## Quick Start

1. **Configure environment variables**:

   ```bash
   cp .env.example .env
   ```

   Edit `.env` to set `ENCRYPTION_KEY`, `UNIFIED_API_KEY`, any upstream provider API keys, tunnel URLs, and PostgreSQL/Redis/SearXNG credentials if enabling optional profiles.

2. **Start the gateway (standalone)**:

   ```bash
   docker compose up -d --build
   ```

3. **Start with Conditional RAG (`pgvector` + `searxng`) and Redis cache**:

   ```bash
   docker compose --profile rag --profile cache up -d --build
   ```

4. **Verify health**:

   ```bash
   curl -s http://127.0.0.1:3001/api/ping
   ```

## Operational Scripts

### Apply Multi-Provider Whitelist

```bash
python3 scripts/apply_whitelist.py --db ./data/freeapi.db --dry-run
python3 scripts/apply_whitelist.py --db ./data/freeapi.db
```

Pass `--config custom-whitelist.json` to override the built-in priority list with a JSON array of `["platform", "model_id"]` pairs.

### Toggle Local Model Priority

```bash
# Pin local model as primary (routing_strategy=priority)
GATEWAY_DB_PATH=./data/freeapi.db LOCAL_MODEL_DB_ID=819 ./scripts/toggle_local_priority.sh top

# Demote local model to fallback tier (routing_strategy=auto)
GATEWAY_DB_PATH=./data/freeapi.db LOCAL_MODEL_DB_ID=819 ./scripts/toggle_local_priority.sh fallback

# Inspect current priority & routing strategy
GATEWAY_DB_PATH=./data/freeapi.db LOCAL_MODEL_DB_ID=819 ./scripts/toggle_local_priority.sh status
```

## Running Tests

No external dependencies are required for the test suite (uses Node.js built-in `node:test` and Python `unittest`):

```bash
npm run check:js
npm test
npm run test:py
```

## Security Notes

- Never commit `.env` or runtime SQLite databases (`data/*.db`) to source control.
- Keep `GATEWAY_BIND_IP=127.0.0.1` when running behind a reverse proxy or Cloudflare Tunnel, and configure `TRUST_PROXY` and `ALLOWED_HOSTS` explicitly.
- External keys matching `EXTERNAL_KEY_PREFIXES` are automatically excluded from internal knowledge-base RAG injection and capped by `EXTERNAL_KEY_RPM`.

## License

MIT License — Copyright (c) 2026 Duong Minh Quan. See [LICENSE](LICENSE).
