// Zero-trust conditional RAG, SDK docs, and live web search middleware.
// All credentials, endpoints, and network allowlists are read from environment variables.

const DEFAULT_MAX_INJECT_CHARS = 2800;
const DEFAULT_CACHE_TTL_MS = 30 * 60 * 1000;
const DEFAULT_CACHE_MAX_ENTRIES = 100;
const DEFAULT_EMBEDDING_429_COOLDOWN_MS = 15 * 60 * 1000;
const DEFAULT_EXTERNAL_KEY_RPM = 15;
const DEFAULT_RAG_TABLE = 'knowledge_chunks';

const VALID_IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const DEFAULT_RAG_TRIGGER_REGEX =
  /(homelab|proxmox|opnsense|vlan|ct\s*\d+|vm\s*\d+|wireguard|tailscale|backup|vzdump|freellmapi|ollama|pgvector|adguard|unbound|ansible|playbook|schema|repo_map|pipeline|backtest|watchdog|conditionalRag|freeapi)/i;

const SDK_PREFIX_REGEX = /^(docs|sdk)\s*:\s*/i;
const WEB_PREFIX_REGEX = /^(search|web|lookup)\s*:\s*/i;
const LIVE_NEWS_REGEX = /(latest news|breaking news|cve-202\d*|exchange rate|interest rate|weather forecast)/i;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'were',
  'how', 'what', 'when', 'where', 'which', 'who', 'into', 'about', 'than',
  'only', 'have', 'has', 'had', 'not', 'but', 'can', 'will', 'would', 'could',
  'should', 'does', 'did', 'been', 'being', 'there', 'their', 'they', 'them',
]);

