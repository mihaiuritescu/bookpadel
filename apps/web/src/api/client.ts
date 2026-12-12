import type { ApiErrorBody, ErrorCode } from '@bookpadel/shared';
import axios, { isAxiosError } from 'axios';

export const http = axios.create({ baseURL: '/api', timeout: 20_000 });

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | 'network',
    readonly fields: Record<string, string> = {},
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

function toApiError(error: unknown): ApiError {
  if (isAxiosError<ApiErrorBody>(error) && error.response) {
    const details = error.response.data?.error;
    return details ? new ApiError(details.code, details.fields) : new ApiError('internal');
  }
  return new ApiError('network');
}

let onSessionLost = () => {};
export const whenSessionLost = (handler: () => void) => {
  onSessionLost = handler;
};

http.interceptors.response.use(undefined, (error: unknown) => {
  const apiError = toApiError(error);
  if (apiError.code === 'unauthenticated') onSessionLost();
  throw apiError;
});
