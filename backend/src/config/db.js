import mysql from 'mysql2/promise';
import { env } from './env.js';
import { logger } from './logger.js';

export const pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  namedPlaceholders: true,
  charset: 'utf8mb4',
  timezone: 'Z',
  // Ids and minor-unit amounts are returned as numbers; they stay well below 2^53.
  // Revisit (bigNumberStrings) if amounts could ever exceed that.
  supportBigNumbers: true,
  bigNumberStrings: false,
});

// Every connection works in UTC so NOW() and JS Dates always agree.
pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));

export async function checkDb() {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
    logger.info('Database connection OK');
  } finally {
    conn.release();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isRetryable = (err) => err?.code === 'ER_LOCK_DEADLOCK' || err?.errno === 1213;

/**
 * Run fn(conn) inside a transaction. Commits on success, rolls back on any throw.
 * A deadlock rolls the whole transaction back, so it is safe to simply run it again (up to `retries` times).
 * fn must therefore only touch the database; do emails/notifications/provider calls after it returns.
 * Repositories accept the conn as an optional last argument.
 */
export async function withTransaction(fn, { retries = 3 } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (isRetryable(err) && attempt < retries) {
        logger.warn('Deadlock detected, retrying transaction', { attempt: attempt + 1 });
        await sleep(25 * 2 ** attempt + Math.random() * 25);
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
  }
}