export function parseListEnv(raw, fallback) {
  const value = raw !== undefined ? raw : fallback;
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadRagConfig(env = process.env) {
  const ragTable = env.RAG_TABLE || DEFAULT_RAG_TABLE;
  if (!VALID_IDENTIFIER_RE.test(ragTable)) {
    throw new Error(`Invalid RAG_TABLE identifier: ${ragTable}`);
  }

  let triggerRegex = DEFAULT_RAG_TRIGGER_REGEX;
  if (env.RAG_TRIGGER_REGEX) {
    triggerRegex = new RegExp(env.RAG_TRIGGER_REGEX, 'i');
  }

  return {
    dbHost: env.PG_HOST || env.DB_HOST || '',
    dbPort: parseInt(env.PG_PORT || env.DB_PORT || '5432', 10),
    dbName: env.PG_DATABASE || env.DB_NAME || 'gateway_rag',
    dbUser: env.PG_USER || env.DB_USER || 'gateway_user',
    dbPassword: env.PG_PASSWORD || env.DB_PASS || '',
    ragTable,
    googleApiKey: env.GOOGLE_EMBEDDING_API_KEY || env.GOOGLE_API_KEY || '',
    embeddingModel: env.EMBEDDING_MODEL || 'gemini-embedding-001',
    embeddingDimensions: parseInt(env.EMBEDDING_DIMENSIONS || '1024', 10),
    searxngUrl: env.SEARXNG_URL || 'http://searxng:8080/search',
    context7Url: env.CONTEXT7_API_URL || 'https://context7.com/api/v1/search',
    internalIpPrefixes: parseListEnv(
      env.INTERNAL_IP_PREFIXES,
      '127.0.0.1,::1,::ffff:127.0.0.1,10.,172.16.,192.168.'
    ),
    externalKeyPrefixes: parseListEnv(
      env.EXTERNAL_KEY_PREFIXES,
      'CORP_KEY,corp-,ext-'
    ),
    externalKeyRpm: parseInt(env.EXTERNAL_KEY_RPM || String(DEFAULT_EXTERNAL_KEY_RPM), 10),
    maxInjectChars: parseInt(env.RAG_MAX_INJECT_CHARS || String(DEFAULT_MAX_INJECT_CHARS), 10),
    cacheTtlMs: parseInt(env.RAG_CACHE_TTL_MS || String(DEFAULT_CACHE_TTL_MS), 10),
    cacheMaxEntries: parseInt(env.RAG_CACHE_MAX_ENTRIES || String(DEFAULT_CACHE_MAX_ENTRIES), 10),
    embeddingCooldownMs: parseInt(
      env.EMBEDDING_429_COOLDOWN_MS || String(DEFAULT_EMBEDDING_429_COOLDOWN_MS),
      10
    ),
    vectorThreshold: parseFloat(env.RAG_VECTOR_THRESHOLD || '0.68'),
    timezone: env.GATEWAY_TIMEZONE || 'UTC',
    triggerRegex,
  };
}

export function createLruCache(maxEntries = DEFAULT_CACHE_MAX_ENTRIES, ttlMs = DEFAULT_CACHE_TTL_MS, nowFn = Date.now) {
  const store = new Map();
  return {
    get(key) {
      const item = store.get(key);
      if (!item) return null;
      if (nowFn() - item.time > ttlMs) {
        store.delete(key);
        return null;
      }
      return item.data;
    },
    set(key, data) {
      if (store.size >= maxEntries && !store.has(key)) {
        const firstKey = store.keys().next().value;
        store.delete(firstKey);
      }
      store.set(key, { data, time: nowFn() });
    },
    size() {
      return store.size;
    },
    clear() {
      store.clear();
    },
  };
}

export function clipAroundKeyword(body, query, maxLen = 1300) {
  if (body.length <= maxLen) return body;
  const lowBody = body.toLowerCase();
  const words = String(query || '')
    .toLowerCase()
    .split(/[\s,?;:()./\\`"'[\]]+/)
    .filter((w) => w.length >= 4);
  for (const w of words) {
    const idx = lowBody.indexOf(w);
    if (idx !== -1) {
      const start = Math.max(0, Math.min(idx - Math.floor(maxLen / 3), body.length - maxLen));
      const prefix = start > 0 ? '...' : '';
      const suffix = start + maxLen < body.length ? '...' : '';
      return prefix + body.slice(start, start + maxLen) + suffix;
    }
  }
  return body.slice(0, maxLen) + '...';
}

export function clampBlock(block, maxChars = DEFAULT_MAX_INJECT_CHARS) {
  if (block.length <= maxChars) return block;
  return block.slice(0, Math.max(0, maxChars - 12)) + '\n...\n---';
}

export function extractFtsTokens(userText) {
  const normText = String(userText || '').replace(/\b(ct|vm)\s+(\d+)\b/gi, (_, p1, p2) => `${p1}${p2}`);
  const rawParts = normText.split(/[\s,?;()]+/).filter(Boolean);
  const subParts = [];
  for (const part of rawParts) {
    subParts.push(part);
    for (const sp of part.split(/[/:]/)) {
      if (sp && sp !== part) subParts.push(sp);
    }
  }

  const tokens = [];
  const seen = new Set();
  for (const t of subParts) {
    const clean = t.replace(/^[.`"']+|[.`"']+$/g, '');
    const low = clean.toLowerCase();
    if (low.length < 3 || STOP_WORDS.has(low) || seen.has(low)) continue;
    seen.add(low);
    const isTech =
      /[A-Z0-9_.-]/.test(clean) &&
      (/[A-Z]/.test(clean) || /\d/.test(clean) || /[_.-]/.test(clean));
    tokens.push({ raw: clean, low, weight: isTech ? 6 : 1 });
  }
  return tokens;
}

export function scoreFtsRows(rows, tokens, topK = 2) {
  const scored = rows.map((row) => {
    const hay = `${row.chunk_key || ''} ${row.content || ''}`.toLowerCase();
    let score = row.chunk_key && row.chunk_key.startsWith('canonical_') ? 4 : 0;
    for (const tok of tokens) {
      if (hay.includes(tok.low)) {
        score += tok.weight;
      }
    }
    return { ...row, similarity: score };
  });
  scored.sort((a, b) => b.similarity - a.similarity);
  return scored.slice(0, topK);
}

export function isInternalClientIp(clientIp, prefixes) {
  const raw = String(clientIp || '').split(',')[0].trim();
  if (!raw) return false;
  return prefixes.some((prefix) => raw === prefix || raw.startsWith(prefix) || raw.includes(`::ffff:${prefix}`));
}

export function isExternalKey(authHeader, prefixes) {
  const header = String(authHeader || '');
  return prefixes.some((prefix) => header.includes(prefix));
}

export function getDateLabel(timezone = 'UTC', now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return `[Current Date: ${fmt.format(now)} (${timezone})]`;
}

let defaultPoolPromise = null;
async function getLazyPgPool(cfg) {
  if (!cfg.dbHost) return null;
  if (!defaultPoolPromise) {
    defaultPoolPromise = import('pg')
      .then(({ default: pg }) => {
        const pool = new pg.Pool({
          host: cfg.dbHost,
          port: cfg.dbPort,
          database: cfg.dbName,
          user: cfg.dbUser,
          password: cfg.dbPassword,
          max: 3,
          connectionTimeoutMillis: 1000,
          idleTimeoutMillis: 10000,
          statement_timeout: 1000,
        });
        pool.on('error', (err) => {
          console.error('[ConditionalRAG] Unexpected error on idle DB client:', err.message);
        });
        return pool;
      })
      .catch((err) => {
        console.warn('[ConditionalRAG] pg module unavailable; RAG DB disabled:', err.message);
        return null;
      });
  }
  return defaultPoolPromise;
}

/**
 * Factory for the conditional RAG middleware.
 * Accepts optional overrides for pool, fetchFn, config, and clock to support unit testing.
 */
export function createConditionalRagMiddleware(deps = {}) {
  const cfg = deps.config ?? loadRagConfig();
  const fetchFn = deps.fetchFn ?? globalThis.fetch;
  const nowFn = deps.nowFn ?? Date.now;
  const cache = createLruCache(cfg.cacheMaxEntries, cfg.cacheTtlMs, nowFn);
  const rateState = { windowStart: nowFn(), count: 0 };
  let embedding429Until = 0;

  async function resolvePool() {
    if (deps.pool !== undefined) return deps.pool;
    return getLazyPgPool(cfg);
  }

  async function fetchEmbedding(text) {
    if (!cfg.googleApiKey) {
      throw new Error('GOOGLE_EMBEDDING_API_KEY is not configured');
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.embeddingModel}:embedContent?key=${encodeURIComponent(cfg.googleApiKey)}`;
    const resp = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: `models/${cfg.embeddingModel}`,
        content: { parts: [{ text: text.slice(0, 3000) }] },
        outputDimensionality: cfg.embeddingDimensions,
      }),
      signal: AbortSignal.timeout(1200),
    });
    if (!resp.ok) {
      if (resp.status === 429) {
        embedding429Until = nowFn() + cfg.embeddingCooldownMs;
      }
      throw new Error(`Embedding API status ${resp.status}`);
    }
    const json = await resp.json();
    return json?.embedding?.values || null;
  }

  async function queryFtsDb(userText, topK = 2) {
    const pool = await resolvePool();
    if (!pool) return [];
    const tokens = extractFtsTokens(userText);
    if (tokens.length === 0) return [];

    const tsTerms = tokens
      .map((t) => t.low.replace(/[^\p{L}\p{N}_]/gu, ''))
      .filter((k) => k.length >= 3);
    if (tsTerms.length === 0) return [];

    const tsQuery = [...new Set(tsTerms)].slice(0, 16).join(' | ');
    const sql = `
      SELECT chunk_key, category, content, metadata
      FROM ${cfg.ragTable}
      WHERE to_tsvector('simple', coalesce(chunk_key,'') || ' ' || content) @@ to_tsquery('simple', $1)
      LIMIT 40;
    `;
    const res = await pool.query(sql, [tsQuery]);
    return scoreFtsRows(res.rows || [], tokens, topK);
  }

  async function queryVectorDb(vector, threshold = cfg.vectorThreshold, topK = 2) {
    const pool = await resolvePool();
    if (!pool) return [];
    const vectorStr = `[${vector.join(',')}]`;
    const sql = `
      SELECT
        chunk_key, category, content, metadata,
        round((1 - (embedding <=> $1::vector))::numeric, 4) AS similarity
      FROM ${cfg.ragTable}
      WHERE 1 - (embedding <=> $1::vector) >= $2
      ORDER BY embedding <=> $1::vector
      LIMIT $3;
    `;
    const res = await pool.query(sql, [vectorStr, threshold, topK]);
    return res.rows || [];
  }

  async function querySearxng(query, topK = 3, timeoutMs = 2500) {
    if (!cfg.searxngUrl) return [];
    const url = `${cfg.searxngUrl}?q=${encodeURIComponent(query)}&format=json`;
    const resp = await fetchFn(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) {
      throw new Error(`SearXNG status ${resp.status}`);
    }
    const data = await resp.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    return results.slice(0, topK).map((r) => ({
      title: String(r.title || '').trim(),
      url: String(r.url || '').trim(),
      content: String(r.content || '').replace(/\s+/g, ' ').trim().slice(0, 350),
    }));
  }

  async function querySdkDocs(query) {
    try {
      const c7Url = `${cfg.context7Url}?query=${encodeURIComponent(query)}`;
      const resp = await fetchFn(c7Url, {
        method: 'GET',
        signal: AbortSignal.timeout(1200),
      });
      if (resp.ok) {
        const json = await resp.json();
        const items = Array.isArray(json?.results) ? json.results : (Array.isArray(json) ? json : []);
        if (items.length > 0) {
          return items
            .slice(0, 3)
            .map((item, idx) => {
              const title = item.title || item.name || item.id || `Doc ${idx + 1}`;
              const desc = String(item.description || item.snippet || item.content || '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 450);
              const link = item.url || '';
              return `[${idx + 1}] ${title}${link ? ` (${link})` : ''}\n${desc}`;
            })
            .join('\n\n');
        }
      }
    } catch {
      // Fail-open to SearXNG fallback
    }

    const results = await querySearxng(`${query} official documentation`, 3, 1200);
    if (!results.length) return null;
    return results.map((r, i) => `[${i + 1}] ${r.title} (${r.url})\n${r.content}`).join('\n\n');
  }

  return async function conditionalRagMiddleware(req, res, next) {
    try {
      const clientIp = String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || '');
      const authHeader = String(req.headers?.authorization || '');
      if (!authHeader.startsWith('Bearer ') || authHeader.length < 15) {
        return next();
      }

      const internal = isInternalClientIp(clientIp, cfg.internalIpPrefixes);
      const externalKey = isExternalKey(authHeader, cfg.externalKeyPrefixes);

      // Zero-trust segmentation: external callers and external keys skip RAG and are RPM-throttled.
      if (externalKey || !internal) {
        const now = nowFn();
        if (now - rateState.windowStart >= 60000) {
          rateState.windowStart = now;
          rateState.count = 0;
        }
        rateState.count += 1;
        if (rateState.count > cfg.externalKeyRpm) {
          return res.status(429).json({
            error: {
              message: `Rate limit exceeded for external key. Ceiling is ${cfg.externalKeyRpm} requests per minute.`,
              type: 'rate_limit_error',
              param: null,
              code: 'rate_limit_exceeded',
            },
          });
        }
        return next();
      }

      if (req.method !== 'POST' || !req.body) {
        return next();
      }

      const body = req.body;
      const messages = body.messages;
      if (!Array.isArray(messages) || messages.length === 0) {
        return next();
      }

      // Bypass guards: explicit header, tool calling, structured outputs, or already-injected tags.
      if (req.headers?.['x-skip-rag'] === 'true' || req.headers?.['x-skip-homelab-rag'] === 'true') {
        return next();
      }
      if (Array.isArray(body.tools) && body.tools.length > 0) {
        return next();
      }
      if (body.response_format) {
        return next();
      }

      const messagesJson = JSON.stringify(messages);
      if (
        messagesJson.includes('[RAG_CONTEXT:') ||
        messagesJson.includes('[SDK_DOCS_CONTEXT]') ||
        messagesJson.includes('[WEB_SEARCH_CONTEXT]')
      ) {
        return next();
      }

      const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
      if (!lastUserMsg || typeof lastUserMsg.content !== 'string') {
        return next();
      }

      const rawUserText = lastUserMsg.content.trim();
      if (!lastUserMsg.content.includes('[Current Date:')) {
        lastUserMsg.content += `\n\n${getDateLabel(cfg.timezone, new Date(nowFn()))}`;
      }

      // Branch (B): SDK documentation lookup (docs: / sdk:)
      if (SDK_PREFIX_REGEX.test(rawUserText)) {
        const cleanQuery = rawUserText.replace(SDK_PREFIX_REGEX, '').trim();
        if (cleanQuery) {
          try {
            const docsText = await querySdkDocs(cleanQuery);
            if (docsText) {
              const block = clampBlock(`\n\n---\n[SDK_DOCS_CONTEXT]\n${docsText}\n---`, cfg.maxInjectChars);
              lastUserMsg.content += block;
            }
          } catch (err) {
            console.warn('[ConditionalRAG] SDK Docs lookup failed (fail-open):', err.message);
          }
        }
        return next();
      }

      // Branch (C): Live web search (search: / web: / lookup: or live news keywords)
      const isWebPrefix = WEB_PREFIX_REGEX.test(rawUserText);
      const isLiveNews = LIVE_NEWS_REGEX.test(rawUserText) && !cfg.triggerRegex.test(rawUserText);
      if (isWebPrefix || isLiveNews) {
        const cleanQuery = isWebPrefix ? rawUserText.replace(WEB_PREFIX_REGEX, '').trim() : rawUserText;
        if (cleanQuery) {
          try {
            const results = await querySearxng(cleanQuery, 3, 2500);
            if (results.length > 0) {
              const formatted = results
                .map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}\nSummary: ${r.content}`)
                .join('\n\n');
              const block = clampBlock(`\n\n---\n[WEB_SEARCH_CONTEXT]\n${formatted}\n---`, cfg.maxInjectChars);
              lastUserMsg.content += block;
            }
          } catch (err) {
            console.warn('[ConditionalRAG] Web search failed (fail-open):', err.message);
          }
        }
        return next();
      }

      // Branch (A): Local knowledge-base RAG (pgvector primary, FTS fallback, 429 circuit breaker)
      if (!cfg.triggerRegex.test(rawUserText)) {
        return next();
      }

      const normKey = rawUserText.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      let chunks = cache.get(normKey);
      let ragTag = 'CACHED';

      if (!chunks) {
        if (nowFn() < embedding429Until) {
          try {
            chunks = await queryFtsDb(rawUserText, 2);
            if (chunks && chunks.length > 0) ragTag = 'FTS_CIRCUIT_BREAKER';
          } catch (ftsErr) {
            console.warn('[ConditionalRAG] FTS fallback failed:', ftsErr.message);
            return next();
          }
        } else {
          try {
            const embedding = await fetchEmbedding(rawUserText);
            if (embedding) {
              chunks = await queryVectorDb(embedding, cfg.vectorThreshold, 2);
              ragTag = 'VECTOR';
            }
          } catch (err) {
            console.warn('[ConditionalRAG] Embedding failed, falling back to FTS:', err.message);
            try {
              chunks = await queryFtsDb(rawUserText, 2);
              if (chunks && chunks.length > 0) ragTag = 'FTS_FALLBACK';
            } catch (ftsErr) {
              console.warn('[ConditionalRAG] FTS fallback failed:', ftsErr.message);
              return next();
            }
          }
        }
        if (chunks && chunks.length > 0) {
          cache.set(normKey, chunks);
        }
      }

      if (chunks && chunks.length > 0) {
        const rawContextText = chunks
          .slice(0, 2)
          .map((c, i) => {
            const body = String(c.content || '');
            const clipped = clipAroundKeyword(body, rawUserText, 1300);
            return `[Document ${i + 1} - ${c.chunk_key}]:\n${clipped}`;
          })
          .join('\n\n');
        const header = `\n\n---\n[RAG_CONTEXT: ${ragTag}]\nReference context retrieved from the internal knowledge base:\n\n`;
        const maxBody = Math.max(0, cfg.maxInjectChars - header.length - 4);
        const contextText = rawContextText.length > maxBody ? rawContextText.slice(0, maxBody) + '...' : rawContextText;
        lastUserMsg.content += `${header}${contextText}\n---`;
      }
    } catch (outerErr) {
      console.error('[ConditionalRAG] Unexpected middleware exception:', outerErr.message);
    }

    return next();
  };
}

export const conditionalRagMiddleware = createConditionalRagMiddleware();
