import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadRagConfig,
  createLruCache,
  clipAroundKeyword,
  clampBlock,
  extractFtsTokens,
  scoreFtsRows,
  isInternalClientIp,
  isExternalKey,
  createConditionalRagMiddleware,
} from '../custom-server/middleware/conditionalRag.js';

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('conditionalRag pure helpers', () => {
  it('validates RAG_TABLE SQL identifier in loadRagConfig', () => {
    assert.throws(() => loadRagConfig({ RAG_TABLE: 'chunks; DROP TABLE users;--' }), /Invalid RAG_TABLE/);
    const cfg = loadRagConfig({ RAG_TABLE: 'custom_chunks_1', EXTERNAL_KEY_RPM: '25' });
    assert.equal(cfg.ragTable, 'custom_chunks_1');
    assert.equal(cfg.externalKeyRpm, 25);
  });

  it('evicts oldest entries and expires stale entries in LRU cache', () => {
    let now = 1000;
    const cache = createLruCache(2, 500, () => now);
    cache.set('a', [1]);
    cache.set('b', [2]);
    cache.set('c', [3]);
    assert.equal(cache.get('a'), null);
    assert.deepEqual(cache.get('b'), [2]);
    assert.deepEqual(cache.get('c'), [3]);

    now += 600;
    assert.equal(cache.get('b'), null);
  });

  it('clips text centered around matched keyword and clamps block length', () => {
    const body = 'x'.repeat(200) + 'TARGET_KEYWORD' + 'y'.repeat(200);
    const clipped = clipAroundKeyword(body, 'find target_keyword please', 100);
    assert.ok(clipped.includes('TARGET_KEYWORD'));
    assert.ok(clipped.length <= 106);

    const clamped = clampBlock('a'.repeat(500), 100);
    assert.ok(clamped.length <= 100);
    assert.ok(clamped.endsWith('\n...\n---'));
  });

  it('extracts weighted FTS tokens and ranks canonical/technical rows higher', () => {
    const tokens = extractFtsTokens('check ct 999 pgvector_index playbook');
    const lows = tokens.map((t) => t.low);
    assert.ok(lows.includes('ct999'));
    assert.ok(lows.includes('pgvector_index'));

    const ranked = scoreFtsRows(
      [
        { chunk_key: 'misc_note', content: 'general playbook text' },
        { chunk_key: 'canonical_node01', content: 'pgvector_index running on ct999 node01' },
      ],
      tokens,
      2
    );
    assert.equal(ranked[0].chunk_key, 'canonical_node01');
    assert.ok(ranked[0].similarity > ranked[1].similarity);
  });

  it('identifies internal IP prefixes and external key prefixes', () => {
    const ips = ['127.0.0.1', '10.', '192.0.2.'];
    assert.equal(isInternalClientIp('127.0.0.1', ips), true);
    assert.equal(isInternalClientIp('::ffff:192.0.2.5', ips), true);
    assert.equal(isInternalClientIp('203.0.113.42', ips), false);

    assert.equal(isExternalKey('Bearer corp-abc123456789', ['CORP_KEY', 'corp-']), true);
    assert.equal(isExternalKey('Bearer internal-key-12345', ['CORP_KEY', 'corp-']), false);
  });
});

