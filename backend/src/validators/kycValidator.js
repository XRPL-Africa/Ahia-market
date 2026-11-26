import { z } from 'zod';

export const submitKycSchema = z.object({
  idType: z.enum(['national_id', 'passport', 'drivers_license', 'student_id', 'voters_card']),
  idNumber: z.string().trim().min(4).max(40),
});
export const rejectKycSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const kycListQuery = z.object({ status: z.enum(['pending', 'approved', 'rejected']).default('pending') });
