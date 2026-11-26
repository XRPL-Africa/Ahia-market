// Usage: npm run create-admin -- admin@example.com 'StrongPassw0rd' [universityId]
import bcrypt from 'bcryptjs';
import { pool } from '../src/config/db.js';

const [email, password, universityId = '1'] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error("Usage: npm run create-admin -- <email> <password (8+ chars)> [universityId]");
  process.exit(1);
}
const hash = await bcrypt.hash(password, 12);
const conn = await pool.getConnection();
try {
  await conn.beginTransaction();
  const [res] = await conn.execute(
    "INSERT INTO users (email, password_hash, university_id, role, kyc_status, email_verified_at) VALUES (?, ?, ?, 'admin', 'approved', NOW())",
    [email.toLowerCase(), hash, Number(universityId)],
  );
  await conn.execute('INSERT INTO profiles (user_id, first_name, last_name, display_name) VALUES (?, ?, ?, ?)', [res.insertId, 'Ahia', 'Admin', 'Ahia Admin']);
  await conn.commit();
  console.log(`Admin created: ${email} (id ${res.insertId})`);
} catch (err) {
  await conn.rollback();
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  conn.release();
  await pool.end();
}
