import { unwrapApiResponse } from "@/lib/api-errors";

/**
 * Error thrown by apiFetch when the server answers with a non-2xx status.
 * Carries the status and the server's message so callers can show it or branch on the status.
 */
export class ApiRequestError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  retryAfter?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: unknown,
    retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfter = retryAfter;
  }
}

export interface ApiFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  cache?: RequestCache;
}

/**
 * Read an API response: parse JSON (tolerating empty bodies), throw ApiRequestError on a
 * non-2xx answer, otherwise unwrap the { data } envelope.
 * Exported for callers that already hold a Response (for example streaming or custom flows).
 */
export async function readApiResponse<T = unknown>(res: Response): Promise<T> {
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    payload = undefined;
  }

  if (!res.ok) {
    const body = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
    const message =
      (typeof body.message === "string" && body.message) ||
      (typeof body.error === "string" && body.error) ||
      `Request failed with status ${res.status}`;
    throw new ApiRequestError(
      message,
      res.status,
      typeof body.code === "string" ? body.code : undefined,
      body.details,
      typeof body.retryAfter === "number" ? body.retryAfter : undefined,
    );
  }

  return unwrapApiResponse<T>(payload);
}

/**
 * Single entry point for client components talking to /api routes.
 * - serialises the body as JSON and sets the Content-Type header
 * - throws ApiRequestError with the server message on failure
 * - unwraps the standard { data } success envelope
 */
export async function apiFetch<T = unknown>(
  url: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { method = "GET", body, signal, headers, cache } = options;
  const init: RequestInit = {};
  if (method !== "GET") init.method = method;
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json", ...headers };
    init.body = JSON.stringify(body);
  } else if (headers) {
    init.headers = headers;
  }
  if (signal) init.signal = signal;
  if (cache) init.cache = cache;

  const res = Object.keys(init).length === 0 ? await fetch(url) : await fetch(url, init);
  return readApiResponse<T>(res);
}

export function apiGet<T = unknown>(url: string, options?: Omit<ApiFetchOptions, "method" | "body">) {
  return apiFetch<T>(url, { ...options, method: "GET" });
}

export function apiPost<T = unknown>(url: string, body?: unknown, options?: Omit<ApiFetchOptions, "method" | "body">) {
  return apiFetch<T>(url, { ...options, method: "POST", body });
}

export function apiPut<T = unknown>(url: string, body?: unknown, options?: Omit<ApiFetchOptions, "method" | "body">) {
  return apiFetch<T>(url, { ...options, method: "PUT", body });
}

export function apiPatch<T = unknown>(url: string, body?: unknown, options?: Omit<ApiFetchOptions, "method" | "body">) {
  return apiFetch<T>(url, { ...options, method: "PATCH", body });
}

export function apiDelete<T = unknown>(url: string, options?: Omit<ApiFetchOptions, "method" | "body">) {
  return apiFetch<T>(url, { ...options, method: "DELETE" });
}
