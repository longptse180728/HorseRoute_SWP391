# Kế hoạch dựng lại dự án (bỏ phần mobile)

Nhóm 1 · Cross-Border Racehorse Transport System · 3 thành viên · 14 ngày

Dự án mẫu: `C:\Users\LENOVO\Desktop\KI_8\WDP\wdp\HorseRoute` (đọc ngày 01/12/2026, chỉ đọc mã nguồn và tài liệu, không chạy script, không mở `.env`).

---

## 1. Dự án mẫu đang có gì

| Phần | Công nghệ | Quy mô | Ghi chú |
| --- | --- | --- | --- |
| `apps/api` | Node 22, Express 5, mysql2 + TypeORM (chủ yếu viết SQL thô), Joi/Zod, JWT, Multer, Socket.IO, Redis, Swagger | 17 module, ~10.000 dòng | `tracking` 4.800 dòng, `trips` 1.900, `orders` 640, `payments` 560 |
| `apps/web` | React 18, Vite, **Ant Design 6**, TanStack Query, Axios, react-hook-form + Zod, Zustand, Leaflet/MapLibre | ~15.000 dòng | Đã có màn hình web cho **Driver và Escort** (`features/tracking/driver`, `escort`) |
| `apps/mobile` | Expo (React Native) | 49 file | **Bỏ** trong kế hoạch này |
| `packages/shared` | Kiểu dữ liệu, enum trạng thái, công thức giá, dữ liệu tỉnh/xã | 15 file | Dùng chung API và web |
| `database/` | `wdp_schema_import.sql` (~40 bảng), seed | | Migration gốc rỗng, 5 cặp migration trùng số |

Kiến trúc chạy: Docker Compose gồm `web` (Nginx + bản build React), `api`, `mysql`, `redis`.

### Bỏ mobile có thiếu gì không?

Không thiếu chức năng. Mọi việc của mobile (Driver xác nhận mốc, gửi GPS, báo sự cố; Escort ghi nhật ký chăm ngựa; Customer theo dõi) **đã có màn hình web tương ứng** trong `apps/web/src/features/tracking`. Bỏ mobile chỉ mất: chạy nền GPS khi khóa màn hình và hàng chờ offline. Trên web, Driver gửi GPS khi tab đang mở là đủ cho đồ án.

---

## 2. Bài học từ báo cáo đánh giá của hội đồng (`docs/danh-gia-hoi-dong-10-11-2026.md`)

Dự án mẫu được ước lượng **6,8 – 7,2 điểm**. Điểm mạnh nên giữ, lỗi nên tránh ngay từ ngày đầu:

**Giữ lại (điểm mạnh):**
- Phân quyền kiểm ở server theo vai trò đọc từ DB, không tin vai trò trong token.
- Transaction có khóa hàng (`SELECT … FOR UPDATE`) khi duyệt đơn, duyệt kế hoạch, phân xe; chống trùng bằng `requestId`.
- Audit log cho đơn, giấy tờ, kế hoạch chuyến.
- File upload: kiểm tra chữ ký nội dung (PDF/JPG/PNG), giới hạn 5 MB, tên UUID, kho riêng tư, tải về qua API có kiểm quyền.

**Tránh lặp lại (lỗi P0/P1 hội đồng đã bắt):**

| Lỗi ở dự án mẫu | Cách làm ngay từ đầu |
| --- | --- |
| Không dựng lại được DB từ repo (migration gốc rỗng, trùng số) | Một file schema gốc + seed, lệnh `npm run db:setup` chạy được trên DB trống; CI chạy đúng lệnh này |
| Thiếu màn Admin quản lý tài khoản | Làm UC-21 trong tuần 1: tạo, khóa, đặt lại mật khẩu, gán loại tổ lái |
| Không hủy được đơn | Làm UC-04: Customer hủy trước khi duyệt, Manager duyệt hủy sau duyệt |
| Login không giới hạn, token 7 ngày không thu hồi được | Rate limit riêng cho `/auth/login`, cột `token_version` để thu hồi khi đổi mật khẩu/khóa |
| Nginx không chuyển `/socket.io`, thiếu `trust proxy`, không có volume file | Cấu hình đúng trong `docker-compose.yml` từ ngày 1–3 |
| Redis bắt buộc nhưng không dùng | **Không dùng Redis** |
| Khách tự bấm "đã thanh toán" | Không làm thanh toán trong MVP (xem mục 3) |
| File dồn dòng, file quá lớn (tracking.service 1.900 dòng) | Chia service theo use case, mỗi file dưới ~400 dòng |
| Test tích hợp lỗi thời, CI đỏ | Test đi kèm từng flow, CI chạy mỗi lần push |

---

## 3. Phạm vi dựng lại