describe('createConditionalRagMiddleware', () => {
  it('enforces RPM limit on external keys and skips RAG injection', async () => {
    let now = 10_000;
    const cfg = loadRagConfig({ EXTERNAL_KEY_RPM: '2' });
    const mw = createConditionalRagMiddleware({ config: cfg, pool: null, nowFn: () => now });

    const makeReq = () => ({
      method: 'POST',
      headers: {
        authorization: 'Bearer corp-external-token-123',
        'x-forwarded-for': '203.0.113.5',
      },
      body: { messages: [{ role: 'user', content: 'Check proxmox backup status' }] },
    });

    for (let i = 0; i < 2; i++) {
      let called = false;
      const res = createMockRes();
      await mw(makeReq(), res, () => {
        called = true;
      });
      assert.equal(called, true);
      assert.equal(res.statusCode, 200);
    }

    // 3rd request within the same minute must return 429
    let calledThird = false;
    const resThird = createMockRes();
    await mw(makeReq(), resThird, () => {
      calledThird = true;
    });
    assert.equal(calledThird, false);
    assert.equal(resThird.statusCode, 429);
    assert.equal(resThird.body.error.code, 'rate_limit_exceeded');

    // Window resets after 60s
    now += 61_000;
    let calledReset = false;
    await mw(makeReq(), createMockRes(), () => {
      calledReset = true;
    });
    assert.equal(calledReset, true);
  });

  it('bypasses RAG when x-skip-rag header, tools, or response_format is set', async () => {
    const cfg = loadRagConfig({ GOOGLE_EMBEDDING_API_KEY: 'test-key' });
    let fetchCalls = 0;
    const mw = createConditionalRagMiddleware({
      config: cfg,
      pool: { query: async () => ({ rows: [] }) },
      fetchFn: async () => {
        fetchCalls += 1;
        return { ok: true, json: async () => ({}) };
      },
    });

    const baseHeaders = {
      authorization: 'Bearer internal-token-999999',
      'x-forwarded-for': '127.0.0.1',
    };

    const req1 = {
      method: 'POST',
      headers: { ...baseHeaders, 'x-skip-rag': 'true' },
      body: { messages: [{ role: 'user', content: 'proxmox status' }] },
    };
    const req2 = {
      method: 'POST',
      headers: baseHeaders,
      body: {
        tools: [{ type: 'function', function: { name: 'get_status' } }],
        messages: [{ role: 'user', content: 'proxmox status' }],
      },
    };
    const req3 = {
      method: 'POST',
      headers: baseHeaders,
      body: {
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: 'proxmox status' }],
      },
    };

    for (const req of [req1, req2, req3]) {
      let nextCalled = false;
      await mw(req, createMockRes(), () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
      assert.equal(req.body.messages[0].content, 'proxmox status');
    }
    assert.equal(fetchCalls, 0);
  });

  it('injects pgvector RAG context and falls back to FTS with 429 circuit breaker', async () => {
    let now = 50_000;
    const cfg = loadRagConfig({
      GOOGLE_EMBEDDING_API_KEY: 'test-embed-key',
      EMBEDDING_429_COOLDOWN_MS: '60000',
    });

    let embedMode = 'ok';
    let embedCalls = 0;
    const mockFetch = async () => {
      embedCalls += 1;
      if (embedMode === '429') {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ embedding: { values: [0.1, 0.2, 0.3] } }),
      };
    };

    const mockPool = {
      query: async (sql) => {
        if (sql.includes('<=>')) {
          return {
            rows: [
              { chunk_key: 'canonical_proxmox', content: 'Proxmox node runs backup at 02:00 UTC', similarity: 0.91 },
            ],
          };
        }
        return {
          rows: [
            { chunk_key: 'canonical_wireguard', content: 'WireGuard listens on UDP 51999' },
          ],
        };
      },
    };

    const mw = createConditionalRagMiddleware({
      config: cfg,
      pool: mockPool,
      fetchFn: mockFetch,
      nowFn: () => now,
    });

    const headers = { authorization: 'Bearer internal-token-999999', 'x-forwarded-for': '127.0.0.1' };

    // 1. Vector path succeeds
    const reqVec = {
      method: 'POST',
      headers,
      body: { messages: [{ role: 'user', content: 'What time is the proxmox backup?' }] },
    };
    await mw(reqVec, createMockRes(), () => {});
    assert.ok(reqVec.body.messages[0].content.includes('[RAG_CONTEXT: VECTOR]'));
    assert.ok(reqVec.body.messages[0].content.includes('02:00 UTC'));
    assert.equal(embedCalls, 1);

    // 2. Repeated query hits LRU cache (no extra embed call)
    const reqCached = {
      method: 'POST',
      headers,
      body: { messages: [{ role: 'user', content: 'What time is the proxmox backup?' }] },
    };
    await mw(reqCached, createMockRes(), () => {});
    assert.ok(reqCached.body.messages[0].content.includes('[RAG_CONTEXT: CACHED]'));
    assert.equal(embedCalls, 1);

    // 3. Embedding 429 triggers FTS fallback and opens circuit breaker
    embedMode = '429';
    const reqFts = {
      method: 'POST',
      headers,
      body: { messages: [{ role: 'user', content: 'Check wireguard port config' }] },
    };
    await mw(reqFts, createMockRes(), () => {});
    assert.ok(reqFts.body.messages[0].content.includes('[RAG_CONTEXT: FTS_FALLBACK]'));
    assert.ok(reqFts.body.messages[0].content.includes('UDP 51999'));
    assert.equal(embedCalls, 2);

    // 4. Subsequent uncached query during cooldown skips embedding API directly to FTS
    const reqCb = {
      method: 'POST',
      headers,
      body: { messages: [{ role: 'user', content: 'Check wireguard tunnel peers' }] },
    };
    await mw(reqCb, createMockRes(), () => {});
    assert.ok(reqCb.body.messages[0].content.includes('[RAG_CONTEXT: FTS_CIRCUIT_BREAKER]'));
    assert.equal(embedCalls, 2);
  });

  it('handles SDK docs prefix with Context7 -> SearXNG fallback and web search prefix', async () => {
    const cfg = loadRagConfig({ SEARXNG_URL: 'http://searxng.local/search' });
    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      if (url.startsWith('https://context7.com')) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            { title: 'Express Router Docs', url: 'https://expressjs.com', content: 'Router API guide' },
          ],
        }),
      };
    };

    const mw = createConditionalRagMiddleware({ config: cfg, pool: null, fetchFn: mockFetch });
    const headers = { authorization: 'Bearer internal-token-999999', 'x-forwarded-for': '127.0.0.1' };

    const sdkReq = {
      method: 'POST',
      headers,
      body: { messages: [{ role: 'user', content: 'docs: express router' }] },
    };
    await mw(sdkReq, createMockRes(), () => {});
    assert.ok(sdkReq.body.messages[0].content.includes('[SDK_DOCS_CONTEXT]'));
    assert.ok(sdkReq.body.messages[0].content.includes('Express Router Docs'));

    const webReq = {
      method: 'POST',
      headers,
      body: { messages: [{ role: 'user', content: 'search: pgvector hnsw index' }] },
    };
    await mw(webReq, createMockRes(), () => {});
    assert.ok(webReq.body.messages[0].content.includes('[WEB_SEARCH_CONTEXT]'));
    assert.ok(calls.some((u) => u.includes('searxng.local/search')));
  });
});
