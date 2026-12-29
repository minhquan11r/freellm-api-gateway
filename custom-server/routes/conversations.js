import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';

export const conversationsRouter = Router();
const MAX_TITLE_LEN = 200;
export const MAX_MESSAGES_BYTES = 2 * 1024 * 1024;

const metaSchema = z.object({
    platform: z.string().optional(),
    model: z.string().optional(),
    latency: z.number().optional(),
    fallbackAttempts: z.number().optional(),
    fusionPanel: z.array(z.object({
        platform: z.string(),
        model: z.string(),
        status: z.enum(['ok', 'failed']).optional(),
        content: z.string().optional(),
        error: z.string().optional(),
    })).optional(),
    fusionJudge: z.object({ platform: z.string(), model: z.string() }).nullable().optional(),
    webSearch: z.object({
        engine: z.string().max(200).optional(),
        latency: z.number().optional(),
        sources: z.array(z.object({ title: z.string().max(1000), url: z.string().max(4000) })).max(50).optional(),
    }).optional(),
});
const messageSchema = z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string(),
    images: z.array(z.string()).optional(),
    isError: z.boolean().optional(),
    reasoning: z.string().optional(),
    meta: metaSchema.optional(),
});
const messagesSchema = z.array(messageSchema);
const modelSchema = z.string().max(200).nullable();
const systemPromptSchema = z.string().max(32_000).nullable();
const createSchema = z.object({
    title: z.string().max(MAX_TITLE_LEN).optional(),
    messages: messagesSchema.optional(),
    model: modelSchema.optional(),
    systemPrompt: systemPromptSchema.optional(),
}).strict();
const updateSchema = z.object({
    title: z.string().max(MAX_TITLE_LEN).optional(),
    messages: messagesSchema.optional(),
    model: modelSchema.optional(),
    systemPrompt: systemPromptSchema.optional(),
}).strict();

function toJson(row) {
    return {
        id: row.id,
        title: row.title,
        messages: parseMessages(row.messages_json),
        model: row.model,
        systemPrompt: row.system_prompt,
        createdAt: row.created_at_ms,
        updatedAt: row.updated_at_ms,
    };
}
function parseMessages(json) {
    try {
        const parsed = JSON.parse(json);
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
}
function getConversation(id, userId) {
    if (!userId) {
        return getDb().prepare('SELECT * FROM playground_conversations WHERE id = ?').get(id);
    }
    return getDb()
        .prepare('SELECT * FROM playground_conversations WHERE id = ? AND user_id = ?')
        .get(id, userId);
}
function parseId(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: { message: 'Invalid conversation id' } });
        return null;
    }
    return id;
}
function notFound(res) {
    res.status(404).json({ error: { message: 'Conversation not found' } });
}
function serialiseMessages(messages, res) {
    const json = JSON.stringify(messages);
    const bytes = Buffer.byteLength(json, 'utf8');
    if (bytes > MAX_MESSAGES_BYTES) {
        res.status(413).json({
            error: {
                message: `Conversation is too large to save (${Math.round(bytes / 1024)} KB; the limit is ${Math.round(MAX_MESSAGES_BYTES / 1024)} KB). Start a new conversation to keep going.`,
                type: 'conversation_too_large',
            },
        });
        return null;
    }
    return json;
}

// GET /api/conversations (Scoped to req.user.userId)
conversationsRouter.get('/', (req, res) => {
    const userId = req.user?.userId || 1;
    const rows = getDb().prepare(`
    SELECT id,
           title,
           model,
           json_array_length(messages_json) AS message_count,
           created_at_ms,
           updated_at_ms
      FROM playground_conversations
     WHERE user_id = ?
     ORDER BY updated_at_ms DESC, id DESC
  `).all(userId);
    res.json(rows.map(row => ({
        id: row.id,
        title: row.title,
        model: row.model,
        messageCount: row.message_count ?? 0,
        createdAt: row.created_at_ms,
        updatedAt: row.updated_at_ms,
    })));
});

// GET /api/conversations/:id (Scoped to req.user.userId)
conversationsRouter.get('/:id', (req, res) => {
    const id = parseId(req, res);
    if (id === null) return;
    const userId = req.user?.userId || 1;
    const row = getConversation(id, userId);
    if (!row) return notFound(res);
    res.json(toJson(row));
});

// POST /api/conversations (Stored with user_id = req.user.userId)
conversationsRouter.post('/', (req, res) => {
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
        res.status(400).json({ error: { message: 'Invalid conversation' } });
        return;
    }
    const messagesJson = serialiseMessages(parsed.data.messages ?? [], res);
    if (messagesJson === null) return;
    const now = Date.now();
    const userId = req.user?.userId || 1;
    const info = getDb().prepare(`
    INSERT INTO playground_conversations
      (title, messages_json, model, system_prompt, created_at_ms, updated_at_ms, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(parsed.data.title ?? '', messagesJson, parsed.data.model ?? null, parsed.data.systemPrompt ?? null, now, now, userId);
    res.status(201).json(toJson(getConversation(Number(info.lastInsertRowid), userId)));
});

// PUT /api/conversations/:id (Scoped to req.user.userId)
conversationsRouter.put('/:id', (req, res) => {
    const id = parseId(req, res);
    if (id === null) return;
    const parsed = updateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
        res.status(400).json({ error: { message: 'Invalid conversation update' } });
        return;
    }
    const userId = req.user?.userId || 1;
    const row = getConversation(id, userId);
    if (!row) return notFound(res);
    const { title, messages, model, systemPrompt } = parsed.data;
    const messagesJson = messages === undefined
        ? row.messages_json
        : serialiseMessages(messages, res);
    if (messagesJson === null) return;
    getDb().prepare(`
    UPDATE playground_conversations
       SET title = ?, messages_json = ?, model = ?, system_prompt = ?, updated_at_ms = ?
     WHERE id = ? AND user_id = ?
  `).run(title ?? row.title, messagesJson, model === undefined ? row.model : model, systemPrompt === undefined ? row.system_prompt : systemPrompt, Date.now(), id, userId);
    res.json(toJson(getConversation(id, userId)));
});

// DELETE /api/conversations/:id (Scoped to req.user.userId)
conversationsRouter.delete('/:id', (req, res) => {
    const id = parseId(req, res);
    if (id === null) return;
    const userId = req.user?.userId || 1;
    const info = getDb().prepare('DELETE FROM playground_conversations WHERE id = ? AND user_id = ?').run(id, userId);
    if (info.changes === 0) return notFound(res);
    res.json({ success: true });
});