### Giữ (theo 22 use case của nhóm)

| Flow | Use case | Module API | Màn hình web |
| --- | --- | --- | --- |
| Chung | UC-20 đăng nhập, UC-21 tài khoản, UC-22 thống kê | `auth`, `accounts`, `users`, `manager` (thống kê), `notifications` | Đăng nhập khách / nhân viên, đăng ký khách, Admin tài khoản, dashboard thống kê, chuông thông báo |
| 1 | UC-01…04 tạo, duyệt, bổ sung, hủy đơn | `orders` | Form đơn + ngựa (lưu nháp), danh sách đơn Manager, chi tiết duyệt |
| 2 | UC-05…08 giấy tờ, thẩm định, hồ sơ cơ quan | `documents`, `specialist` | Customer upload theo ngựa, Specialist thẩm định, bảng ngựa × cơ quan |
| 3 | UC-09…12 xe, điểm, kế hoạch, phân công, duyệt | `vehicles`, `locations`, `trips` | Coordinator: xe, điểm dừng, lập chặng; Manager: phân công, duyệt kế hoạch |
| 4 | UC-13…19 chặng, nhật ký, sự cố, theo dõi, cảnh báo | `tracking` (chia nhỏ) | Driver: chuyến của tôi, mốc, sự cố; Escort: nhật ký ngựa; Customer: timeline; Coordinator: điều hành, hiệu chỉnh, cảnh báo |

### Đổi cho đúng đề tài

- **Hành lang quốc tế chỉ có Trung Quốc và Campuchia.** File mẫu `apps/api/src/features/trips/border-gates.ts` đang có 5 hành lang đi Trung Quốc và 3 hành lang đi Thái Lan (qua Lào hoặc quá cảnh Campuchia). Giữ 5 hành lang Trung Quốc; bỏ 3 hành lang Thái Lan; **thêm hành lang `KH_MOC_BAI` (Mộc Bài – Bavet) với điểm đến Campuchia** (cặp cửa khẩu này đã có sẵn trong file, chỉ đang dùng để quá cảnh).
- **Vận chuyển trong nước:** đơn có `origin_country = destination_country = VN`, không sinh hồ sơ cơ quan nước ngoài, chặng không có mốc `CUSTOMS_CLEARED`. Join BR-TRP-06 coi Flow 2 đã xong khi đơn không cần hồ sơ cơ quan (cần giảng viên xác nhận).

### Bỏ hoặc để Phase 2

| Phần | Lý do |
| --- | --- |
| `apps/mobile` | Theo yêu cầu; web đã đủ màn hình |
| Bảng giá, báo giá, thanh toán VNPay, hoàn tiền (`pricing`, `payments`, `order_quotes`, `order_receipts`, `payment_sessions`) | Không thuộc 22 use case; là phần gây lỗi P0 nặng nhất ở dự án mẫu. Làm nếu còn thời gian sau ngày 11 |
| Redis, Supabase Storage | Không cần; lưu file trên volume Docker |
| Bản đồ GPS thời gian thực, tự lập lộ trình bằng OSRM (`trackmap`, `route-autoplan`) | Tốn công; MVP dùng danh mục điểm dừng có sẵn và timeline mốc. Thêm bản đồ tĩnh nếu còn thời gian |
| Ngoại lệ giao hàng, ảnh chăm sóc, phản hồi sự cố nhiều vòng | Mở rộng của dự án mẫu, ngoài 22 use case |

---

## 4. Stack đã chốt (01/12/2026)

Nhóm chọn **theo dự án mẫu: mysql2 + Ant Design**, để dùng lại tối đa service, câu SQL và màn hình trong 14 ngày.

| Tầng | Công nghệ |
| --- | --- |
| Frontend | React 18, Vite, **Ant Design**, React Router, TanStack Query, Axios, Socket.IO client; build ra file tĩnh cho Nginx |
| Backend | Node.js 22, Express 5, **mysql2** (viết SQL, dùng transaction và `SELECT … FOR UPDATE`), JWT, Multer, Socket.IO, Swagger |
| Database | MySQL 8; cấu trúc bảng quản lý bằng `database/schema.sql` + `seed.sql` + lệnh `db:setup`; ERD vẽ trên MySQL Workbench |
| Hạ tầng, quy trình | Docker Compose (web, api, db), GitHub + GitHub Actions, Postman, Vitest |

**Bỏ so với dự án mẫu:** TypeORM (cài nhưng gần như không dùng, hội đồng đã hỏi), Redis (bắt buộc khởi động nhưng không dùng), Supabase Storage. Các thư viện đã duyệt trước đó (Prisma, MUI) không dùng nữa.

