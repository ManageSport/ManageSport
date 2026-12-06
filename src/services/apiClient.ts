/**
 * SportHub Core HTTP Client
 * - Base URL from VITE_API_BASE_URL (defaults to http://localhost:8000/api/v1)
 * - localStorage token management (sporthub_access_token, sporthub_refresh_token)
 * - Automatic Bearer Authorization header
 * - Automatic UUID v4 Idempotency-Key for mutating booking/payment endpoints
 * - Automatic 401 TOKEN_EXPIRED refresh interceptor with concurrent deduplication
 * - Standardized ApiError with Vietnamese error message mapping & envelope unwrapping
 */

const DEFAULT_API_BASE_URL = 'http://localhost:8000/api/v1';

export const ACCESS_TOKEN_STORAGE_KEY = 'sporthub_access_token';
export const REFRESH_TOKEN_STORAGE_KEY = 'sporthub_refresh_token';

export const API_BASE_URL: string = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || DEFAULT_API_BASE_URL
).replace(/\/+$/, '');

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function getApiOriginUrl(): string {
  return API_BASE_URL.replace(/\/api\/v\d+$/i, '');
}

// ---------------------------------------------------------------------------
// Envelope & Request Types
// ---------------------------------------------------------------------------

export interface ApiMeta {
  timestamp: string;
  trace_id: string;
}

export interface ApiPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface ApiSuccessEnvelope<T, P = ApiPagination> {
  success: true;
  data: T;
  pagination?: P;
  meta?: ApiMeta;
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
  details?: unknown;
  trace_id?: string;
}

export interface ApiErrorEnvelope {
  success: false;
  error?: ApiErrorBody;
  detail?: unknown;
}

export type QueryParamValue = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryParamValue>;

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiRequestOptions {
  method?: HttpMethod;
  query?: QueryParams;
  body?: unknown;
  /** Pre-serialized raw body string (useful for HMAC-signed webhook payloads). */
  rawBody?: string;
  headers?: Record<string, string>;
  /** Skip attaching Authorization header and skip 401 token refresh. */
  skipAuth?: boolean;
  /** Force attaching a generated Idempotency-Key header. */
  idempotent?: boolean;
  /** Explicit Idempotency-Key to send (reused on 401 retry). */
  idempotencyKey?: string;
  /** AbortSignal for request cancellation. */
  signal?: AbortSignal;
  /** Override base URL (e.g., for /health outside /api/v1). */
  baseUrl?: string;
}

export interface ApiEnvelopeResult<T, P = ApiPagination> {
  data: T;
  pagination?: P;
  meta?: ApiMeta;
  status: number;
  headers: Headers;
}

// ---------------------------------------------------------------------------
// Error Messages & ApiError Class
// ---------------------------------------------------------------------------

