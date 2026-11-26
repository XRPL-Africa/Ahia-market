// Seeds SAMPLE universities so registration works. Edit this list to your real "university bank".
// Safe to re-run. Usage: npm run seed
import { pool } from '../src/config/db.js';

const universities = [
  // [country code, name, short name, city]
  ['NG', 'University of Benin', 'UNIBEN', 'Benin City'],
  ['NG', 'University of Lagos', 'UNILAG', 'Lagos'],
  ['NG', 'University of Ibadan', 'UI', 'Ibadan'],
  ['CA', 'University of Toronto', 'UofT', 'Toronto'],
  ['CA', 'University of British Columbia', 'UBC', 'Vancouver'],
];

for (const [code, name, shortName, city] of universities) {
  const [[country]] = await pool.query('SELECT id, currency FROM countries WHERE code = ?', [code]);
  await pool.execute(
    `INSERT INTO universities (country_id, name, short_name, city, currency)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE short_name = VALUES(short_name), city = VALUES(city)`,
    [country.id, name, shortName, city, country.currency],
  );
}
console.log(`Seeded ${universities.length} universities.`);

// Starter categories (parent, [children]). Edit freely.
const categories = [
  ['Electronics', ['Phones & Tablets', 'Laptops & Accessories']],
  ['Books & Study', ['Textbooks', 'Stationery']],
  ['Fashion', ['Clothing', 'Shoes & Bags']],
  ['Home & Hostel', ['Furniture', 'Kitchen & Appliances']],
  ['Food & Groceries', []],
  ['Beauty & Personal Care', []],
  ['Services', []],
  ['Other', []],
];
const slug = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
let pos = 0;
for (const [name, kids] of categories) {
  await pool.execute('INSERT INTO categories (name, slug, position) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)', [name, slug(name), pos++]);
  const [[parent]] = await pool.query('SELECT id FROM categories WHERE slug = ?', [slug(name)]);
  for (const kid of kids) {
    await pool.execute('INSERT INTO categories (parent_id, name, slug, position) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)', [parent.id, kid, slug(kid), pos++]);
  }
}
console.log('Seeded categories.');

// One default campus pickup spot per university
const [unis] = await pool.query('SELECT id FROM universities');
for (const u of unis) {
  const [[has]] = await pool.execute('SELECT COUNT(*) AS n FROM pickup_points WHERE university_id = ?', [u.id]);
  if (!has.n) await pool.execute("INSERT INTO pickup_points (university_id, name, description) VALUES (?, 'Main Gate', 'Meet at the main gate')", [u.id]);
}
console.log('Seeded pickup points.');
await pool.end();
