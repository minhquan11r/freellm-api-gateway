// Pure authentication extraction and RBAC policy middleware.
// Separated from database-backed session storage for standalone unit testing.

export function getCookieToken(req) {
    const cookieHeader = req?.headers?.cookie;
    if (!cookieHeader) return null;
    const match = cookieHeader.match(/(?:^|;\s*)freellmapi_session=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : null;
}

export function extractDashboardToken(req) {
    return (
        req?.headers?.authorization?.replace(/^Bearer\s+/i, '') ??
        req?.headers?.['x-dashboard-token'] ??
        getCookieToken(req)
    );
}

/**
 * Factory for session-auth middleware.
 * Gates /api/* admin endpoints behind a valid dashboard session.
 */
export function createRequireAuth(validateSessionFn) {
    return function requireAuth(req, res, next) {
        const token = extractDashboardToken(req);
        const session = validateSessionFn(token);
        if (!session) {
            res.status(401).json({
                error: { message: 'Authentication required', type: 'authentication_error' },
            });
            return;
        }
        req.user = session;
        next();
    };
}

/**
 * Default-deny RBAC whitelist for non-admin dashboard users.
 * Admins bypass this check; standard users may only access auth, conversations,
 * model catalog reads, API key lookup, and search/media read endpoints.
 */
export function rbacWhitelist(req, res, next) {
    if (!req.user || req.user.role === 'admin') {
        return next();
    }

    const baseUrl = req.baseUrl || '';
    const reqPath = req.path || '';
    const url = baseUrl + (reqPath === '/' ? '' : reqPath);
    const method = (req.method || 'GET').toUpperCase();

    if (url.startsWith('/api/auth')) {
        return next();
    }
    if (url.startsWith('/api/conversations')) {
        return next();
    }
    if (url === '/api/models' && method === 'GET') {
        return next();
    }
    if (url === '/api/settings/api-key' && method === 'GET') {
        return next();
    }
    if (url.startsWith('/api/search') && method === 'GET') {
        return next();
    }
    if (url.startsWith('/api/media') && method === 'GET') {
        return next();
    }

    return res.status(403).json({
        error: {
            message: 'Forbidden: Access denied for standard user role',
            type: 'forbidden',
        },
    });
}
