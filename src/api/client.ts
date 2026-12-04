/**
 * Axios instance for cargo-backend, with the same behaviour as the web app's
 * `httpClient.ts`:
 *  - attaches `Authorization: Bearer <jwt>` (token held in memory, persisted by authStorage)
 *  - short-circuits requests when the token has already expired
 *  - detects cargo-backend's session errors (401, or 400/403 with its token messages)
 *    and notifies the store so the user is sent back to sign in
 *  - retries GETs on network errors / 408 / 429 / 5xx gateway errors
 *  - turns every failure into an `ApiError` with a human message
 */
import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { API_BASE_URL, READ_TIMEOUT_MS, RETRY_DELAYS_MS, WRITE_TIMEOUT_MS } from "@/config/env";
import { isTokenValid } from "@/utils/jwt";

declare module "axios" {
  interface AxiosRequestConfig {
    /** Set for the login call — no token to attach, and its 401 must not end a session. */
    skipAuth?: boolean;
    /** Internal retry counter for GETs. */
    retryCount?: number;
    /** Set by the request interceptor so logs can show how long a call took. */
    startedAt?: number;
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const NETWORK_ERROR_STATUS = 0;
const RETRYABLE_STATUSES = new Set([NETWORK_ERROR_STATUS, 408, 429, 502, 503, 504]);
const SESSION_EXPIRED_MESSAGE = "Your session has expired. Please sign in again.";
const SESSION_ERROR_MESSAGES = new Set([
  "Unauthorized. Please login",
  "Invalid token. Please login again",
  "Token has expired. Please login again",
]);

let accessToken: string | null = null;
let sessionExpiredHandler: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

/** Wired up once by the store (see `src/store/index.ts`) — avoids an import cycle. */
export function setSessionExpiredHandler(handler: () => void): void {
  sessionExpiredHandler = handler;
}

function notifySessionExpired() {
  if (!accessToken) return;
  accessToken = null;
  sessionExpiredHandler?.();
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: READ_TIMEOUT_MS,
  headers: { Accept: "application/json", "Content-Type": "application/json" },
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const method = (config.method ?? "get").toLowerCase();
  if (method !== "get") config.timeout = WRITE_TIMEOUT_MS;
  else config.headers.set("Cache-Control", "no-cache");
  if (!config.skipAuth) {
    if (!isTokenValid(accessToken)) {
      notifySessionExpired();
      return Promise.reject(new ApiError(SESSION_EXPIRED_MESSAGE, 401));
    }
    config.headers.set("Authorization", `Bearer ${accessToken}`);
  }
  config.startedAt = Date.now();
  logRequest(config);
  return config;
});

// ---------------------------------------------------------------------------
// Dev-only console logging of every API call (full URL, body, response, error)
// ---------------------------------------------------------------------------
const LOG_API = __DEV__;
const SENSITIVE_KEYS = new Set(["password", "confirmPassword", "newPassword", "oldPassword"]);

function fullUrl(config?: InternalAxiosRequestConfig): string {
  if (!config) return "(unknown url)";
  return axios.getUri(config);
}

function maskBody(body: unknown): unknown {
  let value = body;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return value; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE_KEYS.has(k) ? "***" : v])
  );
}

function maskHeaders(headers: unknown): Record<string, unknown> {
  const plain = (headers && typeof (headers as { toJSON?: () => unknown }).toJSON === "function"
    ? (headers as { toJSON: () => unknown }).toJSON()
    : headers ?? {}) as Record<string, unknown>;
  const out = { ...plain };
  const auth = out.Authorization ?? out.authorization;
  if (typeof auth === "string") out.Authorization = `${auth.slice(0, 20)}…`;
  delete out.authorization;
  return out;
}

