import { asyncHandler } from '../utils/asyncHandler.js';
import * as universityRepository from '../repositories/universityRepository.js';

// Public: feeds the university dropdown on the registration form.
export const list = asyncHandler(async (_req, res) => {
  res.json({ success: true, data: { universities: await universityRepository.listActive() } });
});
