import type { ApiErrorBody, ErrorCode } from '@bookpadel/shared';

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | 'network',
    readonly fields: Record<string, string> = {},
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

let onSessionLost = () => {};
export const whenSessionLost = (handler: () => void) => {
  onSessionLost = handler;
};

interface Options {
  params?: object;
  /** In milliseconds. */
  timeout?: number;
}
type Query = Record<string, string | number | boolean | null | undefined>;

const BASE = '/api';
const DEFAULT_TIMEOUT = 20_000;

/** A small wrapper over fetch: JSON in, JSON out, and every failure becomes an ApiError. */
async function send<T>(method: string, url: string, body?: unknown, options: Options = {}): Promise<{ data: T }> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries((options.params ?? {}) as Query)) {
    if (value !== undefined && value !== null) query.set(key, String(value));
  }
  const address = `${BASE}${url}${query.size > 0 ? `?${query}` : ''}`;
  const isForm = body instanceof FormData;

  let response: Response;
  try {
    response = await fetch(address, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(body !== undefined && !isForm && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeout ?? DEFAULT_TIMEOUT),
    });
  } catch {
    throw new ApiError('network');
  }

  const isJson = response.headers.get('content-type')?.includes('json') ?? false;
  const data = (isJson ? await response.json().catch(() => undefined) : undefined) as T;
  if (!response.ok) {
    const details = (data as ApiErrorBody | undefined)?.error;
    const error = details ? new ApiError(details.code, details.fields) : new ApiError('internal');
    if (error.code === 'unauthenticated') onSessionLost();
    throw error;
  }
  return { data };
}

const form = (fields: Record<string, string | Blob>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
};

export const http = {
  get: <T = unknown>(url: string, options?: Options) => send<T>('GET', url, undefined, options),
  delete: <T = unknown>(url: string, options?: Options) => send<T>('DELETE', url, undefined, options),
  post: <T = unknown>(url: string, body?: unknown, options?: Options) => send<T>('POST', url, body, options),
  put: <T = unknown>(url: string, body?: unknown, options?: Options) => send<T>('PUT', url, body, options),
  patch: <T = unknown>(url: string, body?: unknown, options?: Options) => send<T>('PATCH', url, body, options),
  postForm: <T = unknown>(url: string, fields: Record<string, string | Blob>, options?: Options) => send<T>('POST', url, form(fields), options),
  putForm: <T = unknown>(url: string, fields: Record<string, string | Blob>, options?: Options) => send<T>('PUT', url, form(fields), options),
};