function pretty(value: unknown): string {
  if (value === undefined) return "undefined";
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function elapsed(config?: InternalAxiosRequestConfig): string {
  return config?.startedAt ? `${Date.now() - config.startedAt}ms` : "?";
}

function logRequest(config: InternalAxiosRequestConfig) {
  if (!LOG_API) return;
  const method = (config.method ?? "get").toUpperCase();
  const retry = config.retryCount ? ` (retry ${config.retryCount})` : "";
  console.log(
    `
➡️  [API REQUEST] ${method} ${fullUrl(config)}${retry}` +
      `
   Base URL : ${config.baseURL ?? ""}` +
      `
   Endpoint : ${config.url ?? ""}` +
      `
   Params   : ${pretty(config.params)}` +
      `
   Headers  : ${pretty(maskHeaders(config.headers))}` +
      `
   Body     : ${pretty(maskBody(config.data))}`
  );
}

function logResponse(response: AxiosResponse) {
  if (!LOG_API) return;
  const { config } = response;
  console.log(
    `
✅ [API RESPONSE] ${(config.method ?? "get").toUpperCase()} ${fullUrl(config)}` +
      `
   Status   : ${response.status} ${response.statusText ?? ""} (${elapsed(config)})` +
      `
   Data     : ${pretty(response.data)}`
  );
}

function logError(error: AxiosError) {
  if (!LOG_API) return;
  const config = error.config;
  const res = error.response;
  console.log(
    `
❌ [API ERROR] ${(config?.method ?? "get").toUpperCase()} ${fullUrl(config)}` +
      `
   Base URL : ${config?.baseURL ?? ""}` +
      `
   Endpoint : ${config?.url ?? ""}` +
      `
   Status   : ${res ? `${res.status} ${res.statusText ?? ""}` : "no response"} (${elapsed(config)})` +
      `
   Code     : ${error.code ?? ""}` +
      `
   Message  : ${error.message}` +
      `
   Params   : ${pretty(config?.params)}` +
      `
   Body     : ${pretty(maskBody(config?.data))}` +
      `
   Resp Hdrs: ${pretty(res?.headers)}` +
      `
   Resp Data: ${pretty(res?.data)}`
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isSessionError(status: number, message: string): boolean {
  if (status === 401) return true;
  return (status === 400 || status === 403) && SESSION_ERROR_MESSAGES.has(message);
}

function toApiError(error: AxiosError<{ message?: string }>): ApiError {
  if (!error.response) {
    const timedOut = error.code === "ECONNABORTED" || error.code === "ETIMEDOUT";
    return new ApiError(
      timedOut
        ? "The server is taking too long to respond. Please try again."
        : "Couldn't reach the server. Check your connection and try again.",
      NETWORK_ERROR_STATUS
    );
  }
  const { status, data } = error.response;
  if (data?.message) return new ApiError(data.message, status);
  if (status >= 500) return new ApiError("The server ran into a problem. Please try again in a moment.", status);
  return new ApiError(`Request failed (${status}).`, status);
}

api.interceptors.response.use(
  (response) => {
    logResponse(response);
    return response;
  },
  async (error: unknown) => {
    if (error instanceof ApiError) {
      if (LOG_API) console.log(`\n❌ [API ERROR] ${error.status} ${error.message}`);
      throw error;
    }
    if (!axios.isAxiosError(error)) {
      if (LOG_API) console.log("\n❌ [API ERROR] non-axios error", error);
      throw new ApiError("Something went wrong. Please try again.", NETWORK_ERROR_STATUS);
    }
    logError(error);

    const apiError = toApiError(error as AxiosError<{ message?: string }>);
    const config = error.config;

    if (config && !config.skipAuth && isSessionError(apiError.status, apiError.message)) {
      notifySessionExpired();
      throw new ApiError(SESSION_EXPIRED_MESSAGE, 401);
    }

    const isRead = (config?.method ?? "get").toLowerCase() === "get";
    const attempt = config?.retryCount ?? 0;
    if (config && isRead && RETRYABLE_STATUSES.has(apiError.status) && attempt < RETRY_DELAYS_MS.length) {
      await sleep(RETRY_DELAYS_MS[attempt]);
      config.retryCount = attempt + 1;
      return api.request(config);
    }
    throw apiError;
  }
);

export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (err instanceof ApiError) return err.message;
  if (err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string") {
    return (err as { message: string }).message;
  }
  return fallback;
}
