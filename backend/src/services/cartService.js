import { AppError } from '../utils/AppError.js';
import * as cartRepository from '../repositories/cartRepository.js';
import * as productRepository from '../repositories/productRepository.js';

async function buildCart(user) {
  const cartId = await cartRepository.ensureCart(user.id);
  const items = await cartRepository.listItems(cartId);

  const sellers = new Map();
  let subtotal = 0; let hasIssues = false; let itemCount = 0;

  for (const it of items) {
    let issue = null;
    if (it.status !== 'active' || it.university_id !== user.university_id) issue = 'unavailable';
    else if (it.stock < it.quantity) issue = 'insufficient_stock';
    if (issue) hasIssues = true;

    const lineMinor = it.price_minor * it.quantity;
    if (!issue) { subtotal += lineMinor; itemCount += it.quantity; }

    if (!sellers.has(it.seller_id)) sellers.set(it.seller_id, { sellerId: it.seller_id, sellerName: it.seller_name, items: [], subtotalMinor: 0 });
    const group = sellers.get(it.seller_id);
    group.items.push({
      productId: it.product_id, title: it.title, imageUrl: it.image_url, unitPriceMinor: it.price_minor,
      quantity: it.quantity, lineTotalMinor: lineMinor, availableStock: it.stock, issue,
    });
    if (!issue) group.subtotalMinor += lineMinor;
  }
  return { currency: user.currency, sellers: [...sellers.values()], itemCount, subtotalMinor: subtotal, hasIssues };
}

export const getCart = buildCart;

export async function addItem(user, { productId, quantity }) {
  const p = await productRepository.findById(productId);
  if (!p || p.status !== 'active' || p.university_id !== user.university_id) throw AppError.notFound('Product not found');
  if (p.seller_id === user.id) throw AppError.badRequest('You cannot buy your own product', 'OWN_PRODUCT');

  const cartId = await cartRepository.ensureCart(user.id);
  const existing = await cartRepository.getItem(cartId, productId);
  const next = (existing?.quantity ?? 0) + quantity;
  if (next > p.stock) throw AppError.badRequest(`Only ${p.stock} in stock`, 'INSUFFICIENT_STOCK');
  await cartRepository.upsertItem(cartId, productId, next);
  return buildCart(user);
}

export async function setQuantity(user, productId, quantity) {
  const cartId = await cartRepository.ensureCart(user.id);
  if (!(await cartRepository.getItem(cartId, productId))) throw AppError.notFound('Item not in cart');
  const p = await productRepository.findById(productId);
  if (p && quantity > p.stock) throw AppError.badRequest(`Only ${p.stock} in stock`, 'INSUFFICIENT_STOCK');
  await cartRepository.upsertItem(cartId, productId, quantity);
  return buildCart(user);
}

export async function removeItem(user, productId) {
  const cartId = await cartRepository.ensureCart(user.id);
  await cartRepository.deleteItem(cartId, productId);
  return buildCart(user);
}

export async function clear(user) {
  await cartRepository.clear(await cartRepository.ensureCart(user.id));
  return buildCart(user);
}
