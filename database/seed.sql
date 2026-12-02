-- =====================================================================
-- Cross-Border Racehorse Transport System · Nhóm 1 · SWP391
-- database/seed.sql · Task DB-02 · Dữ liệu nền (luôn chạy sau schema.sql)
--
-- Phạm vi: vận chuyển ngựa đường bộ trong nước và sang Campuchia (KH), Trung Quốc (CN).
-- Lấy từ DB dự án cũ phần còn hợp phạm vi (cơ quan VN, Mộc Bài – Bavet, trạm nghỉ miền Nam,
-- 3 loại giấy tờ, HOTLINE, VMAX); bỏ dữ liệu đường hàng không và các nước SG, HK, JP, AU, KR, MY.
-- Tọa độ cửa khẩu VN–CN lấy từ apps/api/src/features/trips/border-gates.ts của dự án cũ (gần đúng theo OpenStreetMap).
--
-- Chạy lặp lại an toàn: mỗi lệnh dựa vào khóa duy nhất, trùng thì cập nhật, không thêm dòng.
-- Không chứa tài khoản người dùng: tài khoản demo nằm ở seed demo riêng (task BE-40).
-- =====================================================================

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------
-- Tham số nghiệp vụ. D, L, N, T là giá trị đề xuất, CHỜ GIẢNG VIÊN CHỐT (task T0-01).
-- ---------------------------------------------------------------------
INSERT INTO `system_parameters` (`param_code`, `param_value`, `description`) VALUES
  ('ORD_D',   '7',         'D: số ngày đơn ở Cần bổ sung trước khi tự hủy (BR-ORD-06)'),
  ('ORD_L',   '3',         'L: số ngày tối thiểu từ hôm gửi đơn tới ngày khởi hành (BR-ORD-03)'),
  ('DOC_N',   '7',         'N: giấy tờ phải còn hạn tới ngày đến dự kiến + N ngày (BR-DOC-03)'),
  ('LEG_T',   '60',        'T: số phút tối đa Driver được nhập bù mốc chặng (BR-LEG-03)'),
  ('HOTLINE', '1900 1080', 'Số cứu hộ 24/7 hiển thị ở màn báo sự cố'),
  ('VMAX',    '80',        'Giới hạn tốc độ (km/h) hiển thị ở màn tài xế')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);

-- ---------------------------------------------------------------------
-- Loại giấy tờ của ngựa (UC-08). has_expiry = 1: Specialist phải nhập ngày hết hạn khi thẩm định.
-- ---------------------------------------------------------------------
INSERT INTO `document_types` (`name`, `has_expiry`, `description`) VALUES
  ('Hộ chiếu ngựa',                                 0, 'Giấy tờ định danh ngựa'),
  ('Kết quả xét nghiệm EIA (Coggins)',              1, 'Xét nghiệm thiếu máu truyền nhiễm ở ngựa'),
  ('Giấy chứng nhận tiêm phòng cúm ngựa',           1, 'Lịch sử tiêm phòng cúm ngựa'),
  ('Giấy chứng nhận sức khỏe thú y',                1, 'Do bác sĩ thú y cấp trước chuyến đi'),
  ('Giấy chứng nhận kiểm dịch động vật xuất khẩu',  1, 'Dùng cho chuyến quốc tế, do cơ quan thú y cấp')
ON DUPLICATE KEY UPDATE `has_expiry` = VALUES(`has_expiry`), `description` = VALUES(`description`);

-- ---------------------------------------------------------------------
-- Cơ quan chức năng (UC-07). Không đăng nhập hệ thống; Specialist ghi kết quả thay.
-- ---------------------------------------------------------------------
INSERT INTO `authorities` (`name`, `authority_type`, `country`) VALUES
  ('Cục Thú y',                                                      'QUARANTINE',  'VN'),
  ('Tổng cục Hải quan Việt Nam',                                     'CUSTOMS',     'VN'),
  ('Bộ Nông nghiệp và Phát triển nông thôn',                         'AGRICULTURE', 'VN'),
  ('General Directorate of Animal Health and Production (GDAHP)',    'QUARANTINE',  'KH'),
  ('General Department of Customs and Excise of Cambodia',           'CUSTOMS',     'KH'),
  ('Ministry of Agriculture, Forestry and Fisheries of Cambodia',    'AGRICULTURE', 'KH'),
  ('General Administration of Customs of China (GACC) - Animal and Plant Quarantine', 'QUARANTINE', 'CN'),
  ('General Administration of Customs of China (GACC)',              'CUSTOMS',     'CN'),
  ('Ministry of Agriculture and Rural Affairs of China',             'AGRICULTURE', 'CN')
