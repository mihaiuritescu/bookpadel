import type {
  ChangePasswordInput,
  DeleteAccountInput,
  DeletionPlan,
  LoginInput,
  RegisterInput,
  SessionResponse,
  UpdateMeInput,
} from '@bookpadel/shared';
import { http } from './client.ts';

const user = (request: Promise<{ data: SessionResponse }>) => request.then(({ data }) => data.user);

export const accountApi = {
  session: () => user(http.get('/auth/session')),
  register: (input: RegisterInput) => http.post('/auth/register', input),
  login: (input: LoginInput) => user(http.post('/auth/login', input)),
  logout: () => http.post('/auth/logout'),
  completeRegistration: (token: string, password: string) =>
    user(http.post('/auth/complete-registration', { token, password })),
  forgotPassword: (email: string) => http.post('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => http.post('/auth/reset-password', { token, password }),
  changePassword: (input: ChangePasswordInput) => http.post('/auth/change-password', input),
  deletionPlan: () => http.get<DeletionPlan>('/me/deletion').then(({ data }) => data),
  /** Longer than others: it first closes open payment pages at Stripe. */
  remove: (input: DeleteAccountInput) => http.post('/me/deletion', input, { timeout: 90_000 }),
  prepareExport: (password: string) => http.post('/me/export', { password }),
  /** A plain link, once prepared: the browser downloads it with its cookies. */
  exportUrl: '/api/me/export',
  update: (input: UpdateMeInput) => user(http.patch('/me', input)),
  uploadAvatar: (file: File) => user(http.putForm('/me/avatar', { file })),
  removeAvatar: () => user(http.delete('/me/avatar')),
};
