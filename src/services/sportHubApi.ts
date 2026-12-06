/**
 * SportHub Typed API Service Layer
 * Covers all Groups 1-7 backend endpoints under /api/v1 using apiClient.
 */

import {
  apiClient,
  apiRequest,
  apiRequestEnvelope,
  clearAuthTokens,
  getApiOriginUrl,
  getRefreshToken,
  setAuthTokens,
  type ApiMeta,
  type ApiPagination,
  type QueryParams,
} from './apiClient';

// ---------------------------------------------------------------------------
// Shared Domain & Enum Types (matching backend/app/schemas.py & serializers.py)
// ---------------------------------------------------------------------------

export type ApiSportType = 'FOOTBALL' | 'BADMINTON' | 'PICKLEBALL' | 'TENNIS';
export type ApiDayType = 'WEEKDAY' | 'WEEKEND' | 'HOLIDAY';
export type ApiFacilityStatus = 'ACTIVE' | 'INACTIVE';
export type ApiCourtStatus = 'ACTIVE' | 'MAINTENANCE' | 'RETIRED' | 'INACTIVE';
export type ApiDiscountType = 'FIXED' | 'PERCENT' | 'FIXED_AMOUNT' | 'PERCENTAGE';
export type ApiBookingSource = 'ONLINE' | 'WALK_IN';
export type ApiConflictStrategy = 'ALL_OR_NOTHING' | 'SKIP_CONFLICTS';
export type ApiPaymentProvider = 'VIETQR' | 'VNPAY' | 'MOMO' | 'CASH';
export type ApiWebhookProvider = 'VIETQR' | 'VNPAY' | 'MOMO';
export type ApiTransactionType = 'DEPOSIT' | 'FINAL' | 'REFUND';
export type ApiPaymentCreateTransactionType = 'DEPOSIT' | 'FINAL';
export type ApiPosCategory = 'DRINK' | 'RENTAL' | 'EQUIPMENT';

export type ApiUserRole =
  | 'CUSTOMER'
  | 'STAFF'
  | 'MANAGER'
  | 'BRANCH_MANAGER'
  | 'ADMIN'
  | 'SUPER_ADMIN';

export type ApiBookingStatus =
  | 'HOLDING'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'NO_SHOW';

export type ApiPaymentStatus =
  | 'UNPAID'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export type ApiPaymentTransactionStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED';

export type ApiAvailabilitySlotStatus =
  | 'AVAILABLE'
  | 'HOLDING'
  | 'BOOKED'
  | 'MAINTENANCE'
  | 'UNAVAILABLE'
  | 'PAST';

export interface PaginatedResult<T, P = ApiPagination> {
  items: T[];
  pagination: P;
  meta?: ApiMeta;
}

// ---------------------------------------------------------------------------
// Group 1: Auth & Users Types
// ---------------------------------------------------------------------------

export interface ApiAssignedFacility {
  facility_id: number;
  facility_name: string;
  role_in_facility: string;
}

export interface ApiUser {
  user_id: number;
  full_name: string;
  phone: string;
  email: string | null;
  role: ApiUserRole;
  membership_tier: string;
  facility_id: number | null;
  status: string;
  assigned_facilities?: ApiAssignedFacility[];
  permissions?: string[];
  created_at?: string | null;
}

export interface ApiAuthUser extends ApiUser {
  assigned_facilities: ApiAssignedFacility[];
  permissions: string[];
}

export interface LoginPayload {
  identifier?: string;
  /** @deprecated Legacy alias; normalized to `identifier` before sending. */
  phone?: string;
  password: string;
}

export interface RegisterPayload {
  full_name: string;
  phone: string;
  email?: string | null;
  password: string;
}

export interface UpdateMePayload {
  full_name?: string;
  email?: string | null;
  old_password?: string;
  current_password?: string;
  new_password?: string;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: ApiAuthUser;
}

export interface ApiRefreshResponse {
  access_token: string;
  refresh_token?: string;
  token_type: string;
  expires_in: number;
}

export type RefreshTokenResponse = ApiRefreshResponse;

export interface LogoutResponse {
  logged_out: boolean;
}

export interface AuthPersistOptions {
  /** Automatically persist received tokens into storage (default: true). */
  persistTokens?: boolean;
  /** Persist in localStorage (true) or sessionStorage (false). Defaults to true. */
  rememberMe?: boolean;
}

export interface ListUsersParams {
  facility_id?: number;
  role?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}

// ---------------------------------------------------------------------------
// Group 2: Facilities, Courts & Court Blocks Types
// ---------------------------------------------------------------------------

export interface ApiFacility {
  facility_id: number;
  name: string;
  address: string;
  open_time: string;
  close_time: string;
  slot_step_minutes: 30 | 60 | number;
  deposit_rate: number;
  deposit_rate_bps?: number;
  timezone?: string;
  amenities: string | null;
  status?: ApiFacilityStatus;
  created_at?: string | null;
}

export interface CreateFacilityPayload {
  name: string;
  address: string;
  open_time?: string;
  close_time?: string;
  slot_step_minutes?: 30 | 60;
  deposit_rate?: number;
  timezone?: string;
  amenities?: string | string[] | null;
  status?: ApiFacilityStatus;
}

export interface UpdateFacilityPayload {
  name?: string;
  address?: string;
  open_time?: string;
  close_time?: string;
  slot_step_minutes?: 30 | 60;
  deposit_rate?: number;
  timezone?: string;
  amenities?: string | string[] | null;
  status?: ApiFacilityStatus;
}