ON DUPLICATE KEY UPDATE `authority_type` = VALUES(`authority_type`);

-- ---------------------------------------------------------------------
-- Danh mục điểm (UC-09). Cửa khẩu đi theo cặp: phía Việt Nam và phía nước bạn.
-- ---------------------------------------------------------------------
INSERT INTO `locations` (`name`, `location_type`, `country`, `timezone`, `address`, `latitude`, `longitude`) VALUES
  -- Cặp cửa khẩu VN – KH
  ('Cửa khẩu Mộc Bài',                   'BORDER', 'VN', 'Asia/Ho_Chi_Minh', 'Bến Cầu, Tây Ninh',      11.076000, 106.158000),
  ('Cửa khẩu Bavet',                     'BORDER', 'KH', 'Asia/Phnom_Penh',  'Bavet, Svay Rieng',      11.074000, 106.154500),
  -- 5 cặp cửa khẩu VN – CN
  ('Cửa khẩu Hữu Nghị',                  'BORDER', 'VN', 'Asia/Ho_Chi_Minh', 'Đồng Đăng, Lạng Sơn',     21.970600, 106.705000),
  ('Cửa khẩu Hữu Nghị Quan',             'BORDER', 'CN', 'Asia/Shanghai',    'Bằng Tường, Quảng Tây',   21.980000, 106.709500),
  ('Cửa khẩu Móng Cái',                  'BORDER', 'VN', 'Asia/Ho_Chi_Minh', 'Móng Cái, Quảng Ninh',    21.532000, 107.962000),
  ('Cửa khẩu Đông Hưng',                 'BORDER', 'CN', 'Asia/Shanghai',    'Đông Hưng, Quảng Tây',    21.547000, 107.972000),
  ('Cửa khẩu Lào Cai',                   'BORDER', 'VN', 'Asia/Ho_Chi_Minh', 'Kim Thành, Lào Cai',      22.505000, 103.964000),
  ('Cửa khẩu Hà Khẩu',                   'BORDER', 'CN', 'Asia/Shanghai',    'Hà Khẩu, Vân Nam',        22.513000, 103.959000),
  ('Cửa khẩu Tà Lùng',                   'BORDER', 'VN', 'Asia/Ho_Chi_Minh', 'Phục Hòa, Cao Bằng',      22.489000, 106.566000),
  ('Cửa khẩu Thủy Khẩu',                 'BORDER', 'CN', 'Asia/Shanghai',    'Long Châu, Quảng Tây',    22.495000, 106.564000),
  ('Cửa khẩu Thanh Thủy',                'BORDER', 'VN', 'Asia/Ho_Chi_Minh', 'Vị Xuyên, Hà Giang',      22.902000, 104.838000),
  ('Cửa khẩu Thiên Bảo',                 'BORDER', 'CN', 'Asia/Shanghai',    'Ma Lật Pha, Vân Nam',     22.915000, 104.845000),
  -- Trạm kiểm dịch, trạm nghỉ, trạm xăng (miền Nam, từ dự án cũ)
  ('Trạm kiểm dịch Củ Chi',              'QUARANTINE_STATION', 'VN', 'Asia/Ho_Chi_Minh', 'Tân An Hội, Củ Chi, TP.HCM', 10.974400, 106.494900),
  ('Điểm dừng nghỉ Long Thành',          'REST_STOP', 'VN', 'Asia/Ho_Chi_Minh', 'QL51, Long Thành, Đồng Nai',  10.781500, 106.954300),
  ('Điểm dừng nghỉ Bến Lức',             'REST_STOP', 'VN', 'Asia/Ho_Chi_Minh', 'QL1A, Bến Lức, Long An',      10.643000, 106.482500),
  ('Trạm xăng Dầu Giây',                 'FUEL_STOP', 'VN', 'Asia/Ho_Chi_Minh', 'QL1A, Thống Nhất, Đồng Nai',  10.943100, 107.140100),
  ('Trạm xăng Trảng Bom',                'FUEL_STOP', 'VN', 'Asia/Ho_Chi_Minh', 'QL1A, Trảng Bom, Đồng Nai',   10.953100, 107.004200)
ON DUPLICATE KEY UPDATE `location_type` = VALUES(`location_type`), `timezone` = VALUES(`timezone`),
  `address` = VALUES(`address`), `latitude` = VALUES(`latitude`), `longitude` = VALUES(`longitude`);
