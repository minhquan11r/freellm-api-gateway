// Admin router & RBAC middleware for FreeLLMAPI
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { hashPassword } from '../lib/password.js';
import { normalizeEmail } from '../services/auth.js';

export const adminRouter = Router();

// Only admin can access /api/admin/*
export function requireAdmin(req, res, next) {
    if (!req.user || !req.user.userId) {
        res.status(401).json({ error: { message: 'Authentication required', type: 'authentication_error' } });
        return;
    }
    const db = getDb();
    const user = db.prepare('SELECT role FROM users WHERE id = ?').get(req.user.userId);
    if (!user || user.role !== 'admin') {
        res.status(403).json({ error: { message: 'Forbidden: Admin access required', type: 'forbidden' } });
        return;
    }
    req.user.role = user.role;
    next();
}

// GET /api/admin/users
adminRouter.get('/users', requireAdmin, (req, res) => {
    const users = getDb().prepare('SELECT id, email, role, created_at FROM users ORDER BY id ASC').all();
    res.json({ users });
});

// POST /api/admin/users (Create user)
const createUserSchema = z.object({
    email: z.string().email(),
    password: z.string().min(8),
    role: z.enum(['admin', 'user']).default('user'),
});

adminRouter.post('/users', requireAdmin, (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: { message: parsed.error.errors.map(e => e.message).join(', ') } });
        return;
    }
    const { email, password, role } = parsed.data;
    const normalized = normalizeEmail(email);
    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalized);
    if (existing) {
        res.status(409).json({ error: { message: 'An account with that email already exists' } });
        return;
    }
    const result = db.prepare('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)')
        .run(normalized, hashPassword(password), role);
    res.status(201).json({ id: Number(result.lastInsertRowid), email: normalized, role });
});

// PUT /api/admin/users/:id/role
const updateRoleSchema = z.object({
    role: z.enum(['admin', 'user']),
});

adminRouter.put('/users/:id/role', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const parsed = updateRoleSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: { message: 'Invalid role' } });
        return;
    }
    if (id === req.user.userId && parsed.data.role !== 'admin') {
        res.status(400).json({ error: { message: 'Cannot demote your own admin account' } });
        return;
    }
    const db = getDb();
    const info = db.prepare('UPDATE users SET role = ? WHERE id = ?').run(parsed.data.role, id);
    if (info.changes === 0) {
        res.status(404).json({ error: { message: 'User not found' } });
        return;
    }
    res.json({ success: true, id, role: parsed.data.role });
});

// DELETE /api/admin/users/:id
adminRouter.delete('/users/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user.userId) {
        res.status(400).json({ error: { message: 'Cannot delete your own account' } });
        return;
    }
    const db = getDb();
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM playground_conversations WHERE user_id = ?').run(id);
    const info = db.prepare('DELETE FROM users WHERE id = ?').run(id);
    if (info.changes === 0) {
        res.status(404).json({ error: { message: 'User not found' } });
        return;
    }
    res.json({ success: true });
});
