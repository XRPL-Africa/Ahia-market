import { logger } from '../config/logger.js';
import * as auditRepository from '../repositories/auditRepository.js';

// Never lets an audit failure break the business operation.
export async function audit(entry, conn) {
  try {
    await auditRepository.insert(entry, conn);
  } catch (err) {
    logger.error('Audit log write failed', { error: err.message, action: entry.action });
  }
}
