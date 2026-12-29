import { validateSession } from '../services/auth.js';
import {
    getCookieToken,
    extractDashboardToken,
    createRequireAuth,
    rbacWhitelist,
} from './auth-policy.js';

// Gate the /api/* admin surface behind a dashboard session.
// The /v1 inference proxy keeps its own unified API key auth and is not gated here.
export const requireAuth = createRequireAuth(validateSession);
export { getCookieToken, extractDashboardToken, createRequireAuth, rbacWhitelist };
