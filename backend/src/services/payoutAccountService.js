import { AppError } from '../utils/AppError.js';
import { encrypt, decrypt, last4 } from '../utils/crypto.js';
import * as repo from '../repositories/payoutAccountRepository.js';

const view = (a) => ({
  id: a.id, type: a.type, currency: a.currency, isDefault: Boolean(a.is_default),
  bankName: a.bank_name, bankCode: a.bank_code, accountName: a.account_name,
  accountNumberMasked: a.account_number_enc ? last4(decrypt(a.account_number_enc)) : null,
  xrpAddress: a.xrp_address, xrpDestTag: a.xrp_dest_tag,
});

export async function list(user) {
  return (await repo.list(user.id)).map(view);
}

export async function create(user, input) {
  if (user.kyc_status !== 'approved') throw AppError.forbidden('Complete ID verification before adding a payout account', 'KYC_REQUIRED');
  const existing = await repo.list(user.id);
  if (existing.length >= 5) throw AppError.badRequest('You can save at most 5 payout accounts', 'TOO_MANY_ACCOUNTS');

  // Bank accounts are in the campus currency; XRPL addresses receive RLUSD (or XRP from older orders).
  const currency = input.type === 'bank' ? user.currency : input.currency;
  const isDefault = !existing.some((a) => a.currency === currency);
  const id = await repo.create({
    userId: user.id, type: input.type, currency, isDefault,
    bankName: input.bankName, bankCode: input.bankCode, accountName: input.accountName,
    accountNumberEnc: input.accountNumber ? encrypt(input.accountNumber) : null,
    xrpAddress: input.address, xrpDestTag: input.destinationTag,
  });
  return view(await repo.find(user.id, id));
}

export async function setDefault(user, id) {
  const a = await repo.find(user.id, id);
  if (!a) throw AppError.notFound('Payout account not found');
  await repo.clearDefault(user.id, a.currency);
  await repo.setDefault(id);
  return list(user);
}

export async function remove(user, id) {
  if (!(await repo.find(user.id, id))) throw AppError.notFound('Payout account not found');
  try {
    await repo.remove(user.id, id);
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2') throw AppError.conflict('This account has payout history and cannot be deleted', 'ACCOUNT_IN_USE');
    throw err;
  }
}
