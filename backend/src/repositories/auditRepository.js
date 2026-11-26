import { pool } from '../config/db.js';

export async function insert({ actorId, action, entityType, entityId, meta, ip }, conn = pool) {
  await conn.execute(
    'INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, meta, ip) VALUES (?, ?, ?, ?, ?, ?)',
    [actorId ?? null, action, entityType, entityId ?? null, meta ? JSON.stringify(meta) : null, ip ?? null],
  );
}

export async function listByActions(actions, { limit, offset }) {
  const [rows] = await pool.query(
    `SELECT id, actor_id, action, entity_type, entity_id, meta, created_at FROM audit_logs
     WHERE action IN (?) ORDER BY id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    [actions],
  );
  return rows.map((r) => ({ ...r, meta: typeof r.meta === 'string' ? JSON.parse(r.meta) : r.meta }));
}