const ERROR_CODE_MESSAGES: Record<string, string> = {
  // 401 Authentication
  TOKEN_EXPIRED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  UNAUTHORIZED: 'Bạn cần đăng nhập để thực hiện thao tác này.',
  INVALID_TOKEN: 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.',
  TOKEN_REVOKED: 'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.',
  INVALID_CREDENTIALS: 'Số điện thoại/email hoặc mật khẩu không đúng.',
  INVALID_SIGNATURE: 'Chữ ký xác thực giao dịch không hợp lệ.',

  // 403 Authorization
  INSUFFICIENT_PERMISSION: 'Bạn không có quyền thực hiện thao tác này.',
  ACCOUNT_DISABLED: 'Tài khoản đã bị vô hiệu hóa hoặc khóa.',
  FACILITY_ACCESS_DENIED: 'Bạn không có quyền truy cập cơ sở này.',

  // 404 Not Found
  RESOURCE_NOT_FOUND: 'Không tìm thấy dữ liệu yêu cầu.',

  // 409 Conflict
  BOOKING_CONFLICT: 'Khung giờ này bị trùng với lịch đặt sân hiện có.',
  SLOT_ALREADY_BOOKED:
    'Khung giờ vừa bị người khác giữ chỗ hoặc đặt trước. Vui lòng chọn khung giờ khác.',
  COMPOSITE_COURT_CONFLICT: 'Sân ghép hoặc sân con liên quan đang có lịch trùng trong khung giờ này.',
  COURT_UNDER_MAINTENANCE: 'Sân đang bảo trì hoặc có sự kiện trong khung giờ này.',
  PRICING_RULE_OVERLAP:
    'Khung giờ của quy tắc giá bị trùng với một quy tắc giá đang hoạt động khác.',
  RECURRING_CONFLICT: 'Một hoặc nhiều buổi trong lịch định kỳ bị trùng lịch.',
  BOOKING_HOLD_EXPIRED:
    'Đơn giữ chỗ đã quá thời gian thanh toán (10 phút) và bị tự động giải phóng.',
  INVALID_BOOKING_STATUS: 'Trạng thái đơn đặt sân hiện tại không cho phép thao tác này.',
  PAYMENT_INCOMPLETE: 'Đơn đặt sân vẫn còn số tiền chưa thanh toán.',
  INSUFFICIENT_STOCK: 'Số lượng sản phẩm trong kho không đủ.',
  PRODUCT_INACTIVE: 'Sản phẩm này hiện đang ngừng bán.',
  PHONE_ALREADY_EXISTS: 'Số điện thoại này đã được đăng ký.',
  EMAIL_ALREADY_EXISTS: 'Email này đã được sử dụng bởi tài khoản khác.',
  VOUCHER_CODE_EXISTS: 'Mã giảm giá này đã tồn tại.',
  IDEMPOTENCY_KEY_REUSED: 'Yêu cầu bị trùng khóa định danh với dữ liệu khác.',
  NOTHING_TO_PAY: 'Đơn đặt sân đã được thanh toán đủ.',
  NOTHING_TO_REFUND: 'Đơn đặt sân không còn khoản tiền nào có thể hoàn.',

  // 422 Unprocessable Entity
  VOUCHER_NOT_APPLICABLE: 'Mã giảm giá không hợp lệ hoặc không đủ điều kiện áp dụng.',
  VALIDATION_ERROR: 'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại.',
  INVALID_TIME_RANGE: 'Khoảng thời gian đã chọn không hợp lệ.',
  CANCELLATION_WINDOW_EXPIRED:
    'Đã quá mốc thời gian cho phép tự đổi/hủy lịch trước giờ chơi. Vui lòng liên hệ cơ sở.',
  RESCHEDULE_LIMIT_REACHED: 'Đơn đặt sân đã hết số lần đổi lịch cho phép.',
  RESCHEDULE_WINDOW_INVALID: 'Ngày đổi lịch mới vượt quá phạm vi cho phép.',
  AMOUNT_EXCEEDED: 'Số tiền thanh toán vượt quá giá trị còn lại của đơn.',
  REFUND_AMOUNT_EXCEEDED: 'Số tiền hoàn vượt quá số tiền đã thu chưa hoàn.',
  PRICING_RULE_NOT_FOUND: 'Chưa có bảng giá áp dụng cho khung giờ đã chọn.',
  COURT_NOT_IN_FACILITY: 'Sân đã chọn không thuộc cơ sở hiện tại.',
  CUSTOMER_REQUIRED: 'Vui lòng cung cấp thông tin khách hàng cho đơn đặt sân.',
  DUPLICATE_ITEM: 'Có khung giờ bị trùng lặp trong yêu cầu đặt sân.',
  AMOUNT_MISMATCH: 'Số tiền chuyển khoản không khớp với yêu cầu.',
  INVALID_WEBHOOK_PAYLOAD: 'Dữ liệu webhook thanh toán không hợp lệ.',
  OLD_PASSWORD_REQUIRED: 'Vui lòng nhập mật khẩu hiện tại.',
  INVALID_PASSWORD: 'Mật khẩu hiện tại không đúng.',
  NEW_PASSWORD_REQUIRED: 'Vui lòng nhập mật khẩu mới.',
  MISSING_IDEMPOTENCY_KEY: 'Thiếu mã chống trùng lặp yêu cầu (Idempotency-Key).',

  // 429 Too Many Requests / Hold Limit
  HOLD_LIMIT_EXCEEDED:
    'Bạn đã vượt quá giới hạn số đơn giữ chỗ cùng lúc. Vui lòng thanh toán hoặc hủy bớt đơn cũ.',
  MAX_ACTIVE_HOLDS_EXCEEDED:
    'Bạn đang có quá nhiều đơn giữ chỗ chưa thanh toán. Vui lòng thanh toán hoặc hủy bớt đơn cũ.',
  RATE_LIMIT_EXCEEDED: 'Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau ít phút.',

  // 5xx / Network
  INTERNAL_ERROR: 'Hệ thống gặp sự cố ngoài dự kiến. Vui lòng thử lại sau.',
  NETWORK_ERROR: 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng.',
};

