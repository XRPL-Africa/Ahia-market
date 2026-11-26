import bcrypt from 'bcryptjs';
import { AppError } from '../utils/AppError.js';
import * as userRepository from '../repositories/userRepository.js';
import * as profileRepository from '../repositories/profileRepository.js';
import * as tokenRepository from '../repositories/tokenRepository.js';
import { saveFile, deletePublicByUrl } from './storageService.js';

export async function updateProfile(userId, input) {
  const { phone, ...profile } = input;
  if (phone !== undefined) {
    if (phone && (await userRepository.existsByPhone(phone))) {
      const me = await userRepository.findPublicById(userId);
      if (me.phone !== phone) throw AppError.conflict('That phone number is already in use', 'PHONE_TAKEN');
    }
    await userRepository.setPhone(userId, phone);
  }
  await profileRepository.update(userId, profile);
  return userRepository.findPublicById(userId);
}

export async function setAvatar(userId, file) {
  if (!file) throw AppError.badRequest('Attach an image in the "avatar" field', 'FILE_REQUIRED');
  const saved = await saveFile(file, { visibility: 'public', folder: 'avatars' });
  const old = await profileRepository.getAvatar(userId);
  await profileRepository.setAvatar(userId, saved.url);
  deletePublicByUrl(old);
  return userRepository.findPublicById(userId);
}

export async function changePassword(userId, { currentPassword, newPassword }) {
  const hash = await userRepository.findPasswordHashById(userId);
  if (!hash || !(await bcrypt.compare(currentPassword, hash))) {
    throw AppError.unauthorized('Current password is incorrect', 'INVALID_CREDENTIALS');
  }
  await userRepository.updatePassword(userId, await bcrypt.hash(newPassword, 12));
  await tokenRepository.revokeAllRefreshForUser(userId); // every device must log in again
}
