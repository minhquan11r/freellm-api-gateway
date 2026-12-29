import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getCookieToken,
  extractDashboardToken,
  createRequireAuth,
  rbacWhitelist,
} from '../custom-server/middleware/auth-policy.js';

function createMockRes() {
  const res = {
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
  return res;
}

describe('auth-policy token extraction', () => {
  it('extracts URL-decoded session token from Cookie header', () => {
    const req = {
      headers: { cookie: 'other=1; freellmapi_session=abc%2B123; theme=dark' },
    };
    assert.equal(getCookieToken(req), 'abc+123');
  });

  it('prefers Authorization Bearer over x-dashboard-token and cookie', () => {
    const req = {
      headers: {
        authorization: 'Bearer bearer-tok',
        'x-dashboard-token': 'header-tok',
        cookie: 'freellmapi_session=cookie-tok',
      },
    };
    assert.equal(extractDashboardToken(req), 'bearer-tok');
  });

  it('falls back to x-dashboard-token and then cookie', () => {
    assert.equal(
      extractDashboardToken({ headers: { 'x-dashboard-token': 'hdr-tok' } }),
      'hdr-tok'
    );
    assert.equal(
      extractDashboardToken({ headers: { cookie: 'freellmapi_session=ck-tok' } }),
      'ck-tok'
    );
    assert.equal(extractDashboardToken({ headers: {} }), null);
  });
});

describe('createRequireAuth', () => {
  it('returns 401 when session validation fails', () => {
    const middleware = createRequireAuth(() => null);
    const req = { headers: {} };
    const res = createMockRes();
    let nextCalled = false;

    middleware(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error.type, 'authentication_error');
  });

  it('attaches req.user and calls next when session is valid', () => {
    const session = { userId: 7, email: 'admin@example.com', role: 'admin' };
    const middleware = createRequireAuth((tok) => (tok === 'valid-tok' ? session : null));
    const req = { headers: { authorization: 'Bearer valid-tok' } };
    const res = createMockRes();
    let nextCalled = false;

    middleware(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.deepEqual(req.user, session);
  });
});

describe('rbacWhitelist', () => {
  it('allows admin users on all routes', () => {
    const req = { user: { role: 'admin' }, baseUrl: '/api', path: '/keys', method: 'DELETE' };
    const res = createMockRes();
    let nextCalled = false;

    rbacWhitelist(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
  });

  it('allows standard users on whitelisted routes', () => {
    const allowed = [
      { baseUrl: '/api', path: '/auth/me', method: 'GET' },
      { baseUrl: '/api', path: '/conversations', method: 'POST' },
      { baseUrl: '/api', path: '/models', method: 'GET' },
      { baseUrl: '/api', path: '/settings/api-key', method: 'GET' },
      { baseUrl: '/api', path: '/search/query', method: 'GET' },
      { baseUrl: '/api', path: '/media/list', method: 'GET' },
    ];

    for (const tc of allowed) {
      const req = { user: { role: 'user' }, ...tc };
      const res = createMockRes();
      let nextCalled = false;
      rbacWhitelist(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true, `Expected ${tc.method} ${tc.baseUrl}${tc.path} to be allowed`);
    }
  });

  it('denies standard users on non-whitelisted or mutating admin routes', () => {
    const denied = [
      { baseUrl: '/api', path: '/keys', method: 'GET' },
      { baseUrl: '/api', path: '/backups', method: 'POST' },
      { baseUrl: '/api', path: '/models', method: 'POST' },
      { baseUrl: '/api', path: '/settings', method: 'PUT' },
      { baseUrl: '/api', path: '/admin/users', method: 'GET' },
      { baseUrl: '/api', path: '/logs', method: 'GET' },
    ];

    for (const tc of denied) {
      const req = { user: { role: 'user' }, ...tc };
      const res = createMockRes();
      let nextCalled = false;
      rbacWhitelist(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false, `Expected ${tc.method} ${tc.baseUrl}${tc.path} to be denied`);
      assert.equal(res.statusCode, 403);
      assert.equal(res.body.error.type, 'forbidden');
    }
  });
});