const STATUS_FALLBACK_MESSAGES: Record<number, string> = {
  400: 'Yêu cầu không hợp lệ. Vui lòng kiểm tra lại thông tin.',
  401: 'Phiên đăng nhập đã hết hạn hoặc chưa đăng nhập. Vui lòng đăng nhập lại.',
  403: 'Bạn không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy dữ liệu yêu cầu.',
  409: 'Dữ liệu bị xung đột hoặc khung giờ đã có người đặt.',
  422: 'Dữ liệu không hợp lệ hoặc không thỏa mãn điều kiện nghiệp vụ.',
  429: 'Vượt quá giới hạn thao tác/giữ chỗ cho phép. Vui lòng thử lại sau.',
  500: 'Lỗi máy chủ nội bộ. Vui lòng thử lại sau.',
  502: 'Máy chủ phản hồi không hợp lệ. Vui lòng thử lại sau.',
  503: 'Hệ thống đang bảo trì hoặc quá tải. Vui lòng thử lại sau.',
  504: 'Quá thời gian kết nối đến máy chủ. Vui lòng thử lại.',
};

const GENERIC_ENGLISH_MESSAGES = new Set([
  'unauthorized',
  'forbidden',
  'not found',
  'conflict',
  'bad request',
  'unprocessable entity',
  'too many requests',
  'internal server error',
  'service unavailable',
  'gateway timeout',
  'not authenticated',
]);

const FORCE_LOCALIZED_ERROR_CODES = new Set([
  'ACCOUNT_DISABLED',
  'FACILITY_ACCESS_DENIED',
  'TOKEN_REVOKED',
]);

