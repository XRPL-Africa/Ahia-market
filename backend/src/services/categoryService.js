import { AppError } from '../utils/AppError.js';
import * as repo from '../repositories/categoryRepository.js';

const slugify = (s) => s.toLowerCase().trim().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export async function tree() {
  const rows = await repo.listAll();
  const byId = new Map(rows.map((r) => [r.id, { ...r, children: [] }]));
  const roots = [];
  for (const node of byId.values()) {
    if (node.parent_id && byId.has(node.parent_id)) byId.get(node.parent_id).children.push(node);
    else roots.push(node);
  }
  return roots;
}

// A category plus everything beneath it, so filtering by "Electronics" includes "Phones".
export async function expandIds(id) {
  const rows = await repo.listAll();
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) if (r.parent_id && ids.has(r.parent_id) && !ids.has(r.id)) { ids.add(r.id); grew = true; }
  }
  return [...ids];
}

export const exists = async (id) => Boolean(await repo.findById(id));

export async function create(input) {
  if (input.parentId && !(await repo.findById(input.parentId))) throw AppError.badRequest('Parent category not found');
  try {
    const id = await repo.create({ ...input, slug: slugify(input.name) });
    return repo.findById(id);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw AppError.conflict('A category with that name already exists');
    throw err;
  }
}

export async function update(id, input) {
  if (!(await repo.findById(id))) throw AppError.notFound('Category not found');
  if (input.parentId === id) throw AppError.badRequest('A category cannot be its own parent');
  await repo.update(id, input);
  return repo.findById(id);
}
