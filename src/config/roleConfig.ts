import type { UserRole } from '../types';

export type AppTab =
  | 'EXPLORE_BOOK'
  | 'MY_BOOKINGS'
  | 'ONSITE_OPS'
  | 'BRANCH_OVERVIEW'
  | 'COURTS_AND_PRICING'
  | 'STAFF_AND_AUDIT'
  | 'SYSTEM_ADMIN';

export type FacilityScope = 'single_assigned' | 'single_managed' | 'all';

export interface RoleConfig {
  id: UserRole;
  label: string;
  shortLabel: string;
  scopeBadge: string;
  description: string;
  defaultTab: AppTab;
  allowedTabs: AppTab[];
  facilityScope: FacilityScope;
  canBookOnline: boolean;
  canWalkIn: boolean;
  canUsePos: boolean;
  canMarkNoShow: boolean;
  canManagePricingAndCourts: boolean;
  canApproveRefunds: boolean;
  canViewReports: boolean;
  canViewAuditLogs: boolean;
  canManageStaff: boolean;
  canCreateFacility: boolean;
}

export const ROLE_CONFIG: Record<UserRole, RoleConfig> = {
  GUEST: {
    id: 'GUEST',
    label: 'Khách vãng lai (Guest)',
    shortLabel: 'Guest',
    scopeBadge: 'Xem công khai',
    description:
      'Xem danh sách cơ sở, bảng giá, lịch trống và ước tính chi phí. Cần đăng nhập để giữ chỗ hoặc đặt sân.',
    defaultTab: 'EXPLORE_BOOK',
    allowedTabs: ['EXPLORE_BOOK'],
    facilityScope: 'all',
    canBookOnline: false,
    canWalkIn: false,
    canUsePos: false,
    canMarkNoShow: false,
    canManagePricingAndCourts: false,
    canApproveRefunds: false,
    canViewReports: false,
    canViewAuditLogs: false,
    canManageStaff: false,
    canCreateFacility: false,
  },
  CUSTOMER: {
    id: 'CUSTOMER',
    label: 'Khách hàng (Customer)',
    shortLabel: 'Customer',
    scopeBadge: 'Tài khoản cá nhân',
    description:
      'Đặt sân trực tuyến, đặt lịch định kỳ, thanh toán cọc và quản lý đổi/hủy lịch đặt của bản thân.',
    defaultTab: 'EXPLORE_BOOK',
    allowedTabs: ['EXPLORE_BOOK', 'MY_BOOKINGS'],
    facilityScope: 'all',
    canBookOnline: true,
    canWalkIn: false,
    canUsePos: false,
    canMarkNoShow: false,
    canManagePricingAndCourts: false,
    canApproveRefunds: false,
    canViewReports: false,
    canViewAuditLogs: false,
    canManageStaff: false,
    canCreateFacility: false,
  },
  STAFF: {
    id: 'STAFF',
    label: 'Nhân viên vận hành (Staff)',
    shortLabel: 'Staff',
    scopeBadge: '1 cơ sở được phân công',
    description:
      'Check-in/out tại quầy, tạo đơn Walk-in, đổi sân, gia hạn giờ, bán hàng POS và đánh dấu No-show tại cơ sở trực.',
    defaultTab: 'ONSITE_OPS',
    allowedTabs: ['ONSITE_OPS'],
    facilityScope: 'single_assigned',
    canBookOnline: false,
    canWalkIn: true,
    canUsePos: true,
    canMarkNoShow: true,
    canManagePricingAndCourts: false,
    canApproveRefunds: false,
    canViewReports: false,
    canViewAuditLogs: false,
    canManageStaff: false,
    canCreateFacility: false,
  },
  BRANCH_MANAGER: {
    id: 'BRANCH_MANAGER',
    label: 'Quản lý cơ sở (Branch Manager)',
    shortLabel: 'Branch Manager',
    scopeBadge: '1 cơ sở phụ trách',
    description:
      'Toàn quyền vận hành, quản lý sân & bảng giá, khóa bảo trì, duyệt hoàn cọc, báo cáo doanh thu, nhật ký và nhân sự trong cơ sở.',
    defaultTab: 'BRANCH_OVERVIEW',
    allowedTabs: [
      'ONSITE_OPS',
      'BRANCH_OVERVIEW',
      'COURTS_AND_PRICING',
      'STAFF_AND_AUDIT',
    ],
    facilityScope: 'single_managed',
    canBookOnline: false,
    canWalkIn: true,
    canUsePos: true,
    canMarkNoShow: true,
    canManagePricingAndCourts: true,
    canApproveRefunds: true,
    canViewReports: true,
    canViewAuditLogs: true,
    canManageStaff: true,
    canCreateFacility: false,
  },
  SUPER_ADMIN: {
    id: 'SUPER_ADMIN',
    label: 'Quản trị hệ thống (Super Admin)',
    shortLabel: 'Super Admin',
    scopeBadge: 'Toàn hệ thống',
    description:
      'Quản trị toàn chuỗi cơ sở, thêm chi nhánh mới, cấu hình chính sách hệ thống, phân quyền nhân sự và giám sát toàn bộ báo cáo.',
    defaultTab: 'SYSTEM_ADMIN',
    allowedTabs: [
      'SYSTEM_ADMIN',
      'BRANCH_OVERVIEW',
      'ONSITE_OPS',
      'COURTS_AND_PRICING',
      'STAFF_AND_AUDIT',
    ],
    facilityScope: 'all',
    canBookOnline: false,
    canWalkIn: true,
    canUsePos: true,
    canMarkNoShow: true,
    canManagePricingAndCourts: true,
    canApproveRefunds: true,
    canViewReports: true,
    canViewAuditLogs: true,
    canManageStaff: true,
    canCreateFacility: true,
  },
};

export const ROLE_ORDER: UserRole[] = [
  'GUEST',
  'CUSTOMER',
  'STAFF',
  'BRANCH_MANAGER',
  'SUPER_ADMIN',
];

export const APP_TAB_META: Record<AppTab, { label: string; shortLabel: string }> = {
  EXPLORE_BOOK: { label: 'Khám phá & Đặt sân', shortLabel: 'Đặt sân' },
  MY_BOOKINGS: { label: 'Lịch của tôi', shortLabel: 'Lịch của tôi' },
  ONSITE_OPS: { label: 'Vận hành quầy & POS', shortLabel: 'Vận hành' },
  BRANCH_OVERVIEW: { label: 'Tổng quan & Doanh thu', shortLabel: 'Tổng quan' },
  COURTS_AND_PRICING: { label: 'Sân, Giá & Bảo trì', shortLabel: 'Sân & Giá' },
  STAFF_AND_AUDIT: { label: 'Nhân sự & Nhật ký', shortLabel: 'Nhân sự' },
  SYSTEM_ADMIN: { label: 'Quản trị hệ thống', shortLabel: 'Hệ thống' },
};
