import type { Country, OrderStatus, Role } from './enums.js';

/** Nhãn tiếng Việt hiển thị trên giao diện. */
export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Quản trị',
  MANAGER: 'Quản lý',
  SPECIALIST: 'Chuyên viên hồ sơ',
  COORDINATOR: 'Điều phối',
  DRIVER_ESCORT: 'Tài xế / Hộ tống',
  CUSTOMER: 'Khách hàng',
};

export const COUNTRY_LABELS: Record<Country, string> = {
  VN: 'Việt Nam',
  KH: 'Campuchia',
  CN: 'Trung Quốc',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  DRAFT: 'Nháp',
  PENDING: 'Chờ duyệt',
  NEED_INFO: 'Cần bổ sung',
  REJECTED: 'Bị từ chối',
  APPROVED: 'Đã duyệt',
  PREPARING: 'Đang chuẩn bị',
  READY: 'Sẵn sàng khởi hành',
  IN_TRANSIT: 'Đang vận chuyển',
  DELIVERED: 'Đã giao',
  CANCELLED: 'Đã hủy',
};