export function getFriendlyErrorMessage(
  status: number,
  code: string,
  serverMessage?: string,
): string {
  const normalizedCode = code.trim().toUpperCase();
  const trimmedServer = serverMessage?.trim();

  if (FORCE_LOCALIZED_ERROR_CODES.has(normalizedCode) && ERROR_CODE_MESSAGES[normalizedCode]) {
    return ERROR_CODE_MESSAGES[normalizedCode];
  }

  // Preserve specific, contextual messages from backend (e.g. exact stock/min-order/time conflict details)
  // while replacing empty or generic English HTTP messages with friendly Vietnamese equivalents.
  if (trimmedServer && !GENERIC_ENGLISH_MESSAGES.has(trimmedServer.toLowerCase())) {
    return trimmedServer;
  }

  return (
    ERROR_CODE_MESSAGES[normalizedCode] ||
    STATUS_FALLBACK_MESSAGES[status] ||
    'Đã xảy ra lỗi khi gọi máy chủ. Vui lòng thử lại.'
  );
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly traceId?: string;
  readonly rawMessage?: string;
  readonly isNetworkError: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    traceId?: string,
    rawMessage?: string,
    isNetworkError = false,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.traceId = traceId;
    this.rawMessage = rawMessage;
    this.isNetworkError = isNetworkError;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

// ---------------------------------------------------------------------------
// Auth Token Storage (localStorage / sessionStorage) & onAuthLost Callback
// ---------------------------------------------------------------------------

export type TokenStorageKind = 'local' | 'session';

let memoryAccessToken: string | null = null;
let memoryRefreshToken: string | null = null;
let preferredStorageKind: TokenStorageKind = 'local';
let primaryAuthLostCallback: (() => void) | null = null;
const authLostListeners = new Set<() => void>();

function getWebStorage(kind: TokenStorageKind): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function safeGetItem(storage: Storage | null, key: string): string | null {
  if (!storage) return null;
  try {
    const val = storage.getItem(key);
    return val && val.trim().length > 0 ? val : null;
  } catch {
    return null;
  }
}

function safeSetItem(storage: Storage | null, key: string, value: string | null): void {
  if (!storage) return;
  try {
    if (value === null || value === '') {
      storage.removeItem(key);
    } else {
      storage.setItem(key, value);
    }
  } catch {
    // Ignore storage write errors (private mode / quota)
  }
}

/**
 * Detect which browser storage currently holds active auth tokens.
 * Falls back to `preferredStorageKind` when no tokens are persisted yet.
 */
export function getActiveTokenStorageKind(): TokenStorageKind {
  const local = getWebStorage('local');
  if (
    safeGetItem(local, ACCESS_TOKEN_STORAGE_KEY) ||
    safeGetItem(local, REFRESH_TOKEN_STORAGE_KEY)
  ) {
    return 'local';
  }
  const session = getWebStorage('session');
  if (
    safeGetItem(session, ACCESS_TOKEN_STORAGE_KEY) ||
    safeGetItem(session, REFRESH_TOKEN_STORAGE_KEY)
  ) {
    return 'session';
  }
  return preferredStorageKind;
}

export function isRememberMeSession(): boolean {
  return getActiveTokenStorageKind() === 'local';
}

function readStorage(key: string): string | null {
  const fromLocal = safeGetItem(getWebStorage('local'), key);
  if (fromLocal) return fromLocal;
  const fromSession = safeGetItem(getWebStorage('session'), key);
  if (fromSession) return fromSession;
  return key === ACCESS_TOKEN_STORAGE_KEY ? memoryAccessToken : memoryRefreshToken;
}

function writeStorage(key: string, value: string | null, kind?: TokenStorageKind): void {
  if (key === ACCESS_TOKEN_STORAGE_KEY) {
    memoryAccessToken = value;
  } else if (key === REFRESH_TOKEN_STORAGE_KEY) {
    memoryRefreshToken = value;
  }

  if (value === null || value === '') {
    safeSetItem(getWebStorage('local'), key, null);
    safeSetItem(getWebStorage('session'), key, null);
    return;
  }

  const targetKind = kind ?? getActiveTokenStorageKind();
  const otherKind: TokenStorageKind = targetKind === 'local' ? 'session' : 'local';
  preferredStorageKind = targetKind;
  safeSetItem(getWebStorage(targetKind), key, value);
  safeSetItem(getWebStorage(otherKind), key, null);
}

export function getAccessToken(): string | null {
  const token = readStorage(ACCESS_TOKEN_STORAGE_KEY);
  return token && token.trim().length > 0 ? token : null;
}

export function getRefreshToken(): string | null {
  const token = readStorage(REFRESH_TOKEN_STORAGE_KEY);
  return token && token.trim().length > 0 ? token : null;
}

export function setAccessToken(token: string | null, rememberMe?: boolean): void {
  const kind: TokenStorageKind | undefined =
    rememberMe === undefined ? undefined : rememberMe ? 'local' : 'session';
  writeStorage(ACCESS_TOKEN_STORAGE_KEY, token?.trim() || null, kind);
}

export function setRefreshToken(token: string | null, rememberMe?: boolean): void {
  const kind: TokenStorageKind | undefined =
    rememberMe === undefined ? undefined : rememberMe ? 'local' : 'session';
  writeStorage(REFRESH_TOKEN_STORAGE_KEY, token?.trim() || null, kind);
}

export interface AuthTokenPair {
  accessToken: string;
  refreshToken?: string | null;
  rememberMe?: boolean;
}

export function setAuthTokens(tokens: AuthTokenPair, rememberMe?: boolean): void {
  const effectiveRemember = rememberMe ?? tokens.rememberMe;
  const targetKind: TokenStorageKind =
    effectiveRemember === undefined
      ? getActiveTokenStorageKind()
      : effectiveRemember
        ? 'local'
        : 'session';

  preferredStorageKind = targetKind;
  writeStorage(ACCESS_TOKEN_STORAGE_KEY, tokens.accessToken?.trim() || null, targetKind);
  if (tokens.refreshToken !== undefined) {
    writeStorage(REFRESH_TOKEN_STORAGE_KEY, tokens.refreshToken?.trim() || null, targetKind);
  }
}

export function clearAuthTokens(): void {
  memoryAccessToken = null;
  memoryRefreshToken = null;
  safeSetItem(getWebStorage('local'), ACCESS_TOKEN_STORAGE_KEY, null);
  safeSetItem(getWebStorage('local'), REFRESH_TOKEN_STORAGE_KEY, null);
  safeSetItem(getWebStorage('session'), ACCESS_TOKEN_STORAGE_KEY, null);
  safeSetItem(getWebStorage('session'), REFRESH_TOKEN_STORAGE_KEY, null);
}

export function hasAuthTokens(): boolean {
  return Boolean(getAccessToken() || getRefreshToken());
}

/**
 * Set (or clear) the primary callback invoked when token refresh fails
 * so SportHubContext can cleanly reset to GUEST mode.
 */
export function setOnAuthLost(callback: (() => void) | null): void {
  primaryAuthLostCallback = callback;
}

/**
 * Subscribe an additional listener for auth-lost events. Returns an unsubscribe function.
 */
export function onAuthLost(callback: () => void): () => void {
  authLostListeners.add(callback);
  return () => {
    authLostListeners.delete(callback);
  };
}

function notifyAuthLost(): void {
  if (primaryAuthLostCallback) {
    try {
      primaryAuthLostCallback();
    } catch {
      // Do not allow listener errors to mask the auth error
    }
  }
  for (const listener of authLostListeners) {
    try {
      listener();
    } catch {
      // Ignore individual listener errors
    }
  }
}

// ---------------------------------------------------------------------------
// Idempotency Key Generation & Route Matching
// ---------------------------------------------------------------------------

export function generateIdempotencyKey(): string {
  if (typeof globalThis.crypto !== 'undefined') {
    if (typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    if (typeof globalThis.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = (Math.random() * 16) | 0;
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

function normalizePath(path: string): string {
  const withoutQuery = path.split('?')[0] || '';
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function shouldAttachIdempotencyKey(method: HttpMethod, path: string): boolean {
  if (method !== 'POST') {
    return false;
  }
  const normalized = normalizePath(path);
  return (
    normalized === '/bookings' ||
    normalized === '/bookings/recurring' ||
    /^\/bookings\/[^/]+\/payments$/.test(normalized)
  );
}

// ---------------------------------------------------------------------------
// URL Builder, JSON Parsing & Error Extraction
// ---------------------------------------------------------------------------

function buildRequestUrl(path: string, query?: QueryParams, baseUrl?: string): string {
  const cleanBase = (baseUrl ?? API_BASE_URL).replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  let url = /^https?:\/\//i.test(path) ? path : `${cleanBase}${cleanPath}`;

  if (query) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) {
        continue;
      }
      searchParams.set(key, String(value));
    }
    const qs = searchParams.toString();
    if (qs) {
      url += url.includes('?') ? `&${qs}` : `?${qs}`;
    }
  }
  return url;
}

async function safeParseJson(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return null;
  }
  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();
  if (!text) {
    return null;
  }
  if (contentType.includes('application/json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  return text;
}

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'INSUFFICIENT_PERMISSION';
    case 404:
      return 'RESOURCE_NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 422:
      return 'VALIDATION_ERROR';
    case 429:
      return 'RATE_LIMIT_EXCEEDED';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'API_ERROR';
  }
}

interface ParsedErrorInfo {
  code: string;
  message?: string;
  details?: unknown;
  traceId?: string;
}

function extractErrorInfo(status: number, body: unknown, response?: Response): ParsedErrorInfo {
  const headerTraceId = response?.headers.get('x-trace-id') || undefined;

  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (record.error && typeof record.error === 'object') {
      const errObj = record.error as ApiErrorBody;
      return {
        code: typeof errObj.code === 'string' && errObj.code ? errObj.code : defaultCodeForStatus(status),
        message: typeof errObj.message === 'string' ? errObj.message : undefined,
        details: errObj.details,
        traceId: typeof errObj.trace_id === 'string' ? errObj.trace_id : headerTraceId,
      };
    }
    if (typeof record.detail === 'string') {
      return {
        code: defaultCodeForStatus(status),
        message: record.detail,
        traceId: headerTraceId,
      };
    }
    if (Array.isArray(record.detail)) {
      return {
        code: 'VALIDATION_ERROR',
        details: record.detail,
        traceId: headerTraceId,
      };
    }
  }

  return {
    code: defaultCodeForStatus(status),
    message: typeof body === 'string' ? body : undefined,
    traceId: headerTraceId,
  };
}

function isSuccessEnvelope(payload: unknown): payload is ApiSuccessEnvelope<unknown, unknown> {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'success' in payload &&
    (payload as Record<string, unknown>).success === true &&
    'data' in payload
  );
}

