-- =====================================================================
-- Cross-Border Racehorse Transport System · Nhóm 1 · SWP391
-- database/schema.sql · Task DB-01
--
-- Cấu trúc 24 bảng, lấy từ DB của dự án cũ (wdp, MySQL 8.4) rồi rút gọn theo
-- docs/ke-hoach-dung-lai-du-an.md mục 5:
--   * bỏ 17 bảng: thanh toán, báo giá, GPS, hãng bay (carriers), mở rộng ngoài 22 UC
--   * bỏ cột trỏ sang bảng đã bỏ: legs.carrier_id, attachments.care_activity_id, orders.booking_details
--   * thêm orders.transport_scope (tự tính) và CHECK nước đi/đến chỉ VN, CN, KH
--   * thêm chỉ mục lọc đơn theo khách/trạng thái, chặng và sự cố theo trạng thái
--
-- Chạy lặp lại an toàn (CREATE TABLE IF NOT EXISTS). Thay đổi cấu trúc sau này:
-- thêm file database/migrations/NNN-ten.sql, không sửa bảng trên DB bằng tay.
-- Thời gian lưu UTC. Bộ ký tự utf8mb4.
-- =====================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- Tài khoản 6 vai trò; token_version tăng khi đổi mật khẩu, khóa, đăng xuất để thu hồi JWT
CREATE TABLE IF NOT EXISTS `users` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `email` varchar(100) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `full_name` varchar(100) NOT NULL,
  `phone` varchar(20) DEFAULT NULL,
  `role` enum('ADMIN','MANAGER','SPECIALIST','COORDINATOR','DRIVER_ESCORT','CUSTOMER') NOT NULL,
  `account_status` enum('ACTIVE','LOCKED','PENDING') NOT NULL,
  `organization_name` varchar(150) DEFAULT NULL,
  `customer_type` enum('CLUB','INDIVIDUAL') DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  `token_version` int unsigned NOT NULL DEFAULT '0' COMMENT 'Tăng khi đổi mật khẩu hoặc khóa: JWT cũ hết hiệu lực',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Hồ sơ tổ lái: Driver hoặc Escort
