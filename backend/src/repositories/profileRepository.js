import { pool } from '../config/db.js';

export async function create({ userId, firstName, lastName }, conn = pool) {
  await conn.execute(
    'INSERT INTO profiles (user_id, first_name, last_name, display_name) VALUES (?, ?, ?, ?)',
    [userId, firstName, lastName, `${firstName} ${lastName}`],
  );
}

const FIELDS = { firstName: 'first_name', lastName: 'last_name', displayName: 'display_name', bio: 'bio', campusLocation: 'campus_location' };

export async function update(userId, input, conn = pool) {
  const sets = []; const params = [];
  for (const [k, col] of Object.entries(FIELDS)) {
    if (input[k] !== undefined) { sets.push(`${col} = ?`); params.push(input[k]); }
  }
  if (!sets.length) return;
  await conn.execute(`UPDATE profiles SET ${sets.join(', ')} WHERE user_id = ?`, [...params, userId]);
}

export async function getAvatar(userId, conn = pool) {
  const [rows] = await conn.execute('SELECT avatar_url FROM profiles WHERE user_id = ?', [userId]);
  return rows[0]?.avatar_url ?? null;
}

export async function setAvatar(userId, url, conn = pool) {
  await conn.execute('UPDATE profiles SET avatar_url = ? WHERE user_id = ?', [url, userId]);
}
