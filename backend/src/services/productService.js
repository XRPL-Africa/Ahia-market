import { AppError } from '../utils/AppError.js';
import { toMinor } from '../utils/money.js';
import { offsetOf, pageMeta } from '../validators/common.js';
import * as productRepository from '../repositories/productRepository.js';
import * as categoryService from './categoryService.js';
import { saveFile, deletePublicByUrl } from './storageService.js';

const MAX_IMAGES = 6;

// Marketplace rule: guests browse every university; a logged-in user only ever sees their own.
function assertVisible(product, user) {
  if (!product) throw AppError.notFound('Product not found');
  const isOwner = user && user.id === product.seller_id;
  const isAdmin = user?.role === 'admin';
  if (isOwner || isAdmin) return;
  if (!['active', 'sold_out'].includes(product.status)) throw AppError.notFound('Product not found');
  if (user && user.university_id !== product.university_id) throw AppError.notFound('Product not found');
}

async function ownedProduct(user, id) {
  const p = await productRepository.findById(id);
  if (!p || (p.seller_id !== user.id && user.role !== 'admin')) throw AppError.notFound('Product not found');
  return p;
}

export async function search(user, q) {
  const categoryIds = q.category ? await categoryService.expandIds(q.category) : undefined;
  const { rows, total } = await productRepository.search({
    statuses: ['active'],
    universityId: user ? user.university_id : q.university,
    categoryIds,
    q: q.q,
    minPriceMinor: q.minPrice != null ? toMinor(q.minPrice) : null,
    maxPriceMinor: q.maxPrice != null ? toMinor(q.maxPrice) : null,
    condition: q.condition,
    sort: q.sort,
    limit: q.limit,
    offset: offsetOf(q),
  });
  return { products: rows, page: pageMeta(q, total), scope: user ? 'my_university' : 'all_universities' };
}

export async function mine(user, q) {
  const { rows, total } = await productRepository.search({
    statuses: q.status ? [q.status] : ['draft', 'active', 'sold_out'],
    sellerId: user.id, limit: q.limit, offset: offsetOf(q),
  });
  return { products: rows, page: pageMeta(q, total) };
}

export async function detail(user, id) {
  const p = await productRepository.findById(id);
  assertVisible(p, user);
  productRepository.incrementViews(id).catch(() => {});
  return p;
}

export async function create(user, input) {
  if (!(await categoryService.exists(input.categoryId))) throw AppError.badRequest('Category not found', 'INVALID_CATEGORY');
  const id = await productRepository.create({
    sellerId: user.id,
    universityId: user.university_id,  // listings belong to the seller's campus
    currency: user.currency,           // and are priced in that campus's currency
    categoryId: input.categoryId, title: input.title, description: input.description,
    priceMinor: toMinor(input.price), condition: input.condition, stock: input.stock,
  });
  return productRepository.findById(id);
}

export async function update(user, id, input) {
  const p = await ownedProduct(user, id);
  if (p.status === 'removed') throw AppError.badRequest('This listing was removed', 'PRODUCT_REMOVED');
  if (input.categoryId && !(await categoryService.exists(input.categoryId))) throw AppError.badRequest('Category not found', 'INVALID_CATEGORY');

  const next = { ...input };
  if (input.price !== undefined) next.priceMinor = toMinor(input.price);
  const stock = input.stock ?? p.stock;
  let status = input.status ?? p.status;

  if (status === 'active') {
    if ((await productRepository.imageCount(id)) < 1) throw AppError.badRequest('Add at least one image before publishing', 'IMAGE_REQUIRED');
  }
  if (status === 'active' && stock === 0) status = 'sold_out';
  if (status === 'sold_out' && stock > 0) status = 'active';
  if (p.status === 'draft' && status === 'sold_out') status = 'draft';
  next.status = status;

  await productRepository.update(id, next);
  return productRepository.findById(id);
}

export async function remove(user, id) {
  await ownedProduct(user, id);
  await productRepository.update(id, { status: 'removed' });
}

export async function addImages(user, id, files) {
  const p = await ownedProduct(user, id);
  if (!files?.length) throw AppError.badRequest('Attach images in the "images" field', 'FILE_REQUIRED');
  const count = await productRepository.imageCount(id);
  if (count + files.length > MAX_IMAGES) throw AppError.badRequest(`A listing can have at most ${MAX_IMAGES} images`, 'TOO_MANY_IMAGES');
  let position = count;
  for (const f of files) {
    const saved = await saveFile(f, { visibility: 'public', folder: 'products' });
    await productRepository.addImage(p.id, saved.url, position++);
  }
  return productRepository.findById(id);
}

export async function deleteImage(user, id, imageId) {
  await ownedProduct(user, id);
  const img = await productRepository.findImage(id, imageId);
  if (!img) throw AppError.notFound('Image not found');
  await productRepository.deleteImage(imageId);
  deletePublicByUrl(img.url);
}

// Same visibility rules as detail(), without counting a view.
export async function getVisible(user, id) {
  const p = await productRepository.findById(id);
  assertVisible(p, user);
  return p;
}
