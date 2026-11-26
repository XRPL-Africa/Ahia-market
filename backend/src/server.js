import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { pool, checkDb } from './config/db.js';
import { createApp } from './app.js';
import { startJobs } from './jobs/scheduler.js';

async function main() {
  await checkDb();
  const server = createApp().listen(env.PORT, () => {
    logger.info(`Ahia API listening on :${env.PORT} (${env.NODE_ENV})`);
  });
  startJobs();

  const shutdown = async (signal) => {
    logger.info(`${signal} received, shutting down`);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => logger.error('Unhandled rejection', { reason: String(reason?.stack || reason) }));
process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception', { stack: err.stack });
  process.exit(1);
});

main().catch((err) => {
  logger.error('Failed to start server', { stack: err.stack });
  process.exit(1);
});