CREATE TABLE IF NOT EXISTS `crew_profiles` (
  `user_id` bigint unsigned NOT NULL,
  `crew_type` enum('DRIVER','ESCORT') NOT NULL,
  `work_status` enum('AVAILABLE','RESERVED','IN_TRIP') NOT NULL DEFAULT 'AVAILABLE',
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_crew_profiles_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ảnh đại diện (tùy chọn)
CREATE TABLE IF NOT EXISTS `account_avatars` (
  `user_id` bigint unsigned NOT NULL,
  `image` mediumtext NOT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_avatar_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Danh mục loại giấy tờ của ngựa (UC-08)
CREATE TABLE IF NOT EXISTS `document_types` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `has_expiry` tinyint(1) NOT NULL DEFAULT '0',
  `description` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_document_types_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cơ quan thú y, hải quan, nông nghiệp của VN, CN, KH
CREATE TABLE IF NOT EXISTS `authorities` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  `authority_type` enum('AGRICULTURE','CUSTOMS','QUARANTINE') NOT NULL,
  `country` char(2) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_authorities_name_country` (`name`,`country`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Danh mục điểm: cửa khẩu, trạm kiểm dịch, trạm nghỉ, trạm xăng (UC-09)
CREATE TABLE IF NOT EXISTS `locations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  `location_type` enum('BORDER','QUARANTINE_STATION','REST_STOP','AIRPORT','FUEL_STOP') NOT NULL,
  `country` char(2) NOT NULL,
  `timezone` varchar(50) NOT NULL,
  `address` varchar(255) DEFAULT NULL,
  `latitude` decimal(9,6) DEFAULT NULL COMMENT 'Vĩ độ WGS84',
  `longitude` decimal(9,6) DEFAULT NULL COMMENT 'Kinh độ WGS84',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_locations_name_country` (`name`,`country`),
  CONSTRAINT `ck_locations_coords_pair` CHECK (((`latitude` is null) = (`longitude` is null))),
  CONSTRAINT `ck_locations_lat` CHECK (((`latitude` is null) or (`latitude` between -(90) and 90))),
  CONSTRAINT `ck_locations_lng` CHECK (((`longitude` is null) or (`longitude` between -(180) and 180)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Xe chở ngựa (UC-09); sức chứa theo loại xe
CREATE TABLE IF NOT EXISTS `vehicles` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `vehicle_type` enum('LIGHT','MEDIUM','HEAVY') NOT NULL,
  `capacity_stalls` int NOT NULL,
  `license_plate` varchar(30) NOT NULL,
  `status` enum('AVAILABLE','RESERVED','IN_TRANSIT') NOT NULL DEFAULT 'AVAILABLE',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_vehicles_license_plate` (`license_plate`),
  CONSTRAINT `ck_vehicles_type_capacity` CHECK ((((`vehicle_type` = 'LIGHT') and (`capacity_stalls` = 2)) or ((`vehicle_type` = 'MEDIUM') and (`capacity_stalls` between 4 and 6)) or ((`vehicle_type` = 'HEAVY') and (`capacity_stalls` = 9))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tham số nghiệp vụ D, L, N, T và hằng số hiển thị
CREATE TABLE IF NOT EXISTS `system_parameters` (
  `param_code` varchar(10) NOT NULL,
  `param_value` varchar(50) DEFAULT NULL,
  `description` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`param_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Đơn vận chuyển (Flow 1); transport_scope tự tính từ nước đến
CREATE TABLE IF NOT EXISTS `orders` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_code` varchar(20) NOT NULL,
  `customer_id` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `origin_address` varchar(255) DEFAULT NULL,
  `origin_country` char(2) DEFAULT NULL,
  `destination_address` varchar(255) DEFAULT NULL,
  `destination_country` char(2) DEFAULT NULL,
  `transport_scope` varchar(13) GENERATED ALWAYS AS (CASE WHEN `destination_country` IS NULL THEN NULL WHEN `destination_country` = 'VN' THEN 'DOMESTIC' ELSE 'INTERNATIONAL' END) STORED COMMENT 'DOMESTIC khi đến VN, INTERNATIONAL khi đến CN hoặc KH',
  `desired_departure_date` date DEFAULT NULL,
  `special_requirements` text,
  `status` enum('DRAFT','PENDING','NEED_INFO','REJECTED','APPROVED','PREPARING','READY','IN_TRANSIT','DELIVERED','CANCELLED') NOT NULL DEFAULT 'DRAFT',
  `manager_note` text,
  `reviewed_by` bigint unsigned DEFAULT NULL COMMENT 'FK -> users.id',
  `reviewed_at` datetime DEFAULT NULL,
  `response_deadline` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  `submitted_at` datetime DEFAULT NULL,
  `draft_payload` json DEFAULT NULL,
  `client_request_id` varchar(36) DEFAULT NULL,
  `requirements_snapshot` json DEFAULT NULL,
  `recipient_name` varchar(100) DEFAULT NULL COMMENT 'Người nhận tại điểm đến',
  `recipient_phone` varchar(20) DEFAULT NULL COMMENT 'SĐT người nhận',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_orders_order_code` (`order_code`),
  UNIQUE KEY `uq_orders_client_request` (`customer_id`,`client_request_id`),
  KEY `fk_orders_reviewed_by` (`reviewed_by`),
  KEY `idx_orders_customer_status` (`customer_id`,`status`),
  KEY `idx_orders_status_created` (`status`,`created_at`),
  CONSTRAINT `fk_orders_customer_id` FOREIGN KEY (`customer_id`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_orders_reviewed_by` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`),
  CONSTRAINT `ck_orders_origin_country` CHECK ((`origin_country` IS NULL) OR (`origin_country` IN ('VN','CN','KH'))),
  CONSTRAINT `ck_orders_destination_country` CHECK ((`destination_country` IS NULL) OR (`destination_country` IN ('VN','CN','KH')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ngựa trong đơn
CREATE TABLE IF NOT EXISTS `horses` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_id` bigint unsigned NOT NULL COMMENT 'FK -> orders.id',
  `owner_id` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `name` varchar(100) NOT NULL,
  `passport_no` varchar(50) NOT NULL,
  `order_status` enum('NORMAL','FLAGGED','REMOVED') NOT NULL DEFAULT 'NORMAL',
  `note` varchar(255) DEFAULT NULL,
  `breed` varchar(50) DEFAULT NULL,
  `birth_date` date DEFAULT NULL,
  `sex` varchar(10) DEFAULT NULL,
  `coat_color` varchar(30) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_horses_order_id` (`order_id`),
  KEY `fk_horses_owner_id` (`owner_id`),
  KEY `ix_horses_passport_no` (`passport_no`),
  CONSTRAINT `fk_horses_order_id` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`),
  CONSTRAINT `fk_horses_owner_id` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Chuyến (Flow 3), sinh dạng DRAFT khi Manager duyệt đơn
CREATE TABLE IF NOT EXISTS `trips` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_id` bigint unsigned NOT NULL COMMENT 'FK -> orders.id',
  `plan_status` enum('DRAFT','PENDING_APPROVAL','APPROVED') NOT NULL DEFAULT 'DRAFT',
  `planned_departure_at` datetime DEFAULT NULL,
  `planned_arrival_at` datetime DEFAULT NULL,
  `planned_by` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `approved_by` bigint unsigned DEFAULT NULL COMMENT 'FK -> users.id',
  `approved_at` datetime DEFAULT NULL,
  `return_reason` varchar(255) DEFAULT NULL,
  `route_plan` json DEFAULT NULL,
  `route_plan_revision` int unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_trips_order_id` (`order_id`),
  KEY `fk_trips_planned_by` (`planned_by`),
  KEY `fk_trips_approved_by` (`approved_by`),
  CONSTRAINT `fk_trips_approved_by` FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_trips_order_id` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`),
  CONSTRAINT `fk_trips_planned_by` FOREIGN KEY (`planned_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Xe dùng cho chuyến
CREATE TABLE IF NOT EXISTS `trip_vehicles` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `trip_id` bigint unsigned NOT NULL,
  `vehicle_id` bigint unsigned NOT NULL,
  `horse_count` int unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_trip_vehicle` (`trip_id`,`vehicle_id`),
  UNIQUE KEY `uq_trip_vehicle_owner` (`id`,`trip_id`),
  KEY `vehicle_id` (`vehicle_id`),
  CONSTRAINT `trip_vehicles_ibfk_1` FOREIGN KEY (`trip_id`) REFERENCES `trips` (`id`),
  CONSTRAINT `trip_vehicles_ibfk_2` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Phân công Driver, Escort theo xe (UC-11)
CREATE TABLE IF NOT EXISTS `trip_assignments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `trip_id` bigint unsigned NOT NULL COMMENT 'FK -> trips.id',
  `user_id` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `role` enum('DRIVER','ESCORT') NOT NULL,
  `assigned_by` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `assigned_at` datetime NOT NULL,
  `trip_vehicle_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_trip_assignments_trip_id_user_id` (`trip_id`,`user_id`),
  KEY `fk_trip_assignments_user_id` (`user_id`),
  KEY `fk_trip_assignments_assigned_by` (`assigned_by`),
  KEY `fk_assignment_trip_vehicle` (`trip_vehicle_id`,`trip_id`),
  CONSTRAINT `fk_assignment_trip_vehicle` FOREIGN KEY (`trip_vehicle_id`, `trip_id`) REFERENCES `trip_vehicles` (`id`, `trip_id`),
  CONSTRAINT `fk_trip_assignments_assigned_by` FOREIGN KEY (`assigned_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_trip_assignments_trip_id` FOREIGN KEY (`trip_id`) REFERENCES `trips` (`id`),
  CONSTRAINT `fk_trip_assignments_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Chặng của chuyến, đi tuần tự (Flow 4)
CREATE TABLE IF NOT EXISTS `legs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `trip_id` bigint unsigned NOT NULL COMMENT 'FK -> trips.id',
  `seq_no` int NOT NULL,
  `from_location_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> locations.id; NULL khi dùng trips.route_plan',
  `to_location_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> locations.id; NULL khi dùng trips.route_plan',
  `vehicle_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> vehicles.id',
  `planned_departure_at` datetime NOT NULL,
  `planned_arrival_at` datetime NOT NULL,
  `status` enum('NOT_STARTED','MOVING','AT_STOP','COMPLETED') NOT NULL DEFAULT 'NOT_STARTED',
  `actual_departure_at` datetime DEFAULT NULL,
  `actual_arrival_at` datetime DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL COMMENT 'FK -> users.id',
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_legs_trip_id_seq_no` (`trip_id`,`seq_no`),
  KEY `fk_legs_from_location_id` (`from_location_id`),
  KEY `fk_legs_to_location_id` (`to_location_id`),
  KEY `fk_legs_vehicle_id` (`vehicle_id`),
  KEY `fk_legs_updated_by` (`updated_by`),
  KEY `idx_legs_status` (`status`),
  CONSTRAINT `fk_legs_from_location_id` FOREIGN KEY (`from_location_id`) REFERENCES `locations` (`id`),
  CONSTRAINT `fk_legs_to_location_id` FOREIGN KEY (`to_location_id`) REFERENCES `locations` (`id`),
  CONSTRAINT `fk_legs_trip_id` FOREIGN KEY (`trip_id`) REFERENCES `trips` (`id`),
  CONSTRAINT `fk_legs_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_legs_vehicle_id` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`),
  CONSTRAINT `ck_legs_planned_time` CHECK ((`planned_arrival_at` >= `planned_departure_at`)),
  CONSTRAINT `ck_legs_seq_no` CHECK ((`seq_no` >= 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Mốc chặng: xuất phát, đến điểm dừng, thông quan, giao (UC-13)
CREATE TABLE IF NOT EXISTS `leg_milestones` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `leg_id` bigint unsigned NOT NULL COMMENT 'FK -> legs.id',
  `milestone_type` enum('DEPARTED','ARRIVED_AT_STOP','CUSTOMS_CLEARED','DELIVERED') NOT NULL,
  `occurred_at` datetime NOT NULL,
  `recorded_by` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `actual_recipient_name` varchar(120) DEFAULT NULL COMMENT 'Người nhận thực tế khi khác người nhận trên đơn',
  `actual_recipient_phone` varchar(30) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_leg_milestones_leg_id_milestone_type` (`leg_id`,`milestone_type`),
  KEY `fk_leg_milestones_recorded_by` (`recorded_by`),
  CONSTRAINT `fk_leg_milestones_leg_id` FOREIGN KEY (`leg_id`) REFERENCES `legs` (`id`),
  CONSTRAINT `fk_leg_milestones_recorded_by` FOREIGN KEY (`recorded_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Nhật ký tình trạng ngựa (UC-15)
CREATE TABLE IF NOT EXISTS `horse_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `horse_id` bigint unsigned NOT NULL COMMENT 'FK -> horses.id',
  `leg_id` bigint unsigned NOT NULL COMMENT 'FK -> legs.id',
  `condition_status` enum('STABLE','OFF_FEED','STRESSED','CLIMATE_CHANGE') NOT NULL,
  `note` text,
  `body_temp_c` decimal(3,1) DEFAULT NULL COMMENT 'Nhiệt độ (°C)',
  `heart_rate_bpm` smallint unsigned DEFAULT NULL COMMENT 'Nhịp tim (lần/phút)',
  `appetite` enum('NORMAL','REDUCED','REFUSED') DEFAULT NULL COMMENT 'Ăn uống',
  `customer_note` varchar(1000) DEFAULT NULL COMMENT 'Ghi chú gửi khách (tách khỏi note nội bộ)',
  `report_status` enum('DRAFT','SENT') DEFAULT NULL COMMENT 'NULL = nhật ký cũ, không phải báo cáo',
  `send_to_customer` tinyint(1) NOT NULL DEFAULT '0' COMMENT 'Gửi thông báo tới khách khi gửi báo cáo',
  `sent_at` datetime DEFAULT NULL COMMENT 'Lúc gửi báo cáo (UTC)',
  `customer_viewed_at` datetime DEFAULT NULL COMMENT 'Lúc khách mở báo cáo lần đầu (UTC)',
  `logged_at` datetime NOT NULL,
  `created_by` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `corrects_log_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> horse_logs.id',
  `client_request_id` varchar(64) DEFAULT NULL COMMENT 'Mã do máy sinh để chống gửi trùng (G2)',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_horse_logs_client_request` (`created_by`,`client_request_id`),
  KEY `idx_horse_logs_horse_logged_at` (`horse_id`,`logged_at`),
  KEY `fk_horse_logs_leg_id` (`leg_id`),
  KEY `fk_horse_logs_created_by` (`created_by`),
  KEY `fk_horse_logs_corrects_log_id` (`corrects_log_id`),
  KEY `idx_horse_logs_report` (`horse_id`,`report_status`,`logged_at`),
  CONSTRAINT `fk_horse_logs_corrects_log_id` FOREIGN KEY (`corrects_log_id`) REFERENCES `horse_logs` (`id`),
  CONSTRAINT `fk_horse_logs_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_horse_logs_horse_id` FOREIGN KEY (`horse_id`) REFERENCES `horses` (`id`),
  CONSTRAINT `fk_horse_logs_leg_id` FOREIGN KEY (`leg_id`) REFERENCES `legs` (`id`),
  CONSTRAINT `ck_horse_logs_hr` CHECK (((`heart_rate_bpm` is null) or (`heart_rate_bpm` between 10 and 200))),
  CONSTRAINT `ck_horse_logs_sent` CHECK (((`report_status` is null) or (`report_status` = 'DRAFT') or (`sent_at` is not null))),
  CONSTRAINT `ck_horse_logs_temp` CHECK (((`body_temp_c` is null) or (`body_temp_c` between 30.0 and 45.0))),
  CONSTRAINT `ck_horse_logs_viewed` CHECK (((`customer_viewed_at` is null) or (`report_status` = 'SENT')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sự cố trong chuyến (UC-16, UC-17); không đổi trạng thái đơn
CREATE TABLE IF NOT EXISTS `incidents` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `trip_id` bigint unsigned NOT NULL COMMENT 'FK -> trips.id',
  `leg_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> legs.id',
  `horse_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> horses.id',
  `incident_type` enum('VEHICLE_BREAKDOWN','LONG_TRAFFIC_JAM','HORSE_MEDICAL','DELIVERY_ISSUE') NOT NULL,
  `description` text NOT NULL,
  `urgency` enum('NORMAL','HIGH') NOT NULL DEFAULT 'NORMAL',
  `severity` enum('RED','ORANGE','YELLOW') DEFAULT NULL COMMENT 'Mức độ do tài xế chọn',
  `sub_type` varchar(40) DEFAULT NULL COMMENT 'Mã loại con, danh sách trong packages/shared',
  `damage_target` enum('VEHICLE','HORSE','BOTH') DEFAULT NULL COMMENT 'Hư hại liên quan tới',
  `latitude` decimal(9,6) DEFAULT NULL COMMENT 'Vĩ độ WGS84 lúc báo',
  `longitude` decimal(9,6) DEFAULT NULL COMMENT 'Kinh độ WGS84 lúc báo',
  `location_text` varchar(255) DEFAULT NULL COMMENT 'Mô tả vị trí (reverse geocode)',
  `status` enum('NEW','ACKNOWLEDGED','CLOSED') NOT NULL DEFAULT 'NEW',
  `reported_by` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `reported_at` datetime NOT NULL,
  `received_by` bigint unsigned DEFAULT NULL COMMENT 'FK -> users.id',
  `handling_note` text,
  `closed_at` datetime DEFAULT NULL,
  `client_request_id` varchar(64) DEFAULT NULL COMMENT 'Mã do máy sinh để chống gửi trùng (G2)',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_incidents_client_request` (`reported_by`,`client_request_id`),
  KEY `fk_incidents_trip_id` (`trip_id`),
  KEY `fk_incidents_leg_id` (`leg_id`),
  KEY `fk_incidents_horse_id` (`horse_id`),
  KEY `fk_incidents_reported_by` (`reported_by`),
  KEY `fk_incidents_received_by` (`received_by`),
  KEY `idx_incidents_status` (`status`),
  CONSTRAINT `fk_incidents_horse_id` FOREIGN KEY (`horse_id`) REFERENCES `horses` (`id`),
  CONSTRAINT `fk_incidents_leg_id` FOREIGN KEY (`leg_id`) REFERENCES `legs` (`id`),
  CONSTRAINT `fk_incidents_received_by` FOREIGN KEY (`received_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_incidents_reported_by` FOREIGN KEY (`reported_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_incidents_trip_id` FOREIGN KEY (`trip_id`) REFERENCES `trips` (`id`),
  CONSTRAINT `ck_incidents_lat` CHECK (((`latitude` is null) or (`latitude` between -(90) and 90))),
  CONSTRAINT `ck_incidents_latlng_pair` CHECK (((`latitude` is null) = (`longitude` is null))),
  CONSTRAINT `ck_incidents_lng` CHECK (((`longitude` is null) or (`longitude` between -(180) and 180)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- File tải lên: giấy tờ, giấy phép, ảnh nhật ký, ảnh sự cố
CREATE TABLE IF NOT EXISTS `attachments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `original_name` varchar(255) NOT NULL,
  `file_type` enum('PDF','JPG','PNG') NOT NULL,
  `size_bytes` bigint unsigned NOT NULL,
  `storage_path` varchar(500) NOT NULL,
  `uploaded_by` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `uploaded_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  `horse_log_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> horse_logs.id',
  `incident_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> incidents.id',
  `caption` varchar(100) DEFAULT NULL COMMENT 'Nhãn ảnh',
  PRIMARY KEY (`id`),
  KEY `fk_attachments_uploaded_by` (`uploaded_by`),
  KEY `fk_attachments_horse_log_id` (`horse_log_id`),
  KEY `fk_attachments_incident_id` (`incident_id`),
  CONSTRAINT `fk_attachments_horse_log_id` FOREIGN KEY (`horse_log_id`) REFERENCES `horse_logs` (`id`),
  CONSTRAINT `fk_attachments_incident_id` FOREIGN KEY (`incident_id`) REFERENCES `incidents` (`id`),
  CONSTRAINT `fk_attachments_uploaded_by` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Giấy tờ của từng ngựa theo loại (Flow 2)
CREATE TABLE IF NOT EXISTS `documents` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `horse_id` bigint unsigned NOT NULL COMMENT 'FK -> horses.id',
  `document_type_id` bigint unsigned NOT NULL COMMENT 'FK -> document_types.id',
  `status` enum('NOT_SUBMITTED','SUBMITTED','VALID','INVALID','EXPIRED') NOT NULL DEFAULT 'NOT_SUBMITTED',
  `expiry_date` date DEFAULT NULL,
  `invalid_reason` varchar(255) DEFAULT NULL,
  `reviewed_by` bigint unsigned DEFAULT NULL COMMENT 'FK -> users.id',
  `reviewed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_documents_horse_id_document_type_id` (`horse_id`,`document_type_id`),
  KEY `fk_documents_document_type_id` (`document_type_id`),
  KEY `fk_documents_reviewed_by` (`reviewed_by`),
  CONSTRAINT `fk_documents_document_type_id` FOREIGN KEY (`document_type_id`) REFERENCES `document_types` (`id`),
  CONSTRAINT `fk_documents_horse_id` FOREIGN KEY (`horse_id`) REFERENCES `horses` (`id`),
  CONSTRAINT `fk_documents_reviewed_by` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Các phiên bản file của một giấy tờ
CREATE TABLE IF NOT EXISTS `document_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `document_id` bigint unsigned NOT NULL COMMENT 'FK -> documents.id',
  `version_no` int NOT NULL,
  `attachment_id` bigint unsigned NOT NULL COMMENT 'FK -> attachments.id',
  `uploaded_by` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `uploaded_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_document_versions_attachment_id` (`attachment_id`),
  UNIQUE KEY `uq_document_versions_document_id_version_no` (`document_id`,`version_no`),
  KEY `fk_document_versions_uploaded_by` (`uploaded_by`),
  CONSTRAINT `fk_document_versions_attachment_id` FOREIGN KEY (`attachment_id`) REFERENCES `attachments` (`id`),
  CONSTRAINT `fk_document_versions_document_id` FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`),
  CONSTRAINT `fk_document_versions_uploaded_by` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`),
  CONSTRAINT `ck_document_versions_version_no` CHECK ((`version_no` >= 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Hồ sơ nộp cơ quan: mỗi ngựa × mỗi cơ quan (UC-07); chỉ đơn quốc tế
CREATE TABLE IF NOT EXISTS `dossiers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `horse_id` bigint unsigned NOT NULL COMMENT 'FK -> horses.id',
  `authority_id` bigint unsigned NOT NULL COMMENT 'FK -> authorities.id',
  `status` enum('NOT_SUBMITTED','SUBMITTED','REVIEWING','NEED_INFO','APPROVED','REJECTED') NOT NULL DEFAULT 'NOT_SUBMITTED',
  `submitted_at` datetime DEFAULT NULL,
  `receipt_code` varchar(50) DEFAULT NULL,
  `result_at` datetime DEFAULT NULL,
  `result` varchar(255) DEFAULT NULL,
  `rejection_reason` varchar(255) DEFAULT NULL,
  `permit_attachment_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> attachments.id',
  `specialist_id` bigint unsigned DEFAULT NULL COMMENT 'FK -> users.id',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_dossiers_horse_id_authority_id` (`horse_id`,`authority_id`),
  UNIQUE KEY `uq_dossiers_permit_attachment_id` (`permit_attachment_id`),
  KEY `fk_dossiers_authority_id` (`authority_id`),
  KEY `fk_dossiers_specialist_id` (`specialist_id`),
  CONSTRAINT `fk_dossiers_authority_id` FOREIGN KEY (`authority_id`) REFERENCES `authorities` (`id`),
  CONSTRAINT `fk_dossiers_horse_id` FOREIGN KEY (`horse_id`) REFERENCES `horses` (`id`),
  CONSTRAINT `fk_dossiers_permit_attachment_id` FOREIGN KEY (`permit_attachment_id`) REFERENCES `attachments` (`id`),
  CONSTRAINT `fk_dossiers_specialist_id` FOREIGN KEY (`specialist_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cảnh báo thủ công của Coordinator (UC-19)
CREATE TABLE IF NOT EXISTS `alerts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `trip_id` bigint unsigned NOT NULL COMMENT 'FK -> trips.id',
  `alert_type` enum('TRAFFIC','WEATHER','BORDER') NOT NULL,
  `content` text NOT NULL,
  `sent_by` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `sent_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_alerts_trip_id` (`trip_id`),
  KEY `fk_alerts_sent_by` (`sent_by`),
  CONSTRAINT `fk_alerts_sent_by` FOREIGN KEY (`sent_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_alerts_trip_id` FOREIGN KEY (`trip_id`) REFERENCES `trips` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Thông báo trong ứng dụng
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `recipient_id` bigint unsigned NOT NULL COMMENT 'FK -> users.id',
  `event_type` varchar(50) NOT NULL,
  `content` varchar(500) NOT NULL,
  `related_type` varchar(30) DEFAULT NULL,
  `related_id` bigint unsigned DEFAULT NULL,
  `channel` enum('IN_APP','EMAIL','SMS') DEFAULT NULL,
  `is_read` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  PRIMARY KEY (`id`),
  KEY `idx_notifications_recipient_read` (`recipient_id`,`is_read`,`created_at`),
  CONSTRAINT `fk_notifications_recipient_id` FOREIGN KEY (`recipient_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Nhật ký thay đổi trạng thái và dữ liệu quan trọng
CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `actor_id` bigint unsigned DEFAULT NULL,
  `occurred_at` datetime NOT NULL DEFAULT (utc_timestamp()),
  `entity_type` varchar(30) NOT NULL,
  `entity_id` bigint unsigned NOT NULL,
  `action` varchar(50) NOT NULL,
  `old_value` text,
  `new_value` text,
  `reason` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_audit_logs_entity` (`entity_type`,`entity_id`),
  KEY `idx_audit_logs_occurred_at` (`occurred_at`),
  KEY `fk_audit_logs_actor_id` (`actor_id`),
  CONSTRAINT `fk_audit_logs_actor_id` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
