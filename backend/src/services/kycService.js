import { withTransaction } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { encrypt, decrypt } from '../utils/crypto.js';
import * as kycRepository from '../repositories/kycRepository.js';
import * as userRepository from '../repositories/userRepository.js';
import { saveFile, privatePath, DOC_TYPES } from './storageService.js';
import { notify } from './notificationService.js';
import { audit } from './auditService.js';

export async function submit(user, { idType, idNumber }, files) {
  if (user.kyc_status === 'approved') throw AppError.conflict('You are already verified', 'KYC_ALREADY_APPROVED');
  if (user.kyc_status === 'pending') throw AppError.conflict('Your verification is already under review', 'KYC_PENDING');

  const idFile = files?.idFile?.[0];
  const selfie = files?.selfie?.[0];
  if (!idFile) throw AppError.badRequest('Upload a photo or scan of your ID in the "idFile" field', 'FILE_REQUIRED');

  // Private storage: never served statically, only through admin endpoints.
  const savedId = await saveFile(idFile, { visibility: 'private', folder: 'kyc', allow: DOC_TYPES });
  const savedSelfie = selfie ? await saveFile(selfie, { visibility: 'private', folder: 'kyc' }) : null;

  await withTransaction(async (conn) => {
    await kycRepository.create(
      { userId: user.id, idType, idNumberEnc: encrypt(idNumber), fileKey: savedId.key, selfieKey: savedSelfie?.key },
      conn,
    );
    await userRepository.setKycStatus(user.id, 'pending', conn);
  });
  return { status: 'pending' };
}

export async function status(user) {
  const latest = await kycRepository.latestForUser(user.id);
  return { kycStatus: user.kyc_status, latestSubmission: latest };
}

export const adminList = (query, paging) => kycRepository.list({ ...query, ...paging });

export async function adminDetail(adminId, id) {
  const k = await kycRepository.findById(id);
  if (!k) throw AppError.notFound('Submission not found');
  await audit({ actorId: adminId, action: 'kyc.view', entityType: 'kyc_submission', entityId: id });
  return {
    id: k.id, userId: k.user_id, email: k.email, displayName: k.display_name, idType: k.id_type,
    idNumber: decrypt(k.id_number_enc), status: k.status, rejectionReason: k.rejection_reason,
    hasSelfie: Boolean(k.selfie_key), submittedAt: k.submitted_at, reviewedAt: k.reviewed_at,
  };
}

export async function adminFilePath(adminId, id, which) {
  const k = await kycRepository.findById(id);
  if (!k) throw AppError.notFound('Submission not found');
  const key = which === 'selfie' ? k.selfie_key : k.file_key;
  if (!key) throw AppError.notFound('File not found');
  await audit({ actorId: adminId, action: 'kyc.view_file', entityType: 'kyc_submission', entityId: id, meta: { which } });
  return privatePath(key);
}

export async function approve(adminId, id) {
  const k = await kycRepository.findById(id);
  if (!k) throw AppError.notFound('Submission not found');
  await withTransaction(async (conn) => {
    if (!(await kycRepository.review(id, { status: 'approved', reviewerId: adminId }, conn))) {
      throw AppError.conflict('This submission was already reviewed', 'KYC_ALREADY_REVIEWED');
    }
    await userRepository.setKycStatus(k.user_id, 'approved', conn);
  });
  await notify(k.user_id, 'kyc_approved', 'ID verified', 'You can now list products for sale.', null);
  await audit({ actorId: adminId, action: 'kyc.approve', entityType: 'kyc_submission', entityId: id });
}

export async function reject(adminId, id, reason) {
  const k = await kycRepository.findById(id);
  if (!k) throw AppError.notFound('Submission not found');
  await withTransaction(async (conn) => {
    if (!(await kycRepository.review(id, { status: 'rejected', reviewerId: adminId, reason }, conn))) {
      throw AppError.conflict('This submission was already reviewed', 'KYC_ALREADY_REVIEWED');
    }
    await userRepository.setKycStatus(k.user_id, 'rejected', conn);
  });
  await notify(k.user_id, 'kyc_rejected', 'ID verification failed', reason, null);
  await audit({ actorId: adminId, action: 'kyc.reject', entityType: 'kyc_submission', entityId: id, meta: { reason } });
}