export interface ApiCourt {
  court_id: number;
  facility_id?: number;
  name: string;
  sport_type: ApiSportType;
  is_composite: boolean;
  status: ApiCourtStatus;
  child_court_ids?: number[];
  parent_court_ids?: number[];
}

export interface CreateCourtPayload {
  name: string;
  sport_type: ApiSportType;
  is_composite?: boolean;
  child_court_ids?: number[];
  status?: ApiCourtStatus;
}

export interface UpdateCourtPayload {
  name?: string;
  sport_type?: ApiSportType;
  is_composite?: boolean;
  child_court_ids?: number[];
  status?: ApiCourtStatus;
}

export interface ApiCourtBlock {
  block_id: number;
  court_id: number;
  court_name?: string;
  facility_id?: number;
  start_at: string;
  end_at: string;
  reason: string;
  created_by: number | null;
  created_at: string | null;
}

export interface ListCourtBlocksParams {
  court_id?: number;
  date?: string;
  date_from?: string;
  date_to?: string;
}

export interface CreateCourtBlockPayload {
  start_at: string;
  end_at: string;
  reason: string;
}

export interface DeleteCourtBlockResponse {
  block_id: number;
  deleted: boolean;
}

// ---------------------------------------------------------------------------
// Group 3: Availability, Pricing Rules & Vouchers Types
// ---------------------------------------------------------------------------

export interface AvailabilityParams {
  /** YYYY-MM-DD */
  date: string;
  sport_type?: ApiSportType;
}

export interface ApiAvailabilitySlot {
  start_time: string;
  end_time: string;
  status: ApiAvailabilitySlotStatus;
  price: number | null;
  reason?: string;
}

export interface ApiAvailabilityCourt {
  court_id: number;
  name: string;
  sport_type: ApiSportType;
  is_composite: boolean;
  status: ApiCourtStatus;
  child_court_ids?: number[];
  parent_court_ids?: number[];
  slots: ApiAvailabilitySlot[];
}

export interface ApiAvailabilityResponse {
  facility_id: number;
  facility_name: string;
  date: string;
  slot_step_minutes: number;
  courts: ApiAvailabilityCourt[];
}

export interface ApiPricingRule {
  rule_id: number;
  facility_id?: number;
  name: string;
  sport_type: ApiSportType;
  court_id: number | null;
  court_name: string | null;
  day_type: ApiDayType;
  start_time: string;
  end_time: string;
  price_per_hour: number;
  lighting_fee_per_hour: number;
  priority: number;
  is_active?: boolean;
  created_at?: string | null;
}

export interface ListPricingRulesParams {
  sport_type?: ApiSportType;
  day_type?: ApiDayType;
  include_inactive?: boolean;
}

export interface CreatePricingRulePayload {
  name: string;
  sport_type: ApiSportType;
  court_id?: number | null;
  day_type?: ApiDayType;
  start_time: string;
  end_time: string;
  price_per_hour: number;
  lighting_fee_per_hour?: number;
  priority?: number;
  is_active?: boolean;
}

export interface UpdatePricingRulePayload {
  name?: string;
  sport_type?: ApiSportType;
  court_id?: number | null;
  day_type?: ApiDayType;
  start_time?: string;
  end_time?: string;
  price_per_hour?: number;
  lighting_fee_per_hour?: number;
  priority?: number;
  is_active?: boolean;
}

export interface ApiVoucher {
  voucher_id: number;
  code: string;
  facility_id: number | null;
  name: string;
  discount_type: 'FIXED' | 'PERCENT';
  discount_value: number;
  max_discount: number | null;
  min_order_value: number;
  usage_limit: number | null;
  used_count: number;
  valid_from: string | null;
  valid_to: string | null;
  is_active: boolean;
}

export interface ListVouchersParams {
  facility_id?: number;
  active_only?: boolean;
  include_inactive?: boolean;
}

export interface CreateVoucherPayload {
  code: string;
  facility_id?: number | null;
  name: string;
  discount_type?: ApiDiscountType;
  discount_value: number;
  max_discount?: number | null;
  min_order_value?: number;
  usage_limit?: number | null;
  valid_from?: string | null;
  valid_to?: string | null;
  is_active?: boolean;
}

export interface DeleteVoucherResponse extends Partial<ApiVoucher> {
  voucher_id: number;
  deleted?: boolean;
  is_active?: boolean;
}

export interface BookingItemInput {
  court_id: number;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  start_time: string;
  /** HH:MM */
  end_time: string;
}

export interface ValidateVoucherPayload {
  code: string;
  facility_id: number;
  subtotal?: number;
  items?: BookingItemInput[];
}

export interface ApiVoucherValidation {
  valid: boolean;
  voucher_id: number;
  code: string;
  name: string;
  discount_type: 'FIXED' | 'PERCENT';
  discount_value: number;
  subtotal: number;
  discount_amount: number;
  final_amount: number;
}

export interface PreviewPricePayload {
  facility_id: number;
  items: BookingItemInput[];
  voucher_code?: string | null;
  source?: ApiBookingSource;
  deposit_rate?: number | null;
}

export interface ApiPriceSegment {
  court_id: number;
  court_name: string;
  date: string;
  segment: string;
  start_time: string;
  end_time: string;
  minutes: number;
  rule_name: string;
  unit_price_per_hour: number;
  lighting_fee: number;
  subtotal: number;
}