Vì không có ORM, mọi thay đổi cấu trúc bảng phải sửa trong `schema.sql` (hoặc thêm file `database/migrations/NNN-ten.sql` đánh số không trùng) và chạy lại `db:setup` trên DB trống trong CI. Đây chính là chỗ dự án mẫu bị trừ điểm.

**Monorepo.** Dự án mẫu dùng pnpm workspace. Đề xuất giữ cấu trúc `apps/api`, `apps/web`, `packages/shared` nhưng có thể dùng npm workspaces nếu cả nhóm chưa quen pnpm.

---

## 5. Cơ sở dữ liệu (lấy từ `database/wdp_schema_import.sql`)

**Giữ 24 bảng:** `users`, `crew_profiles`, `account_avatars` (tùy chọn), `orders`, `horses`, `document_types`, `documents`, `document_versions`, `attachments`, `authorities`, `dossiers`, `locations`, `vehicles`, `trips`, `trip_vehicles`, `legs`, `leg_milestones`, `trip_assignments`, `horse_logs`, `incidents`, `alerts`, `notifications`, `audit_logs`, `system_parameters`.

**Bỏ:** `pricing_versions`, `pricing_publish_lock`, `order_quotes`, `order_receipts`, `payment_sessions`, `trip_positions`, `location_routes`, `leg_waypoint_checkins`, `horse_care_activities`, `incident_responses`, `delivery_exceptions`, `customer_profile_files`, `customer_horse_profiles`, `specialist_assessments`, `carriers`.

**Thêm/sửa:**
- `users.token_version` (thu hồi token).
- Seed `authorities` cho cơ quan kiểm dịch/hải quan Việt Nam, Trung Quốc, Campuchia; seed `locations` gồm cửa khẩu Trung Quốc + Mộc Bài – Bavet và một số trạm nghỉ.
- `system_parameters`: D (số ngày chờ bổ sung), L (số ngày tối thiểu trước khởi hành), N (hạn giấy tờ sau ngày đến), T (phút nhập bù mốc).

Kết quả: `database/schema.sql` + `database/seed.sql` + `npm run db:setup`. Long vẽ ERD trên MySQL Workbench từ chính file này.

---

## 6. Kế hoạch 14 ngày cho 3 người

> **Đã thay bằng bảng chi tiết trong [`ke-hoach-chi-tiet-A-Z.md`](ke-hoach-chi-tiet-A-Z.md) mục 9** (có mã việc, phụ thuộc, tiêu chí xong). Bảng dưới đây giữ lại để tham khảo.

Mảng chính: **Long** phân tích, DB, kiểm thử · **Chính** backend, DevOps · **Đức Anh** frontend.

### Giai đoạn 1 · Ngày 1–3 · Nền móng (mốc: chạy được `docker compose up`, đăng nhập được)

| Ngày | Long | Chính | Đức Anh |
| --- | --- | --- | --- |
| 1 | Chốt danh sách bảng, viết `schema.sql` | Tạo repo, khung monorepo, Express + mysql2 (pool kết nối), cấu trúc module, middleware lỗi, log, Swagger | Khung Vite + React + Router + Ant Design, layout theo vai trò (lấy từ `apps/web/src/components/layout`) |
| 2 | `seed.sql`: tài khoản 6 vai trò, cơ quan, cửa khẩu VN–CN, VN–KH, loại giấy tờ, tham số D/L/N/T | `auth`: đăng ký khách, đăng nhập, JWT + `token_version`, rate limit login, middleware phân quyền | Trang đăng nhập khách và nhân viên, đăng ký, lưu phiên, Axios interceptor, guard theo vai trò |
| 3 | ERD trên Workbench; bảng test case cho Flow 1–2 từ exception flow | Docker Compose (web Nginx có `/api` và `/socket.io`, api, mysql, volume file), `db:setup`, CI GitHub Actions | `accounts` UI: Admin danh sách, tạo, khóa, đặt lại mật khẩu (UC-21) |

### Giai đoạn 2 · Ngày 4–7 · Đơn và hồ sơ (mốc: Flow 1, 2 chạy hết luồng)

| Ngày | Long | Chính | Đức Anh |
| --- | --- | --- | --- |
| 4 | Test API auth, accounts (Postman + unit) | `orders`: lưu nháp, gửi, kiểm BR-ORD-01/02/03, khóa hàng, audit, thông báo | Form đơn: địa chỉ, trong nước/quốc tế, ngựa, lưu nháp, lỗi từng trường |
| 5 | Test Flow 1 theo test case âm | `orders`: duyệt (sinh documents, dossiers, trip DRAFT), từ chối, yêu cầu bổ sung, hủy (UC-04), tự hủy sau D ngày | Manager: danh sách đơn lọc trạng thái, chi tiết, duyệt/từ chối/bổ sung có lý do |
| 6 | Seed loại giấy tờ theo tuyến; kiểm hạn N ngày | `documents`: upload phiên bản (Multer, kiểm chữ ký file), thẩm định, hết hạn, tải file có kiểm quyền | Customer: hồ sơ theo ngựa, upload, xem phiên bản và lý do không hợp lệ |
| 7 | Test Flow 2; chạy lại test Flow 1 | `dossiers`: nộp cơ quan, kết quả mỗi ngựa × cơ quan; bỏ qua với đơn trong nước | Specialist: danh sách cần thẩm định, thẩm định, bảng ngựa × cơ quan |