// ---------------------------------------------------------------------------
// 401 TOKEN_EXPIRED Refresh Interceptor (Deduplicated In-Flight Promise)
// ---------------------------------------------------------------------------

const AUTH_BYPASS_PATHS = new Set([
  '/auth/login',
  '/auth/refresh',
  '/auth/register',
  '/auth/logout',
]);

const NON_REFRESHABLE_401_CODES = new Set([
  'INVALID_CREDENTIALS',
  'ACCOUNT_DISABLED',
  'TOKEN_REVOKED',
  'INVALID_SIGNATURE',
]);

let inFlightRefreshPromise: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  const activeStorageKind = getActiveTokenStorageKind();
  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    clearAuthTokens();
    notifyAuthLost();
    throw new ApiError(401, 'TOKEN_EXPIRED', getFriendlyErrorMessage(401, 'TOKEN_EXPIRED'));
  }

  inFlightRefreshPromise = (async () => {
    try {
      const response = await fetch(buildRequestUrl('/auth/refresh'), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      const parsed = await safeParseJson(response);
      if (!response.ok) {
        const info = extractErrorInfo(response.status, parsed, response);
        throw new ApiError(
          response.status,
          info.code,
          getFriendlyErrorMessage(response.status, info.code, info.message),
          info.details,
          info.traceId,
          info.message,
        );
      }

      const data = isSuccessEnvelope(parsed)
        ? (parsed.data as Record<string, unknown>)
        : (parsed as Record<string, unknown> | null);

      const nextAccessToken =
        data && typeof data.access_token === 'string' && data.access_token.trim().length > 0
          ? data.access_token.trim()
          : null;
      const nextRefreshToken =
        data && typeof data.refresh_token === 'string' && data.refresh_token.trim().length > 0
          ? data.refresh_token.trim()
          : undefined;

      if (!nextAccessToken) {
        throw new ApiError(401, 'INVALID_TOKEN', getFriendlyErrorMessage(401, 'INVALID_TOKEN'));
      }

      // Save both new access_token and rotated refresh_token in the SAME active storage
      setAuthTokens(
        {
          accessToken: nextAccessToken,
          ...(nextRefreshToken !== undefined ? { refreshToken: nextRefreshToken } : {}),
        },
        activeStorageKind === 'local',
      );

      return nextAccessToken;
    } catch (error) {
      clearAuthTokens();
      notifyAuthLost();
      if (error instanceof ApiError) {
        throw error;
      }
      throw new ApiError(
        401,
        'TOKEN_EXPIRED',
        getFriendlyErrorMessage(401, 'TOKEN_EXPIRED'),
        undefined,
        undefined,
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      inFlightRefreshPromise = null;
    }
  })();

  return inFlightRefreshPromise;
}

// ---------------------------------------------------------------------------
// Core Request Execution
// ---------------------------------------------------------------------------

async function executeRequest<T, P = ApiPagination>(
  path: string,
  options: ApiRequestOptions = {},
  retried = false,
  resolvedIdempotencyKey?: string,
  overrideAccessToken?: string,
): Promise<ApiEnvelopeResult<T, P>> {
  const method: HttpMethod = options.method ?? 'GET';
  const normalizedPath = normalizePath(path);
  const url = buildRequestUrl(path, options.query, options.baseUrl);

  const headers = new Headers(options.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  let bodyToSend: BodyInit | undefined;
  if (options.rawBody !== undefined) {
    bodyToSend = options.rawBody;
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
  } else if (options.body !== undefined) {
    if (options.body instanceof FormData || typeof options.body === 'string') {
      bodyToSend = options.body;
    } else {
      bodyToSend = JSON.stringify(options.body);
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
    }
  }

  if (!options.skipAuth) {
    const token = overrideAccessToken ?? getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let idempotencyKeyToUse = resolvedIdempotencyKey ?? options.idempotencyKey;
  if (
    !idempotencyKeyToUse &&
    !headers.has('Idempotency-Key') &&
    (options.idempotent || shouldAttachIdempotencyKey(method, normalizedPath))
  ) {
    idempotencyKeyToUse = generateIdempotencyKey();
  }
  if (idempotencyKeyToUse && !headers.has('Idempotency-Key')) {
    headers.set('Idempotency-Key', idempotencyKeyToUse);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: bodyToSend,
      signal: options.signal,
    });
  } catch (networkErr) {
    if (networkErr instanceof DOMException && networkErr.name === 'AbortError') {
      throw networkErr;
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      getFriendlyErrorMessage(0, 'NETWORK_ERROR'),
      undefined,
      undefined,
      networkErr instanceof Error ? networkErr.message : String(networkErr),
      true,
    );
  }

  const parsed = await safeParseJson(response);

  if (!response.ok) {
    const info = extractErrorInfo(response.status, parsed, response);

    const canAttemptRefresh =
      response.status === 401 &&
      !retried &&
      !options.skipAuth &&
      !AUTH_BYPASS_PATHS.has(normalizedPath) &&
      Boolean(getRefreshToken()) &&
      (info.code === 'TOKEN_EXPIRED' || !NON_REFRESHABLE_401_CODES.has(info.code));

    if (canAttemptRefresh) {
      const freshAccessToken = await refreshAccessToken();
      return executeRequest<T, P>(path, options, true, idempotencyKeyToUse, freshAccessToken);
    }

    if (
      !options.skipAuth &&
      !AUTH_BYPASS_PATHS.has(normalizedPath) &&
      ((response.status === 401 && info.code === 'TOKEN_REVOKED') ||
        (response.status === 403 && info.code === 'ACCOUNT_DISABLED'))
    ) {
      clearAuthTokens();
      notifyAuthLost();
    }

    throw new ApiError(
      response.status,
      info.code,
      getFriendlyErrorMessage(response.status, info.code, info.message),
      info.details,
      info.traceId,
      info.message,
    );
  }

  if (isSuccessEnvelope(parsed)) {
    return {
      data: parsed.data as T,
      pagination: parsed.pagination as P | undefined,
      meta: parsed.meta,
      status: response.status,
      headers: response.headers,
    };
  }

  return {
    data: parsed as T,
    status: response.status,
    headers: response.headers,
  };
}

/**
 * Execute an API request and return the full envelope ({ data, pagination, meta, status, headers }).
 */
export async function apiRequestEnvelope<T, P = ApiPagination>(
  path: string,
  options?: ApiRequestOptions,
): Promise<ApiEnvelopeResult<T, P>> {
  return executeRequest<T, P>(path, options);
}

/**
 * Execute an API request and unwrap `{ success: true, data, meta }` cleanly, returning `data`.
 */
export async function apiRequest<T>(path: string, options?: ApiRequestOptions): Promise<T> {
  const result = await executeRequest<T>(path, options);
  return result.data;
}

// ---------------------------------------------------------------------------
// Ergonomic Client Facade
// ---------------------------------------------------------------------------

export const apiClient = {
  baseUrl: API_BASE_URL,
  request: apiRequest,
  requestEnvelope: apiRequestEnvelope,

  get<T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'GET' });
  },

  post<T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>,
  ): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'POST', body });
  },

  patch<T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>,
  ): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'PATCH', body });
  },

  put<T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>,
  ): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'PUT', body });
  },

  delete<T>(path: string, options?: Omit<ApiRequestOptions, 'method'>): Promise<T> {
    return apiRequest<T>(path, { ...options, method: 'DELETE' });
  },

  getAccessToken,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
  setAuthTokens,
  clearAuthTokens,
  hasAuthTokens,
  setOnAuthLost,
  onAuthLost,
  generateIdempotencyKey,
};

export default apiClient;
