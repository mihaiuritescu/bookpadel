import { z } from 'zod';
import {
  ACCOUNT_TYPES,
  LEVEL_MAX,
  LEVEL_MIN,
  LEVEL_STEP,
  LOCALES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PREFERRED_SIDES,
  type Locale,
  type PreferredSide,
  type UserRole,
} from './constants.ts';

// Messages are codes, translated by the web app under `fieldErrors.*`.

// Letters and normal name punctuation only. Names appear in emails we send, so
// this also stops people from using them to carry links or markup.
const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}'’. -]*$/u;

export const nameSchema = z
  .string('required')
  .trim()
  .min(1, 'required')
  .max(60, 'name_too_long')
  .regex(NAME_PATTERN, 'name_invalid');

export const emailSchema = z
  .string('required')
  .trim()
  .toLowerCase()
  .min(1, 'required')
  .max(254, 'email_invalid')
  .pipe(z.email('email_invalid'));

export const newPasswordSchema = z
  .string('required')
  .min(1, 'required')
  .min(PASSWORD_MIN_LENGTH, 'password_too_short')
  .max(PASSWORD_MAX_LENGTH, 'password_too_long');

/** For checking an existing password: length rules may change over time. */
export const existingPasswordSchema = z.string('required').min(1, 'required').max(1024, 'password_too_long');

export const localeSchema = z.enum(LOCALES);

export const levelSchema = z
  .number('level_invalid')
  .min(LEVEL_MIN, 'level_invalid')
  .max(LEVEL_MAX, 'level_invalid')
  .multipleOf(LEVEL_STEP, 'level_invalid');

export const preferredSideSchema = z.enum(PREFERRED_SIDES, 'required');

export const registerSchema = z.object({
  accountType: z.enum(ACCOUNT_TYPES),
  firstName: nameSchema,
  lastName: nameSchema,
  email: emailSchema,
  locale: localeSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({ email: emailSchema, password: existingPasswordSchema });
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });

const tokenSchema = z.string().min(20).max(200);
export const completeRegistrationSchema = z.object({ token: tokenSchema, password: newPasswordSchema });
export const resetPasswordSchema = z.object({ token: tokenSchema, password: newPasswordSchema });

export const changePasswordSchema = z.object({
  currentPassword: existingPasswordSchema,
  newPassword: newPasswordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** The password once more, before all of an account's data is handed out. */
export const exportDataSchema = z.object({ password: existingPasswordSchema });
export type ExportDataInput = z.infer<typeof exportDataSchema>;

export const updateMeSchema = z
  .object({
    firstName: nameSchema,
    lastName: nameSchema,
    locale: localeSchema,
    level: levelSchema,
    preferredSide: preferredSideSchema,
    isSearchable: z.boolean(),
  })
  .partial();
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export interface CurrentUser {
  id: string;
  email: string;
  role: UserRole;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  locale: Locale;
  /** False for an account made with Google, until a password is set from "forgot password": then it cannot confirm things with one. */
  hasPassword: boolean;
  /** Only for players. Values are null until the player fills them in. */
  player: {
    /** Declared at first, then worked out from the competitive matches. */
    level: number | null;
    /** 0 to 1: how sure the app is of the level. */
    levelReliability: number;
    /** Once a competitive match counted for the level, it cannot be declared again. */
    isLevelLocked: boolean;
    preferredSide: PreferredSide | null;
    isSearchable: boolean;
  } | null;
}

/** `null` when nobody is logged in. */
export interface SessionResponse {
  user: CurrentUser | null;
}