### Giai đoạn 3 · Ngày 8–11 · Chuyến và chặng (mốc: đủ 4 flow)

| Ngày | Long | Chính | Đức Anh |
| --- | --- | --- | --- |
| 8 | Test case Flow 3–4; seed xe, tổ lái | `vehicles`, `locations` CRUD; `trips`: lưu kế hoạch chặng, kiểm sức chứa BR-TRP-02, thêm chặng cửa khẩu cho đơn quốc tế | Coordinator: quản lý xe, điểm dừng, lập kế hoạch chặng |
| 9 | Test Flow 3 | `trips`: phân công Driver/Escort, gửi duyệt, Manager duyệt/trả lại có khóa; Join BR-TRP-06 → Sẵn sàng khởi hành | Manager: phân công, duyệt kế hoạch; trạng thái sẵn sàng |
| 10 | Test mốc chặng (thứ tự, thời điểm, nhập bù) | `tracking`: mốc chặng tuần tự BR-LEG-01/03, `CUSTOMS_CLEARED` cho quốc tế, hiệu chỉnh có lý do, Socket.IO đẩy cập nhật; đơn tự chuyển IN_TRANSIT → DELIVERED | Driver: chuyến của tôi, xác nhận mốc, báo sự cố (lấy từ `features/tracking/driver`) |
| 11 | Test sự cố, nhật ký, cảnh báo | `tracking`: nhật ký ngựa, sự cố (không đổi trạng thái đơn), cảnh báo thủ công; `manager` thống kê UC-22 | Escort nhật ký ngựa; Customer timeline realtime; Coordinator điều hành, hiệu chỉnh, cảnh báo |

### Giai đoạn 4 · Ngày 12–14 · Kiểm thử và nộp (mốc: demo)

| Ngày | Long | Chính | Đức Anh |
| --- | --- | --- | --- |
| 12 | Chạy toàn bộ test case; ghi lỗi | Sửa lỗi backend; CI xanh; seed demo một đơn quốc tế (Hà Nội → Côn Minh) và một đơn trong nước | Dashboard thống kê Manager; sửa lỗi giao diện |
| 13 | Báo cáo: SRS rút gọn, ERD, bảng test case, hướng dẫn chạy | Thử `git clone` → `docker compose up` → `db:setup` trên máy sạch | Rà responsive, trạng thái rỗng và lỗi; chụp màn hình cho báo cáo |
| 14 | Slide, kịch bản demo | Dự phòng: video demo | Dự phòng: video demo |

Nếu còn thời gian sau ngày 11: bản đồ tuyến tĩnh (Leaflet) cho Customer, rồi mới tới báo giá/thanh toán.

---

## 7. Cách dùng lại code mẫu

- **Chép có chọn lọc, không chép cả repo.** Mỗi module chép từ `apps/api/src/features/<module>` hoặc `apps/web/src/features/<module>`, đọc lại, bỏ phần thuộc mục "Bỏ", tách file lớn.
- **Thứ tự chép:** `shared/core` (lỗi, log, response) → `auth` → `orders` → `documents` → `vehicles`, `locations` → `trips` → `tracking`.
- **Không chép:** `payments`, `pricing`, `trackmap`, `route-autoplan`, `apps/mobile`, các script `apply-*-migration.cjs`, thư mục `backups/`, file `.env`, `ca.pem`.
- Postman: dự án mẫu có `PostMan/Flow03.postman_collection.json`; dựng bộ mới theo cùng kiểu cho cả 4 flow.

---

## 8. Rủi ro

| Rủi ro | Cách giảm |
| --- | --- |
| Flow 4 lớn nhất (dự án mẫu 4.800 dòng) | Chỉ làm 7 use case UC-13…19; bỏ GPS, waypoint, ảnh chăm sóc |
| Một người ốm 1–2 ngày | Long nắm cả FE và BE ở mức đọc được để thế chỗ; mỗi ngày đẩy code lên nhánh riêng |
| Join kẹt với đơn trong nước | Chốt với giảng viên trước ngày 3 |
| Chép code mẫu mang theo lỗi cũ | Đối chiếu bảng mục 2 khi review từng PR |
