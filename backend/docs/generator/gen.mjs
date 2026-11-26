import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { modules } from './meta.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const samples = JSON.parse(fs.readFileSync(path.join(here, '../samples.json'), 'utf8'));
const SRC = path.resolve(here, '../../src');

// ---------------------------------------------------------------- helpers
function shrink(v, depth = 0) {
  if (Array.isArray(v)) return (typeof v[0] === 'object' && v[0] !== null ? v.slice(0, 1) : v.slice(0, 3)).map((x) => shrink(x, depth + 1));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shrink(x, depth + 1)]));
  if (typeof v === 'string') {
    if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(v)) return 'eyJhbGciOiJIUzI1NiIs...';
    if (v.length > 220) return `${v.slice(0, 200)}...`;
  }
  return v;
}
const json = (o) => '```json\n' + JSON.stringify(shrink(o), null, 2) + '\n```';
const keyOf = (m, p) => `${m} ${p.replace(/:\w+/g, ':id')}`;
const slug = (t) => t.toLowerCase().replace(/[^\w\- ]+/g, '').replace(/ /g, '-');
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (rows, head) => `| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|\n${rows.map((r) => `| ${r.map(esc).join(' | ')} |`).join('\n')}\n`;

// ---------------------------------------------------------------- error catalogue scanned from the source
function splitArgs(s) {
  const out = []; let depth = 0; let cur = ''; let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === '\\') { cur += s[++i]; } else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++; if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
    if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const lit = (a) => (a && /^(['"`])([\s\S]*)\1$/.test(a) ? a.slice(1, -1).replace(/\$\{[^}]*\}/g, '...') : null);
const STATIC = { badRequest: [400, 'BAD_REQUEST'], unauthorized: [401, 'UNAUTHORIZED'], forbidden: [403, 'FORBIDDEN'], notFound: [404, 'NOT_FOUND'], conflict: [409, 'CONFLICT'] };
const catalogue = new Map();
function walk(d) { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : [])); }
for (const f of walk(SRC)) {
  if (f.endsWith('AppError.js')) continue;
  const text = fs.readFileSync(f, 'utf8');
  for (const m of text.matchAll(/AppError\.(badRequest|unauthorized|forbidden|notFound|conflict)\(/g)) {
    const args = splitArgs(text.slice(m.index + m[0].length));
    const [status, def] = STATIC[m[1]];
    add(status, lit(args[1]) ?? def, lit(args[0]));
  }
  for (const m of text.matchAll(/new AppError\(\s*(\d{3})\s*,/g)) {
    const args = splitArgs(text.slice(m.index + m[0].length));
    add(Number(m[1]), lit(args[1]) ?? 'ERROR', lit(args[0]));
  }
}
function add(status, code, message) {
  const c = catalogue.get(code) ?? { statuses: new Set(), message };
  c.statuses.add(status); if (!c.message && message) c.message = message; catalogue.set(code, c);
}
for (const [code, status, message] of [
  ['VALIDATION_ERROR', 400, 'Validation failed'], ['INVALID_JSON', 400, 'Malformed JSON body'], ['UPLOAD_ERROR', 400, 'Upload error: ...'],
  ['FILE_TOO_LARGE', 413, 'File too large (max 5MB)'], ['PAYLOAD_TOO_LARGE', 413, 'Request body too large'], ['DUPLICATE', 409, 'That record already exists'],
  ['RATE_LIMITED', 429, 'Too many requests, slow down'], ['INTERNAL_ERROR', 500, 'Something went wrong'], ['ROUTE_NOT_FOUND', 404, 'Route ... not found'],
]) add(status, code, message);

// ---------------------------------------------------------------- compose
let out = fs.readFileSync(path.join(here, 'intro.md'), 'utf8').replace(/\{\{ERROR:(\w+)\}\}/g, (_, c) => {
  const e = samples.errors[c]; return e ? json({ success: false, error: { code: e.code, message: e.message, details: e.details } }) : '';
});

// contents + endpoint index
let toc = '## Contents\n\n1. [Getting started](#1-getting-started)\n2. [Conventions](#2-conventions)\n3. [Statuses and lifecycle](#3-statuses-and-lifecycle)\n4. [Integration guide](#4-integration-guide)\n5. [Endpoint reference](#5-endpoint-reference)\n';
modules.forEach((m, i) => { toc += `   - [${m.title}](#${slug(m.title)})\n`; });
toc += '6. [Error codes](#6-error-codes)\n\n';
out = out.replace('---\n\n## 1. Getting started', `${toc}---\n\n## 1. Getting started`);
out += fs.readFileSync(path.join(here, 'statuses.md'), 'utf8').split('\n').slice(0).join('\n').replace(/^[\s\S]*?(?=## 3\.)/, '');

let count = 0; let missing = [];
const index = [];
let ref = '\n';
for (const m of modules) {
  ref += `\n### ${m.title}\n\n`;
  if (m.intro) ref += `${m.intro}\n\n`;
  for (const e of m.endpoints) {
    count++;
    const head = `${e.method} ${e.path}`;
    index.push([e.method, e.path, e.auth, e.summary]);
    ref += `#### ${head}\n\n**${e.summary}**\n\n**Auth:** ${e.auth}\n\n`;
    if (e.desc) ref += `${e.desc}\n\n`;
    if (e.query?.length) ref += `**Query parameters**\n\n${table(e.query, ['Name', 'Type', 'Required', 'Notes'])}\n`;
    if (e.body?.length) ref += `**Request body** (\`application/json\`)\n\n${table(e.body, ['Field', 'Type', 'Required', 'Notes'])}\n`;
    if (e.multipart?.length) ref += `**Request body** (\`multipart/form-data\`)\n\n${table(e.multipart, ['Field', 'Type', 'Required', 'Notes'])}\n`;

    const variants = e.samples ?? [[null, keyOf(e.method, e.path)]];
    for (const [label, key] of variants) {
      const s = samples.endpoints[key];
      if (!s) {
        if (e.response) continue;
        missing.push(key); continue;
      }
      if (s.request && typeof s.request === 'object') ref += `**Example request${label ? `: ${label}` : ''}**\n\n${json(s.request)}\n\n`;
      ref += `**Response \`${s.status}\`${label ? `: ${label}` : ''}**\n\n${json(s.response)}\n\n`;
    }
    if (e.response) ref += `**Response**\n\n${e.response}\n\n`;

    if (e.errors?.length) {
      const rows = e.errors.map((x) => {
        const mm = x.match(/^(\d{3}) ([A-Z_0-9]+)\s*(.*)$/);
        if (!mm) return [x, '', ''];
        const info = catalogue.get(mm[2]);
        return [mm[1], `\`${mm[2]}\``, mm[3] ? mm[3].replace(/^\(|\)$/g, '') : (info?.message ?? '')];
      });
      ref += `**Errors**\n\n${table(rows, ['HTTP', 'Code', 'When / message'])}\n`;
    }
    ref += '---\n\n';
  }
}
// endpoint index table before details
let idx = '\n### Endpoint index\n\n' + table(index.map(([m, p, a, s]) => [m, `[\`${p}\`](#${slug(`${m} ${p}`)})`, a, s]), ['Method', 'Path', 'Auth', 'Summary']);
out += '\n' + idx + ref;

out += '\n## 6. Error codes\n\nEvery error response has `success: false` and an `error.code`. This table is generated from the source code, so it is complete. A code can appear with more than one HTTP status when it is used in different situations.\n\n';
out += table([...catalogue.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([c, i]) => [`\`${c}\``, [...i.statuses].sort().join(' / '), i.message ?? '']), ['Code', 'HTTP', 'Example message']);
out += '\nGeneral errors that can come from any endpoint: `UNAUTHORIZED`, `TOKEN_EXPIRED`, `TOKEN_INVALID`, `ACCOUNT_UNAVAILABLE` (401); `FORBIDDEN` (403); `VALIDATION_ERROR` (400); `RATE_LIMITED` (429); `INTERNAL_ERROR` (500, safe to show a generic message).\n';

fs.writeFileSync(path.join(here, '../API.md'), out);
console.log(`endpoints documented: ${count}; error codes: ${catalogue.size}; missing samples: ${JSON.stringify(missing)}; bytes: ${out.length}`);
