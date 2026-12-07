import { z } from 'zod';

export const LoginInputSchema = z.object({
  firebaseToken: z.string().min(1, 'Firebase ID token is required'),
  targetRole: z.string().trim().optional(),
  targetClub: z.string().trim().optional(),
});

export const SwitchRoleSchema = z.object({
  role: z.string().trim().min(1, 'Target role is required'),
  clubAffiliation: z.string().trim().nullable().optional(),
});

export const RegisterInputSchema = z.object({
  firebaseToken: z.string().min(1, 'Firebase ID token is required'),
  uid: z.string().trim().optional(),
  email: z.string().trim().email().optional(),
  name: z.string().trim().min(1, 'Name is required').optional(),
  department: z.string().trim().nullable().optional(),
  studentId: z.string().trim().nullable().optional(),
  batch: z.string().trim().nullable().optional(),
  section: z.string().trim().nullable().optional(),
  level: z.union([z.number(), z.string()]).nullable().optional(),
  term: z.union([z.number(), z.string()]).nullable().optional(),
  mobileNumber: z.string().trim().nullable().optional(),
  accountType: z.enum(['Student', 'Organizer', 'participant', 'organizer']).optional(),
  requestedRole: z.enum(['Student', 'Organizer', 'participant', 'organizer']).optional(),
  clubAffiliation: z.string().trim().nullable().optional(),
  clubId: z.string().trim().nullable().optional(),
  club: z.string().trim().nullable().optional(),
});

export const PasswordLoginInputSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
  targetRole: z.string().trim().optional(),
});

export const PasswordRegisterInputSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128, 'Password is too long'),
});

export const ForgotPasswordInputSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
});

export const VerifyOtpInputSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code'),
});

export const ResetPasswordInputSchema = z
  .object({
    email: z.string().trim().email('Please enter a valid email address'),
    resetToken: z.string().trim().min(1).optional(),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code').optional(),
    newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128, 'Password is too long'),
  })
  .refine((data) => Boolean(data.resetToken || data.otp), {
    message: 'Verification token or 6-digit OTP is required',
  });