export interface ApiPriceItemTotal {
  court_id: number;
  court_name: string;
  date: string;
  start_time: string;
  end_time: string;
  total: number;
}

export interface ApiPricePreview {
  currency: string;
  facility_id: number;
  breakdown: ApiPriceSegment[];
  items: ApiPriceItemTotal[];
  court_subtotal: number;
  discount_amount: number;
  grand_total: number;
  voucher_code: string | null;
  deposit_rate: number;
  deposit_required: number;
}

// ---------------------------------------------------------------------------
// Group 4: Bookings Types
// ---------------------------------------------------------------------------

export interface ApiFirstSlotSummary {
  court_id: number;
  court_name: string;
  date: string;
  start_time: string;
  end_time: string;
}

export interface ApiBookingSummary {
  booking_id: number;
  booking_code: string;
  facility_id: number;
  customer_id: number | null;
  created_by: number | null;
  source: ApiBookingSource;
  booking_status: ApiBookingStatus;
  payment_status: ApiPaymentStatus;
  recurring_group_id: string | null;
  court_subtotal: number;
  service_subtotal: number;
  discount_amount: number;
  grand_total: number;
  deposit_required: number;
  paid_amount: number;
  refunded_amount: number;
  remaining_amount: number;
  hold_expires_at: string | null;
  note: string | null;
  voucher_code: string | null;
  slot_count: number;
  first_slot: ApiFirstSlotSummary | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ApiBookingSlotDetail {
  slot_id: number;
  court_id: number;
  court_name: string;
  date: string;
  start_time: string;
  end_time: string;
  slot_total: number;
  price_breakdown: ApiPriceSegment[];
}

export interface ApiBookingServiceItem {
  item_id: number;
  product_id: number | null;
  name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  created_by: number | null;
  created_at: string | null;
}

export interface ApiPayment {
  payment_id: number;
  booking_id: number;
  provider: ApiPaymentProvider;
  transaction_type: ApiTransactionType;
  amount: number;
  status: ApiPaymentTransactionStatus;
  provider_tx_id: string | null;
  paid_at: string | null;
  created_at: string | null;
  note: string | null;
}

export interface ApiBookingDetail extends ApiBookingSummary {
  slots: ApiBookingSlotDetail[];
  services: ApiBookingServiceItem[];
  payments: ApiPayment[];
}

export interface ListBookingsParams {
  facility_id?: number;
  customer_id?: number;
  status?: ApiBookingStatus | string;
  payment_status?: ApiPaymentStatus | string;
  source?: ApiBookingSource;
  date_from?: string;
  date_to?: string;
  page?: number;
  limit?: number;
}

export interface CreateBookingPayload {
  facility_id: number;
  items: BookingItemInput[];
  voucher_code?: string | null;
  note?: string | null;
  source?: ApiBookingSource;
  customer_id?: number | null;
  initial_status?: 'CONFIRMED' | 'CHECKED_IN' | null;
  deposit_rate?: number | null;
}

export interface CreateRecurringBookingPayload {
  facility_id: number;
  court_ids: number[];
  /** YYYY-MM-DD */
  start_date: string;
  /** YYYY-MM-DD */
  end_date: string;
  /** 0 = Monday .. 6 = Sunday */
  days_of_week: number[];
  /** HH:MM */
  start_time: string;
  /** HH:MM */
  end_time: string;
  conflict_strategy?: ApiConflictStrategy;
  voucher_code?: string | null;
  note?: string | null;
  source?: ApiBookingSource;
  deposit_rate?: number | null;
}

export interface ApiRecurringSkippedDate {
  date: string;
  reason: string;
  conflicts: unknown[];
}

export interface ApiRecurringBookingResponse {
  recurring_group_id: string;
  conflict_strategy: ApiConflictStrategy;
  created_count: number;
  skipped_count: number;
  skipped_dates: ApiRecurringSkippedDate[];
  bookings: ApiBookingSummary[];
}

export interface RescheduleBookingPayload {
  items: BookingItemInput[];
  reason?: string | null;
}

export interface CancelBookingPayload {
  reason?: string | null;
}

export interface ApiCancelBookingResponse {
  booking_id: number;
  booking_code: string;
  booking_status: ApiBookingStatus;
  payment_status: ApiPaymentStatus;
  hours_until_start: number;
  refund_amount: number;
  refund_payment_id: number | null;
  refund_policy: string;
  reschedule_allowed: boolean;
  cancelled_at: string | null;
}

export interface CheckOutBookingPayload {
  settle_remaining?: boolean;
  provider?: ApiPaymentProvider;
  note?: string | null;
}

export interface MarkNoShowPayload {
  reason?: string | null;
}

export interface IdempotentCallOptions {
  idempotencyKey?: string;
}

// ---------------------------------------------------------------------------
// Group 5: Payments Types
// ---------------------------------------------------------------------------

export interface CreatePaymentPayload {
  provider?: ApiPaymentProvider;
  transaction_type?: ApiPaymentCreateTransactionType;
  amount?: number | null;
  note?: string | null;
}

export interface ApiCreatePaymentResponse {
  payment: ApiPayment;
  booking: ApiBookingSummary;
  qr_content?: string;
  qr_url?: string;
  qr_payload?: string;
  bank?: string;
  account_no?: string;
  transfer_note?: string;
  payment_url?: string;
  expires_at?: string;
}

export interface ListPaymentsParams {
  facility_id?: number;
  booking_id?: number;
  provider?: ApiPaymentProvider;
  status?: ApiPaymentTransactionStatus;
  transaction_type?: ApiTransactionType;
  date_from?: string;
  date_to?: string;
  page?: number;
  limit?: number;
}

export interface ApiPaymentListItem extends ApiPayment {
  booking_code: string;
  facility_id: number;
}

export interface ApiPaymentPagination extends ApiPagination {
  collected_total: number;
  refunded_total: number;
}

export interface WebhookPaymentPayload {
  provider_tx_id: string;
  booking_code: string;
  amount: number;
  status?: 'SUCCESS' | 'FAILED';
  paid_at?: string | null;
}

export interface WebhookSignatureOptions {
  signature?: string;
  timestamp?: string;
  /** Optional HMAC-SHA256 secret used to sign webhook payloads in dev/demo mode. */
  webhookSecret?: string;
}

export interface ApiWebhookResponse {
  duplicated: boolean;
  message?: string;
  resolution?: string;
  booking_id: number;
  booking_code?: string;
  booking_status?: ApiBookingStatus;
  payment_id: number;
  paid_amount: number;
  payment_status: ApiPaymentStatus;
  amount?: number;
}

export interface RefundPayload {
  amount?: number | null;
  reason?: string | null;
  provider?: ApiPaymentProvider;
}

export interface ApiRefundResponse {
  refund_payment_id: number;
  booking_id: number;
  amount: number;
  provider: ApiPaymentProvider;
  status: ApiPaymentTransactionStatus;
  refunded_amount: number;
  payment_status: ApiPaymentStatus;
  processed_at: string | null;
}

// ---------------------------------------------------------------------------
// Group 6: POS & Invoice Types
// ---------------------------------------------------------------------------

export interface ApiPosProduct {
  product_id: number;
  facility_id: number;
  name: string;
  category: ApiPosCategory;
  unit: string;
  unit_price: number;
  stock_quantity: number;
  is_active: boolean;
}

export interface ApiPosProductListResponse {
  facility_id: number;
  products: ApiPosProduct[];
}

export interface ListPosProductsParams {
  category?: ApiPosCategory;
  include_inactive?: boolean;
}

export interface CreatePosProductPayload {
  name: string;
  category?: ApiPosCategory;
  unit?: string;
  unit_price: number;
  stock_quantity?: number;
  is_active?: boolean;
}

export interface UpdatePosProductPayload {
  name?: string;
  category?: ApiPosCategory;
  unit?: string;
  unit_price?: number;
  stock_quantity?: number;
  is_active?: boolean;
}

export interface AddBookingServiceItemInput {
  product_id: number;
  quantity: number;
}

export interface AddBookingServicesPayload {
  items: AddBookingServiceItemInput[];
}

export interface ApiAddBookingServicesResponse {
  booking_id: number;
  added_items: ApiBookingServiceItem[];
  court_subtotal: number;
  service_subtotal: number;
  discount_amount: number;
  grand_total: number;
  paid_amount: number;
  remaining_amount: number;
  payment_status: ApiPaymentStatus;
}

export interface ApiDeleteBookingServiceResponse {
  booking_id: number;
  removed_item: {
    item_id: number;
    product_id: number | null;
    name: string;
    quantity: number;
    line_total: number;
  };
  service_subtotal: number;
  grand_total: number;
  paid_amount: number;
  remaining_amount: number;
  payment_status: ApiPaymentStatus;
}

export interface ApiInvoiceLine {
  line_type: 'COURT' | 'POS';
  court_id?: number;
  item_id?: number;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface ApiBookingInvoice {
  invoice_no: string;
  booking_id: number;
  booking_code: string;
  booking_status: ApiBookingStatus;
  payment_status: ApiPaymentStatus;
  issued_at: string | null;
  customer: {
    customer_id: number | null;
  };
  lines: ApiInvoiceLine[];
  summary: {
    court_subtotal: number;
    service_subtotal: number;
    subtotal: number;
    discount_amount: number;
    grand_total: number;
    deposit_required: number;
    paid_amount: number;
    refunded_amount: number;
    remaining_amount: number;
    currency: string;
  };
  payments: ApiPayment[];
}

// ---------------------------------------------------------------------------
// Group 7: Reports & Audit Types
// ---------------------------------------------------------------------------

export interface RevenueReportParams {
  facility_id?: number;
  date_from?: string;
  date_to?: string;
  group_by?: 'day' | 'month';
}

export interface ApiRevenueProviderBreakdown {
  provider: ApiPaymentProvider | string;
  collected: number;
  refunded: number;
  net: number;
  transaction_count: number;
}

export interface ApiRevenueSeriesPoint {
  period: string;
  court_revenue: number;
  pos_revenue: number;
  discount_amount: number;
  net_revenue: number;
  collected: number;
  refunded: number;
  net_collected: number;
}

export interface ApiRevenueReport {
  facility_id: number | null;
  period: {
    date_from: string;
    date_to: string;
    group_by: 'day' | 'month';
  };
  currency: string;
  summary: {
    court_revenue: number;
    pos_revenue: number;
    discount_amount: number;
    net_revenue: number;
    deposits_collected: number;
    refunds: number;
    collected: number;
    net_collected: number;
    booking_count: number;
    completed_count: number;
  };
  by_provider: ApiRevenueProviderBreakdown[];
  series: ApiRevenueSeriesPoint[];
}

export interface OccupancyReportParams {
  facility_id?: number;
  date_from?: string;
  date_to?: string;
}

export interface ApiOccupancyBucket {
  available_minutes: number;
  booked_minutes: number;
  occupancy_rate: number;
}

export interface ApiOccupancyCourtRow {
  court_id: number;
  court_name: string;
  facility_id: number;
  sport_type: ApiSportType;
  available_minutes: number;
  booked_minutes: number;
  occupancy_rate: number;
  peak: ApiOccupancyBucket;
  off_peak: ApiOccupancyBucket;
}

export interface ApiOccupancyHourRow {
  hour: string;
  booked_minutes: number;
  available_minutes: number;
  occupancy_rate: number;
}

export interface ApiOccupancyReport {
  facility_id: number | null;
  period: {
    date_from: string;
    date_to: string;
  };
  summary: {
    available_minutes: number;
    booked_minutes: number;
    occupancy_rate: number;
    peak_occupancy_rate: number;
    off_peak_occupancy_rate: number;
  };
  courts: ApiOccupancyCourtRow[];
  by_hour: ApiOccupancyHourRow[];
}

export interface CustomerDebtsParams {
  facility_id?: number;
  only_recurring?: boolean;
}

export interface ApiCustomerDebtBooking {
  booking_id: number;
  booking_code: string;
  facility_id: number;
  booking_status: ApiBookingStatus;
  payment_status: ApiPaymentStatus;
  grand_total: number;
  paid_amount: number;
  remaining_amount: number;
  recurring_group_id: string | null;
  created_at: string | null;
}

export interface ApiCustomerDebtItem {
  customer_id: number | null;
  customer_name: string;
  phone: string | null;
  membership_tier: string | null;
  total_debt: number;
  recurring_debt: number;
  booking_count: number;
  bookings: ApiCustomerDebtBooking[];
}

export interface ApiCustomerDebtsReport {
  generated_at: string | null;
  total_debt: number;
  customer_count: number;
  customers: ApiCustomerDebtItem[];
}

export interface AuditLogsParams {
  actor_id?: number;
  action?: string;
  entity_type?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  limit?: number;
}

export interface ApiAuditLog {
  audit_id: number;
  actor_id: number | null;
  actor_role: string | null;
  facility_id: number | null;
  action: string;
  entity_type: string;
  entity_id: number | null;
  before: unknown;
  after: unknown;
  ip_address: string | null;
  created_at: string | null;
}

export interface ApiHealthResponse {
  status: string;
  service: string;
  time: string;
}

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

function toQuery(params?: object): QueryParams | undefined {
  if (!params) {
    return undefined;
  }
  return params as QueryParams;
}

function defaultPagination(count: number): ApiPagination {
  return {
    page: 1,
    limit: count || 20,
    total: count,
    total_pages: count > 0 ? 1 : 0,
  };
}

function extractList<T>(data: unknown, fallbackKeys: string[]): T[] {
  if (Array.isArray(data)) {
    return data as T[];
  }
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    for (const key of fallbackKeys) {
      if (Array.isArray(record[key])) {
        return record[key] as T[];
      }
    }
  }
  return [];
}

async function computeHmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuffer = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(sigBuffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// Group 1: Auth & Users Endpoints
// ---------------------------------------------------------------------------

export async function login(
  payload: LoginPayload,
  options: AuthPersistOptions = {},
): Promise<AuthTokenResponse> {
  const identifier = (payload.identifier ?? payload.phone ?? '').trim();
  const data = await apiClient.post<AuthTokenResponse>(
    '/auth/login',
    {
      identifier,
      password: payload.password,
    },
    {
      skipAuth: true,
    },
  );
  if (options.persistTokens !== false && data.access_token) {
    setAuthTokens(
      {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
      },
      options.rememberMe ?? true,
    );
  }
  return data;
}

export async function register(
  payload: RegisterPayload,
  options: AuthPersistOptions = {},
): Promise<AuthTokenResponse> {
  const data = await apiClient.post<AuthTokenResponse>('/auth/register', payload, {
    skipAuth: true,
  });
  if (options.persistTokens !== false && data.access_token) {
    setAuthTokens(
      {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
      },
      options.rememberMe ?? true,
    );
  }
  return data;
}

export async function refresh(
  refreshToken?: string,
  options: AuthPersistOptions = {},
): Promise<ApiRefreshResponse> {
  const tokenToUse = refreshToken ?? getRefreshToken();
  const data = await apiClient.post<ApiRefreshResponse>(
    '/auth/refresh',
    { refresh_token: tokenToUse ?? '' },
    { skipAuth: true },
  );
  if (options.persistTokens !== false && data.access_token) {
    setAuthTokens(
      {
        accessToken: data.access_token,
        ...(data.refresh_token ? { refreshToken: data.refresh_token } : {}),
      },
      options.rememberMe,
    );
  }
  return data;
}

export async function logout(refreshToken?: string | null): Promise<LogoutResponse> {
  const tokenToRevoke = refreshToken === undefined ? getRefreshToken() : refreshToken;
  try {
    return await apiClient.post<LogoutResponse>('/auth/logout', {
      refresh_token: tokenToRevoke || null,
    });
  } finally {
    clearAuthTokens();
  }
}

export function getMe(): Promise<ApiAuthUser> {
  return apiClient.get<ApiAuthUser>('/users/me');
}

export function updateMe(payload: UpdateMePayload): Promise<ApiAuthUser> {
  return apiClient.patch<ApiAuthUser>('/users/me', payload);
}

export async function listUsers(params?: ListUsersParams): Promise<ApiUser[]> {
  const data = await apiClient.get<unknown>('/users', { query: toQuery(params) });
  return extractList<ApiUser>(data, ['users', 'items']);
}

// ---------------------------------------------------------------------------
// Group 2: Facilities, Courts & Court Blocks Endpoints
// ---------------------------------------------------------------------------

export function listFacilities(): Promise<ApiFacility[]> {
  return apiClient.get<ApiFacility[]>('/facilities');
}

export function getFacility(facilityId: number): Promise<ApiFacility> {
  return apiClient.get<ApiFacility>(`/facilities/${facilityId}`);
}

export function createFacility(payload: CreateFacilityPayload): Promise<ApiFacility> {
  return apiClient.post<ApiFacility>('/facilities', payload);
}

export function updateFacility(
  facilityId: number,
  payload: UpdateFacilityPayload,
): Promise<ApiFacility> {
  return apiClient.patch<ApiFacility>(`/facilities/${facilityId}`, payload);
}

export function listCourts(facilityId: number): Promise<ApiCourt[]> {
  return apiClient.get<ApiCourt[]>(`/facilities/${facilityId}/courts`);
}

export function createCourt(facilityId: number, payload: CreateCourtPayload): Promise<ApiCourt> {
  return apiClient.post<ApiCourt>(`/facilities/${facilityId}/courts`, payload);
}

export function updateCourt(courtId: number, payload: UpdateCourtPayload): Promise<ApiCourt> {
  return apiClient.patch<ApiCourt>(`/courts/${courtId}`, payload);
}

export async function listCourtBlocks(
  facilityId: number,
  params?: ListCourtBlocksParams,
): Promise<ApiCourtBlock[]> {
  const data = await apiClient.get<unknown>(`/facilities/${facilityId}/court-blocks`, {
    query: toQuery(params),
  });
  return extractList<ApiCourtBlock>(data, ['blocks', 'court_blocks', 'items']);
}

export function createCourtBlock(
  courtId: number,
  payload: CreateCourtBlockPayload,
): Promise<ApiCourtBlock> {
  return apiClient.post<ApiCourtBlock>(`/courts/${courtId}/blocks`, payload);
}

export function deleteCourtBlock(blockId: number): Promise<DeleteCourtBlockResponse> {
  return apiClient.delete<DeleteCourtBlockResponse>(`/court-blocks/${blockId}`);
}

// ---------------------------------------------------------------------------
// Group 3: Availability, Pricing Rules & Vouchers Endpoints
// ---------------------------------------------------------------------------

export function getAvailability(
  facilityId: number,
  params: AvailabilityParams,
): Promise<ApiAvailabilityResponse> {
  return apiClient.get<ApiAvailabilityResponse>(`/facilities/${facilityId}/availability`, {
    query: toQuery(params),
  });
}

export function listPricingRules(
  facilityId: number,
  params?: ListPricingRulesParams,
): Promise<ApiPricingRule[]> {
  return apiClient.get<ApiPricingRule[]>(`/facilities/${facilityId}/pricing-rules`, {
    query: toQuery(params),
  });
}

export function createPricingRule(
  facilityId: number,
  payload: CreatePricingRulePayload,
): Promise<ApiPricingRule> {
  return apiClient.post<ApiPricingRule>(`/facilities/${facilityId}/pricing-rules`, payload);
}

export function updatePricingRule(
  ruleId: number,
  payload: UpdatePricingRulePayload,
): Promise<ApiPricingRule> {
  return apiClient.patch<ApiPricingRule>(`/pricing-rules/${ruleId}`, payload);
}

export function deletePricingRule(ruleId: number): Promise<ApiPricingRule> {
  return apiClient.delete<ApiPricingRule>(`/pricing-rules/${ruleId}`);
}

export async function listVouchers(params?: ListVouchersParams): Promise<ApiVoucher[]> {
  const data = await apiClient.get<unknown>('/vouchers', { query: toQuery(params) });
  return extractList<ApiVoucher>(data, ['vouchers', 'items']);
}

export function createVoucher(payload: CreateVoucherPayload): Promise<ApiVoucher> {
  return apiClient.post<ApiVoucher>('/vouchers', payload);
}

export function deleteVoucher(voucherId: number): Promise<DeleteVoucherResponse> {
  return apiClient.delete<DeleteVoucherResponse>(`/vouchers/${voucherId}`);
}

export function validateVoucher(payload: ValidateVoucherPayload): Promise<ApiVoucherValidation> {
  return apiClient.post<ApiVoucherValidation>('/vouchers/validate', payload);
}

export function previewPrice(payload: PreviewPricePayload): Promise<ApiPricePreview> {
  return apiClient.post<ApiPricePreview>('/bookings/preview-price', payload);
}

// ---------------------------------------------------------------------------
// Group 4: Bookings Endpoints
// ---------------------------------------------------------------------------

export async function listBookings(
  params?: ListBookingsParams,
): Promise<PaginatedResult<ApiBookingSummary>> {
  const envelope = await apiRequestEnvelope<ApiBookingSummary[]>('/bookings', {
    method: 'GET',
    query: toQuery(params),
  });
  const items = Array.isArray(envelope.data) ? envelope.data : [];
  return {
    items,
    pagination: envelope.pagination ?? defaultPagination(items.length),
    meta: envelope.meta,
  };
}

export function getBooking(bookingId: number): Promise<ApiBookingDetail> {
  return apiClient.get<ApiBookingDetail>(`/bookings/${bookingId}`);
}

export function createBooking(
  payload: CreateBookingPayload,
  options?: IdempotentCallOptions,
): Promise<ApiBookingSummary> {
  return apiClient.post<ApiBookingSummary>('/bookings', payload, {
    idempotent: true,
    idempotencyKey: options?.idempotencyKey,
  });
}

export function createRecurringBooking(
  payload: CreateRecurringBookingPayload,
  options?: IdempotentCallOptions,
): Promise<ApiRecurringBookingResponse> {
  return apiClient.post<ApiRecurringBookingResponse>('/bookings/recurring', payload, {
    idempotent: true,
    idempotencyKey: options?.idempotencyKey,
  });
}

export function cancelBooking(
  bookingId: number,
  payload: CancelBookingPayload = {},
): Promise<ApiCancelBookingResponse> {
  return apiClient.post<ApiCancelBookingResponse>(`/bookings/${bookingId}/cancel`, payload);
}

export function rescheduleBooking(
  bookingId: number,
  payload: RescheduleBookingPayload,
): Promise<ApiBookingDetail> {
  return apiClient.post<ApiBookingDetail>(`/bookings/${bookingId}/reschedule`, payload);
}

/**
 * Convenience wrapper for changing court or extending time on a CONFIRMED booking.
 * Delegates to POST /bookings/{booking_id}/reschedule with the updated slot items.
 */
export function changeCourtOrExtend(
  bookingId: number,
  items: BookingItemInput[],
  reason?: string | null,
): Promise<ApiBookingDetail> {
  return rescheduleBooking(bookingId, { items, reason: reason ?? null });
}

export function checkInBooking(bookingId: number): Promise<ApiBookingSummary> {
  return apiClient.post<ApiBookingSummary>(`/bookings/${bookingId}/check-in`);
}

export function checkOutBooking(
  bookingId: number,
  payload: CheckOutBookingPayload = {},
): Promise<ApiBookingDetail> {
  return apiClient.post<ApiBookingDetail>(`/bookings/${bookingId}/check-out`, {
    settle_remaining: payload.settle_remaining ?? false,
    provider: payload.provider ?? 'CASH',
    note: payload.note ?? null,
  });
}

/**
 * Manually mark a booking as NO_SHOW.
 * Note: Backend also runs an automatic no-show background job; this calls
 * POST /bookings/{booking_id}/no-show when manual endpoint support is enabled.
 */
export function markNoShowBooking(
  bookingId: number,
  payload: MarkNoShowPayload = {},
): Promise<ApiBookingSummary> {
  return apiClient.post<ApiBookingSummary>(`/bookings/${bookingId}/no-show`, payload);
}

// ---------------------------------------------------------------------------
// Group 5: Payments Endpoints
// ---------------------------------------------------------------------------

export function createPayment(
  bookingId: number,
  payload: CreatePaymentPayload = {},
  options?: IdempotentCallOptions,
): Promise<ApiCreatePaymentResponse> {
  return apiClient.post<ApiCreatePaymentResponse>(`/bookings/${bookingId}/payments`, payload, {
    idempotent: true,
    idempotencyKey: options?.idempotencyKey,
  });
}

export function getPayment(paymentId: number): Promise<ApiPayment> {
  return apiClient.get<ApiPayment>(`/payments/${paymentId}`);
}

export async function listPayments(
  params?: ListPaymentsParams,
): Promise<PaginatedResult<ApiPaymentListItem, ApiPaymentPagination>> {
  const envelope = await apiRequestEnvelope<ApiPaymentListItem[], ApiPaymentPagination>('/payments', {
    method: 'GET',
    query: toQuery(params),
  });
  const items = Array.isArray(envelope.data) ? envelope.data : [];
  const pagination: ApiPaymentPagination = envelope.pagination ?? {
    ...defaultPagination(items.length),
    collected_total: 0,
    refunded_total: 0,
  };
  return {
    items,
    pagination,
    meta: envelope.meta,
  };
}

/**
 * Trigger POST /webhooks/payment/{provider} with HMAC-SHA256 headers.
 * Provide either pre-computed `{ signature, timestamp }`, or `webhookSecret`
 * (or set `VITE_WEBHOOK_SECRET` in local dev) to sign the payload via Web Crypto.
 */
export async function simulateWebhookOrMockPay(
  provider: ApiWebhookProvider,
  payload: WebhookPaymentPayload,
  signatureOptions: WebhookSignatureOptions = {},
): Promise<ApiWebhookResponse> {
  const rawBody = JSON.stringify({
    provider_tx_id: payload.provider_tx_id,
    booking_code: payload.booking_code,
    amount: payload.amount,
    status: payload.status ?? 'SUCCESS',
    ...(payload.paid_at ? { paid_at: payload.paid_at } : {}),
  });

  const timestamp = signatureOptions.timestamp ?? String(Math.floor(Date.now() / 1000));
  let signature = signatureOptions.signature;

  if (!signature) {
    const secret =
      signatureOptions.webhookSecret ??
      (import.meta.env.VITE_WEBHOOK_SECRET as string | undefined)?.trim();
    if (secret && typeof globalThis.crypto?.subtle !== 'undefined') {
      signature = await computeHmacSha256Hex(secret, `${timestamp}.${rawBody}`);
    }
  }

  const headers: Record<string, string> = {
    'X-Timestamp': timestamp,
  };
  if (signature) {
    headers['X-Signature'] = signature;
  }

  return apiRequest<ApiWebhookResponse>(`/webhooks/payment/${provider}`, {
    method: 'POST',
    rawBody,
    headers,
    skipAuth: true,
  });
}

export function processRefund(
  bookingId: number,
  payload: RefundPayload = {},
): Promise<ApiRefundResponse> {
  return apiClient.post<ApiRefundResponse>(`/bookings/${bookingId}/refunds`, payload);
}

// ---------------------------------------------------------------------------
// Group 6: POS & Invoice Endpoints
// ---------------------------------------------------------------------------

export function listPosProducts(
  facilityId: number,
  params?: ListPosProductsParams,
): Promise<ApiPosProductListResponse> {
  return apiClient.get<ApiPosProductListResponse>(`/facilities/${facilityId}/pos/products`, {
    query: toQuery(params),
  });
}

export function createPosProduct(
  facilityId: number,
  payload: CreatePosProductPayload,
): Promise<ApiPosProduct> {
  return apiClient.post<ApiPosProduct>(`/facilities/${facilityId}/pos/products`, payload);
}

export function updatePosProduct(
  productId: number,
  payload: UpdatePosProductPayload,
): Promise<ApiPosProduct> {
  return apiClient.patch<ApiPosProduct>(`/pos/products/${productId}`, payload);
}

export function addBookingService(
  bookingId: number,
  payload: AddBookingServicesPayload,
): Promise<ApiAddBookingServicesResponse> {
  return apiClient.post<ApiAddBookingServicesResponse>(`/bookings/${bookingId}/services`, payload);
}

export function deleteBookingService(
  bookingId: number,
  itemId: number,
): Promise<ApiDeleteBookingServiceResponse> {
  return apiClient.delete<ApiDeleteBookingServiceResponse>(
    `/bookings/${bookingId}/services/${itemId}`,
  );
}

export function getBookingInvoice(bookingId: number): Promise<ApiBookingInvoice> {
  return apiClient.get<ApiBookingInvoice>(`/bookings/${bookingId}/invoice`);
}

// ---------------------------------------------------------------------------
// Group 7: Reports, Audit & Health Endpoints
// ---------------------------------------------------------------------------

export function getRevenueReport(params?: RevenueReportParams): Promise<ApiRevenueReport> {
  return apiClient.get<ApiRevenueReport>('/reports/revenue', { query: toQuery(params) });
}

export function getOccupancyReport(params?: OccupancyReportParams): Promise<ApiOccupancyReport> {
  return apiClient.get<ApiOccupancyReport>('/reports/occupancy', { query: toQuery(params) });
}

export function getCustomerDebts(params?: CustomerDebtsParams): Promise<ApiCustomerDebtsReport> {
  return apiClient.get<ApiCustomerDebtsReport>('/reports/customers/debts', {
    query: toQuery(params),
  });
}

export async function getAuditLogs(
  params?: AuditLogsParams,
): Promise<PaginatedResult<ApiAuditLog>> {
  const envelope = await apiRequestEnvelope<ApiAuditLog[]>('/audit-logs', {
    method: 'GET',
    query: toQuery(params),
  });
  const items = Array.isArray(envelope.data) ? envelope.data : [];
  return {
    items,
    pagination: envelope.pagination ?? defaultPagination(items.length),
    meta: envelope.meta,
  };
}

export function checkHealth(): Promise<ApiHealthResponse> {
  return apiRequest<ApiHealthResponse>('/health', {
    method: 'GET',
    baseUrl: getApiOriginUrl(),
    skipAuth: true,
  });
}

// ---------------------------------------------------------------------------
// Grouped Service Export
// ---------------------------------------------------------------------------

export const sportHubApi = {
  // Auth & Users
  login,
  register,
  refresh,
  logout,
  getMe,
  updateMe,
  listUsers,

  // Facilities, Courts & Court Blocks
  listFacilities,
  getFacility,
  createFacility,
  updateFacility,
  listCourts,
  createCourt,
  updateCourt,
  listCourtBlocks,
  createCourtBlock,
  deleteCourtBlock,

  // Availability, Pricing & Vouchers
  getAvailability,
  listPricingRules,
  createPricingRule,
  updatePricingRule,
  deletePricingRule,
  listVouchers,
  createVoucher,
  deleteVoucher,
  validateVoucher,
  previewPrice,

  // Bookings
  listBookings,
  getBooking,
  createBooking,
  createRecurringBooking,
  cancelBooking,
  rescheduleBooking,
  changeCourtOrExtend,
  checkInBooking,
  checkOutBooking,
  markNoShowBooking,

  // Payments
  createPayment,
  getPayment,
  listPayments,
  simulateWebhookOrMockPay,
  processRefund,

  // POS & Invoice
  listPosProducts,
  createPosProduct,
  updatePosProduct,
  addBookingService,
  deleteBookingService,
  getBookingInvoice,

  // Reports, Audit & Health
  getRevenueReport,
  getOccupancyReport,
  getCustomerDebts,
  getAuditLogs,
  checkHealth,
};

export default sportHubApi;
