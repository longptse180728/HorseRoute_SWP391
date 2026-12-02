# Kế hoạch chi tiết từ A đến Z

**Cross-Border Racehorse Transport System · Nhóm 1**
Phạm Trương Long (SE180728) · Lê Đức Anh (SE183815) · Nguyễn Viết Chính (SE180707)
Thời lượng: 14 ngày làm việc liên tục, tính từ ngày khởi động (Ngày 1).
Stack đã chốt: React 18 + Vite + Ant Design · Node.js 22 + Express 5 + mysql2 · MySQL 8 · Docker Compose · GitHub Actions.
Tài liệu nền: `Chặng 5 Use case + Workflow` (22 UC, 4 flow), [`ke-hoach-dung-lai-du-an.md`](ke-hoach-dung-lai-du-an.md) (phạm vi, phần dùng lại từ dự án mẫu `KI_8\WDP\wdp\HorseRoute`).

---

## Mục lục

1. [Trả lời nhanh: làm phần nào trước?](#1-trả-lời-nhanh-làm-phần-nào-trước)
1b. [Danh sách công nghệ đầy đủ](#1b-danh-sách-công-nghệ-đầy-đủ)
2. [Làm việc với AI như các dự án lớn](#2-làm-việc-với-ai-như-các-dự-án-lớn)
3. [Giai đoạn 0: khởi động dự án (Ngày 1 buổi sáng)](#3-giai-đoạn-0-khởi-động-dự-án-ngày-1-buổi-sáng)
4. [DB làm gì](#4-db-làm-gì)
5. [BE làm gì](#5-be-làm-gì)
6. [FE làm gì: thiết kế trước, màn hình sau](#6-fe-làm-gì-thiết-kế-trước-màn-hình-sau)
7. [Docker và DevOps làm thế nào](#7-docker-và-devops-làm-thế-nào)
8. [Kiểm thử](#8-kiểm-thử)
9. [Bảng kế hoạch 14 ngày (từng việc, từng người)](#9-bảng-kế-hoạch-14-ngày)
10. [Quy trình hằng ngày, Git, định nghĩa "xong"](#10-quy-trình-hằng-ngày-git-định-nghĩa-xong)
11. [Rủi ro và phương án](#11-rủi-ro-và-phương-án)
12. [Nguồn tham khảo](#12-nguồn-tham-khảo)

---

## 1. Trả lời nhanh: làm phần nào trước?

**Không làm hết FE rồi mới BE, cũng không làm hết BE rồi mới FE.** Cả hai cách đều khiến 2 trong 3 người ngồi chờ, và lỗi ghép nối chỉ lộ ra vào tuần 2. Các dự án lớn làm theo hai bước:

**Bước 1 · "Hợp đồng" trước (Ngày 1–2), ba người làm song song ba thứ mà mọi việc sau đều dựa vào:**

| Người | Hợp đồng | Vì sao phải có trước |
| --- | --- | --- |
| Long | **Schema DB** (`schema.sql`, ERD) | Mọi API và màn hình đều đọc/ghi các bảng này. Đổi bảng muộn là phải sửa cả BE lẫn FE |
| Chính | **Danh sách API** (đường dẫn, quyền, dữ liệu gửi/nhận) trong Swagger | FE gọi đúng API ngay từ đầu, có thể dùng dữ liệu giả trong lúc BE chưa xong |
| Đức Anh | **Bộ thiết kế** (màu, chữ, khoảng cách, bố cục, component dùng chung) | Mọi màn hình sau dùng chung, không mỗi màn một kiểu, không phải sửa lại hàng loạt |

**Bước 2 · Làm theo "lát dọc" (Ngày 3–11):** mỗi flow đi trọn một vòng DB → BE → FE → test rồi mới sang flow kế. Hết mỗi giai đoạn có một thứ **chạy được thật** để demo.

```
Ngày 1–2   [DB schema]  [API contract]  [Design system]      ← hợp đồng, song song
Ngày 3     Nền: auth + phân quyền + layout + Docker            ← đăng nhập được
Ngày 4–7   Flow 1 (đơn)  →  Flow 2 (giấy tờ, hồ sơ)            ← mỗi flow: DB → BE → FE → test
Ngày 8–11  Flow 3 (kế hoạch chuyến)  →  Flow 4 (chặng, sự cố)
Ngày 12–14 Kiểm thử toàn bộ, sửa lỗi, tài liệu, demo
```

Nếu buộc phải chọn **một** phần làm trước tiên: **DB**. Bảng là gốc của dữ liệu; API là cách đọc ghi bảng; màn hình là cách hiển thị API.

---

## 1b. Danh sách công nghệ đầy đủ

Mỗi task trên GitHub Project ghi rõ công nghệ dùng, lấy từ bảng này.

| Tầng | Công nghệ | Dùng để |
| --- | --- | --- |
| Chung | **TypeScript 5** | Ngôn ngữ cho cả FE, BE và `packages/shared` |
| | **pnpm 12** (workspace, khóa phiên bản trong `packageManager`) | Quản lý thư viện monorepo `apps/api`, `apps/web`, `packages/shared` |
| | **Zod** | Kiểm tra dữ liệu vào API và form, schema dùng chung FE–BE |
| | **ESLint + Prettier** | Bắt lỗi code, định dạng thống nhất |
| Frontend | **React 18 + Vite** | Giao diện, chạy dev, build file tĩnh |
| | **Ant Design 5** (+ `@ant-design/icons`) | Bộ component; theme qua `ConfigProvider`, tiếng Việt `vi_VN` |
| | **React Router 6** | Định tuyến, guard theo vai trò |
| | **TanStack Query 5 + Axios** | Gọi API, cache, làm mới sau khi ghi |
| | **react-hook-form + @hookform/resolvers/zod** | Form nhiều trường, lỗi từng trường |
| | **dayjs** | Ngày giờ, định dạng tiếng Việt |
| | **socket.io-client** | Nhận cập nhật realtime |
| Backend | **Node.js 22 + Express 5** | Máy chủ API |
| | **mysql2** (promise pool) | Gửi SQL có tham số, transaction, `SELECT … FOR UPDATE` |
| | **bcryptjs** | Băm mật khẩu bằng bcrypt, viết thuần JavaScript (không cần trình biên dịch C++ trên Windows và Docker Alpine) |
| | **jsonwebtoken** | JWT đăng nhập, kèm `token_version` để thu hồi |
| | **helmet, cors, express-rate-limit** | Header bảo mật, cho phép web gọi API, giới hạn đăng nhập sai |
| | **Multer** | Nhận file upload (kiểm chữ ký file tự viết) |
| | **socket.io** | Đẩy sự kiện chặng, đơn, sự cố, thông báo |
| | **swagger-ui-express + zod-to-json-schema** | Tài liệu API tại `/docs` |
| Database | **MySQL 8** | Lưu dữ liệu, `utf8mb4` |
| | **MySQL Workbench** | Vẽ ERD, chạy script |
| Hạ tầng | **Docker + Docker Compose** | Container `web`, `api`, `db` |
| | **Nginx** | Phục vụ web, chuyển `/api` và `/socket.io` sang API |
| | **GitHub + GitHub Actions** | Lưu code, PR, CI |
| | **GitHub Projects** | Bảng việc theo flow |
| Kiểm thử | **Vitest** | Test đơn vị FE và BE |
| | **Supertest** | Test tích hợp API với MySQL tạm |
| | **Postman** | Bộ request theo 4 flow, chạy tay |
| | **Playwright** (nếu kịp) | E2E một luồng trọn |

**Không dùng:** Prisma, MUI, TypeORM, Redis, Supabase, Zustand, Nodemailer (quên mật khẩu do Admin đặt lại), mobile Expo.

---

## 2. Làm việc với AI như các dự án lớn

Các nhóm đang dùng AI hiệu quả (GitHub, Microsoft, Anthropic và cộng đồng dùng Claude Code, Copilot) có chung một cách làm. Nhóm áp dụng như sau:

### 2.1. Viết đặc tả trước, cho AI viết code sau (spec-driven development)

GitHub phát hành bộ công cụ **Spec Kit** dựa trên ý này: AI viết code tốt khi được đưa một đặc tả rõ ràng, thay vì một câu lệnh mơ hồ. Chuỗi làm việc:

| Bước | Tài liệu | Ở dự án này |
| --- | --- | --- |
| 1. Nguyên tắc (constitution) | Quy ước không đổi của dự án | `AGENTS.md` (mục 2.2) |
| 2. Đặc tả (spec) | Việc cần làm, không nói cách làm | Use case trong `Chặng 5` + rule BR |
| 3. Kế hoạch kỹ thuật (plan) | Bảng, API, màn hình | File này + Swagger + `schema.sql` |
| 4. Danh sách việc (tasks) | Việc nhỏ, kiểm thử được | Bảng mục 9, mỗi dòng có mã việc |
| 5. Làm (implement) | Code + test | Mỗi việc một nhánh, một PR |

**Quy tắc khi giao việc cho AI:** dán đúng use case, rule BR, bảng liên quan và API cần làm vào câu lệnh. Ví dụ tốt:

> "Làm API `POST /orders/:id/decision` theo UC-02. Rule: BR-ORD-05 (từ chối/bổ sung bắt buộc ghi chú), chỉ đơn `PENDING` mới được xử lý, khóa hàng bằng `SELECT … FOR UPDATE`. Bảng `orders`, `audit_logs`, `notifications`. Theo mẫu module `orders` hiện có. Viết kèm test cho 4 nhánh lỗi 4b, 4c, 4d."

Ví dụ tệ: "Làm chức năng duyệt đơn."

### 2.2. File ngữ cảnh `AGENTS.md` ở gốc repo

AI đọc file này mỗi lần làm việc với repo. Kinh nghiệm chung của cộng đồng:

- **Ngắn, chỉ ghi điều AI hay làm sai.** Thử mỗi dòng bằng câu hỏi của Anthropic: "Bỏ dòng này thì AI có làm sai không?" Không thì xóa.
- **Không chép cây thư mục, không viết khẩu hiệu** kiểu "viết code sạch".
- **Mỗi luật chỉ ra cách kiểm tra** (lệnh test nào sẽ đỏ nếu vi phạm).
- **Tách tài liệu chi tiết ra file riêng**, `AGENTS.md` chỉ trỏ tới (ví dụ `docs/db.md`, `docs/api.md`).
- **Sửa ngay khi lỗi thời**: file sai còn tệ hơn không có file.
- Dùng Claude Code thì tạo `CLAUDE.md` trỏ về `AGENTS.md` để mọi công cụ đọc cùng một nguồn.

Nội dung khởi đầu (Chính tạo ở việc `T0-03`):

```md
# AGENTS.md
- Lệnh: `pnpm dev:infra`, `pnpm db:setup`, `pnpm dev:api`, `pnpm dev:web`, `pnpm test`, `pnpm lint`.
- DB: chỉ đổi bảng trong `database/schema.sql` hoặc `database/migrations/NNN-*.sql` (số không trùng). CI chạy `db:setup` 2 lần trên DB trống.
- API: mọi route đi qua `requireAuth` + `requireRole`. Đổi trạng thái = transaction + `SELECT … FOR UPDATE` + ghi `audit_logs`.
- Không dùng TypeORM, Prisma, Redis. SQL viết bằng mysql2 có tham số `?`, không nối chuỗi.
- Web: chỉ dùng token màu trong `apps/web/src/styles/theme-tokens.ts`, không viết mã màu trong component.
- Không commit `.env`, file trong `var/`, ảnh/PDF thật của khách.
- Chi tiết: docs/db.md, docs/api.md, docs/ui.md, docs/test.md.
```

### 2.3. Thói quen làm việc với AI

| Thói quen | Lý do | Cách làm |
| --- | --- | --- |
| **Khám phá → lập kế hoạch → code → kiểm tra** | AI làm thẳng vào code dễ đi sai hướng | Bảo AI đọc code liên quan và đề xuất kế hoạch trước; duyệt kế hoạch rồi mới cho code (Claude Code: plan mode) |
| **Việc nhỏ** | Ngữ cảnh của AI đầy nhanh, đầy rồi thì làm kém đi | Mỗi phiên AI một việc trong bảng mục 9; xong thì mở phiên mới |
| **Test là lan can** | AI dễ viết code "trông đúng" | Viết test cho nhánh lỗi trước hoặc cùng lúc; AI phải chạy test và báo kết quả |
| **Người duyệt mọi PR** | AI không chịu trách nhiệm | Người khác trong nhóm review; tác giả phải giải thích được từng dòng khi hội đồng hỏi |
| **Lệnh lặp lại thành mẫu** | Đỡ gõ lại, ra kết quả đồng đều | Lưu câu lệnh mẫu: "tạo module mới", "viết test cho use case", "tạo màn hình danh sách" trong `docs/prompts.md` |
| **Không đưa bí mật cho AI** | Lộ mật khẩu, khóa | Không dán `.env`, mật khẩu thật, dữ liệu khách thật vào câu lệnh |

### 2.4. Học cách thiết kế giao diện từ sản phẩm lớn

Phần mềm quản lý vận hành tốt (Linear, Vercel Dashboard, Stripe Dashboard, Ant Design Pro) dùng chung một bộ mẫu. Nhóm làm theo:

- **Danh sách → chi tiết:** bảng có bộ lọc và tìm kiếm ở trên; bấm một dòng mở chi tiết (trang riêng hoặc ngăn kéo bên phải). Không nhồi mọi thứ vào một trang.
- **Trạng thái bằng thẻ màu cố định:** mỗi trạng thái một màu, dùng giống nhau ở mọi màn hình.
- **Một hành động chính mỗi màn hình:** nút chính màu thương hiệu; hành động nguy hiểm (từ chối, hủy) màu đỏ và luôn hỏi xác nhận kèm lý do.
- **Trạng thái rỗng, đang tải, lỗi luôn được thiết kế:** không để trang trắng.
- **Dòng thời gian (timeline) cho mọi thứ có lịch sử:** đơn, hồ sơ, chặng.

---

## 3. Giai đoạn 0: khởi động dự án (Ngày 1 buổi sáng)

Cả nhóm làm cùng nhau trong 2–3 giờ đầu.

| Mã | Việc | Người | Kết quả |
| --- | --- | --- | --- |
| T0-01 | Đọc lại 22 UC, chốt phạm vi MVP và phần bỏ (theo `ke-hoach-dung-lai-du-an.md` mục 3) | Cả nhóm | Danh sách UC MVP có dấu ✓ |
| T0-02 | Tạo repo GitHub, mời thành viên, bật bảo vệ nhánh `main` (phải qua PR, phải có 1 người duyệt, CI phải xanh) | Chính | Repo trống có `main` được bảo vệ |
| T0-03 | Khung monorepo pnpm: `apps/api`, `apps/web`, `packages/shared`, `database/`, `docker/`, `docs/`; thêm `AGENTS.md`, `CLAUDE.md`, `.gitignore`, `.env.example`, `README.md` | Chính | `pnpm install` chạy được |
| T0-04 | Tạo bảng việc (GitHub Projects) từ bảng mục 9, mỗi việc một thẻ có mã | Long | Bảng Kanban: Cần làm / Đang làm / Chờ duyệt / Xong |
| T0-05 | Cài công cụ trên cả 3 máy: Node 22, pnpm 9, Docker Desktop, MySQL Workbench, Postman, VS Code + ESLint + Prettier | Từng người | Mỗi máy chạy được `docker run hello-world` |
| T0-06 | Thống nhất quy ước: tên nhánh, commit, PR, tên bảng/cột, tên API (mục 10) | Cả nhóm | `docs/quy-uoc.md` |

---

## 4. DB làm gì

Người chính: **Long**. Kết quả cuối: `database/schema.sql`, `database/seed.sql`, lệnh `pnpm db:setup`, ERD trên MySQL Workbench, `docs/db.md`.

### 4.1. Thứ tự làm

| Bước | Việc | Chi tiết |
| --- | --- | --- |
| 1 | Liệt kê thực thể từ use case | Gạch chân danh từ trong 22 UC: người dùng, đơn, ngựa, giấy tờ, hồ sơ cơ quan, chuyến, chặng, mốc, xe, điểm, sự cố, nhật ký, cảnh báo, thông báo, nhật ký hệ thống |
| 2 | Lấy schema dự án mẫu làm gốc | Mở `KI_8\WDP\wdp\HorseRoute\database\wdp_schema_import.sql`; giữ 24 bảng, bỏ 15 bảng theo `ke-hoach-dung-lai-du-an.md` mục 5 |
| 3 | Vẽ ERD trên MySQL Workbench | Reverse engineer từ `schema.sql` sau khi chạy; chỉnh vị trí theo 4 cụm: Người dùng · Đơn và hồ sơ · Chuyến và chặng · Hệ thống |
| 4 | Chốt enum trạng thái khớp bảng state ở Chặng 3 | Bảng dưới (4.3) |
| 5 | Ràng buộc và chỉ mục | Khóa ngoại, `UNIQUE`, `NOT NULL`, chỉ mục cho cột lọc và cột khóa ngoại |
| 6 | Seed dữ liệu nền và dữ liệu demo | Bảng 4.5 |
| 7 | Script `db:setup` | Tạo DB nếu chưa có → chạy `schema.sql` → chạy migration chưa chạy → chạy seed nền; chạy lại lần 2 không làm gì |
| 8 | Viết `docs/db.md` | Quy ước, cách thêm bảng/cột, cách reset DB |

### 4.2. Quy ước đặt tên

- Bảng số nhiều, chữ thường, gạch dưới: `orders`, `leg_milestones`.
- Khóa chính `id BIGINT UNSIGNED AUTO_INCREMENT`; khóa ngoại `<bảng số ít>_id`: `order_id`, `horse_id`.
- Thời gian lưu UTC kiểu `DATETIME`; cột `created_at`, `updated_at` ở mọi bảng nghiệp vụ.
- Trạng thái dùng `ENUM` viết hoa: `PENDING`, `APPROVED`.
- Bộ ký tự `utf8mb4`, collation `utf8mb4_unicode_ci` (tên tiếng Việt).

### 4.3. Bảng chính và trạng thái

| Cụm | Bảng | Cột quan trọng | Trạng thái (enum) |
| --- | --- | --- | --- |
| Người dùng | `users` | email (unique), password_hash, full_name, phone, role, account_status, **token_version** | role: `ADMIN, MANAGER, SPECIALIST, COORDINATOR, DRIVER_ESCORT, CUSTOMER` · status: `ACTIVE, LOCKED, PENDING` |
| | `crew_profiles` | user_id, crew_type, work_status | `DRIVER/ESCORT` · `AVAILABLE, RESERVED, IN_TRIP` |
| Đơn | `orders` | order_code (unique), customer_id, origin/destination address + country, **transport_scope**, desired_departure_date, status, manager_note, draft_payload, client_request_id | scope: `DOMESTIC, INTERNATIONAL` · `DRAFT, PENDING, NEED_INFO, REJECTED, APPROVED, PREPARING, READY, IN_TRANSIT, DELIVERED, CANCELLED` |
| | `horses` | order_id, name, passport_no, breed, birth_date, sex, coat_color, order_status | `NORMAL, FLAGGED, REMOVED` |
| Giấy tờ | `document_types`, `documents`, `document_versions`, `attachments` | documents: horse_id, document_type_id, status, expiry_date, invalid_reason | `NOT_SUBMITTED, SUBMITTED, VALID, INVALID, EXPIRED` |
| Hồ sơ cơ quan | `authorities`, `dossiers` | authorities: name, type, country · dossiers: horse_id, authority_id, status, receipt_code, permit_attachment_id | `NOT_SUBMITTED, SUBMITTED, REVIEWING, NEED_INFO, APPROVED, REJECTED` |
| Chuyến | `trips`, `trip_vehicles`, `trip_assignments` | trips: order_id, plan_status, planned_departure_at · assignments: trip_id, user_id, role | `DRAFT, PENDING_APPROVAL, APPROVED` |
| Chặng | `legs`, `leg_milestones` | legs: trip_id, seq_no, from/to_location_id, status · milestones: leg_id, milestone_type, occurred_at, recorded_by | leg: `NOT_STARTED, MOVING, AT_STOP, COMPLETED` · milestone: `DEPARTED, ARRIVED_AT_STOP, CUSTOMS_CLEARED, DELIVERED` |
| Danh mục | `locations`, `vehicles` | locations: name, type, country, lat/lng · vehicles: license_plate, type, capacity_stalls, status | location: `BORDER, QUARANTINE_STATION, REST_STOP, …` · vehicle: `AVAILABLE, RESERVED, IN_TRANSIT` |
| Vận hành | `horse_logs`, `incidents`, `alerts` | incidents: trip_id, leg_id, type, severity, status | incident: `NEW, ACKNOWLEDGED, CLOSED` |
| Hệ thống | `notifications`, `audit_logs`, `system_parameters` | audit: actor_id, entity_type, entity_id, action, old_value, new_value, reason | |

Cột **`transport_scope`** là cột mới so với dự án mẫu: `DOMESTIC` khi nước đi = nước đến = `VN`; `INTERNATIONAL` khi nước đến là `CN` hoặc `KH`. Ràng buộc `CHECK (destination_country IN ('VN','CN','KH'))`.

### 4.4. Chỉ mục bắt buộc

`orders(customer_id, status)`, `orders(status, created_at)`, `horses(order_id)`, `documents(horse_id, status)`, `dossiers(horse_id)`, `trips(order_id)`, `legs(trip_id, seq_no)` unique, `leg_milestones(leg_id, milestone_type)` unique, `trip_assignments(trip_id, user_id)` unique, `notifications(recipient_id, is_read, created_at)`, `audit_logs(entity_type, entity_id)`.

### 4.5. Dữ liệu seed

| Loại | Nội dung |
| --- | --- |
| Nền (luôn chạy) | `document_types` (hộ chiếu ngựa, giấy kiểm dịch, giấy chứng nhận sức khỏe, giấy tiêm phòng…), `authorities` (cơ quan thú y, hải quan, kiểm dịch của VN, CN, KH), `locations` (5 cặp cửa khẩu VN–CN, cặp Mộc Bài – Bavet VN–KH, 4–6 trạm nghỉ), `system_parameters` (D, L, N, T) |
| Demo (lệnh riêng `pnpm db:seed:demo`) | 1 tài khoản mỗi vai trò (Admin, Manager, Specialist, Coordinator, 2 Driver, 2 Escort, 2 Customer); 3 xe (LIGHT, MEDIUM, HEAVY); 4 đơn ở các trạng thái khác nhau: 1 trong nước đã giao, 1 sang Côn Minh đang vận chuyển, 1 sang Phnom Penh chờ duyệt, 1 cần bổ sung |

Mật khẩu demo chỉ ghi trong `seed-demo.sql` và `docs/tai-khoan-demo.md`, không dùng lại mật khẩu thật của ai.

### 4.6. Danh sách kiểm tra DB

- [ ] `pnpm db:setup` trên DB trống tạo đủ bảng; chạy lần 2 không lỗi, không đổi gì.
- [ ] Mọi khóa ngoại có chỉ mục.
- [ ] Mọi enum khớp bảng state Chặng 3.
- [ ] ERD xuất PNG đưa vào báo cáo.
- [ ] Không còn bảng thanh toán, báo giá, GPS.

---

## 5. BE làm gì

Người chính: **Chính** (Long kèm test). Kết quả cuối: `apps/api` chạy ở cổng 3000, Swagger ở `/docs`, test xanh trên CI.

### 5.1. Cấu trúc thư mục

```
apps/api/src
├── index.ts                  khởi động: đọc env → kết nối MySQL → tạo app → mở HTTP + Socket.IO; tắt có thứ tự
├── app.ts                    Express: helmet, cors, json, request-id, rate limit, routes, error handler
├── config/                   env.ts (kiểm tra biến bắt buộc), db.ts (mysql2 pool)
├── core/                     errors.ts (AppError + mã lỗi), http.ts (gửi kết quả chuẩn), tx.ts (helper transaction)
├── middlewares/              auth.ts (requireAuth, requireRole), validate.ts (zod), error.ts, rate-limit.ts
├── shared/                   audit.ts (ghi audit_logs), notify.ts (thông báo + phát socket), socket.ts, upload.ts (Multer + kiểm chữ ký file)
├── features/
│   ├── auth/                 routes · controller · service · repository · schema (zod)
│   ├── accounts/  orders/  documents/  dossiers/  vehicles/  locations/  trips/  tracking/  notifications/  stats/
└── docs/swagger.ts           ghép zod schema thành OpenAPI
```

Mỗi module 5 file, mỗi file dưới ~400 dòng:

| File | Làm gì | Không làm gì |
| --- | --- | --- |
| `*.routes.ts` | Khai báo đường dẫn, gắn `requireRole`, `validate`, Swagger | Không có logic |
| `*.controller.ts` | Lấy dữ liệu từ request, gọi service, trả kết quả | Không viết SQL |
| `*.service.ts` | Luật nghiệp vụ (BR), transaction, audit, thông báo | Không đọc `req`, `res` |
| `*.repository.ts` | Câu SQL bằng mysql2 có tham số `?` | Không kiểm luật |
| `*.schema.ts` | Zod schema cho dữ liệu vào/ra | |

### 5.2. Phần lõi làm trước (Ngày 1–3)

| Mã | Việc | Chi tiết, tiêu chí xong |
| --- | --- | --- |
| BE-01 | Khởi động và tắt | Thiếu biến env bắt buộc thì dừng và báo tên biến; tắt nhận SIGTERM, đóng HTTP rồi đóng pool |
| BE-02 | Pool mysql2 + helper transaction | `withTx(async (conn) => …)` tự `beginTransaction`/`commit`/`rollback`/`release` |
| BE-03 | Lỗi chuẩn | Mọi lỗi trả `{ error: { code, message, fields?, requestId } }`; mã: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `INTERNAL` 500 |
| BE-04 | Log có `requestId` | Mỗi request một id, trả trong header `X-Request-Id` |
| BE-05 | Xác thực | Mật khẩu băm bằng **bcryptjs** (cost 12), không bao giờ lưu dạng chữ thường; đăng ký Customer, đăng nhập, JWT 60 phút chứa `sub` và `tv` (token_version); đổi mật khẩu/khóa tài khoản tăng `token_version` làm token cũ hết hiệu lực |
| BE-06 | Phân quyền | `requireRole('MANAGER')` đọc vai trò **từ DB**, không tin vai trò trong token; Customer chỉ thấy đơn của mình (sai chủ thì 404) |
| BE-07 | Rate limit login | 5 lần sai / 15 phút / email + IP; `app.set('trust proxy', 1)` để đứng sau Nginx vẫn đúng IP |
| BE-08 | Audit + thông báo | `audit(conn, {actor, entity, action, old, new, reason})`, `notify(conn, recipients, event)` chạy trong cùng transaction; sau commit thì phát Socket.IO |
| BE-09 | Upload | Multer lưu `var/uploads/<uuid>`; kiểm 4 byte đầu (PDF `%PDF`, PNG, JPG); tối đa 5 MB; tải về qua API có kiểm quyền |
| BE-10 | Swagger | `/docs` tắt khi `NODE_ENV=production` |

### 5.3. Danh sách API theo flow (hợp đồng FE–BE)

Tiền tố `/api/v1`. Cột "Rule" là luật phải kiểm ở server và là test case âm tương ứng.

**Chung (UC-20, 21, 22)**

| Phương thức, đường dẫn | Vai trò | Rule, ghi chú |
| --- | --- | --- |
| `POST /auth/register` | Công khai | Chỉ tạo Customer |
| `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` | Mọi vai trò | Rate limit; logout tăng `token_version` |
| `POST /auth/change-password` | Mọi vai trò | Mật khẩu ≥ 8 ký tự có chữ và số |
| `GET/POST /admin/accounts` · `PATCH /admin/accounts/:id` · `POST /admin/accounts/:id/lock` · `/unlock` · `/reset-password` | Admin | Không tự khóa chính mình |
| `GET /stats/overview` | Manager | Số đơn theo trạng thái, chuyến đang chạy, sự cố mở (UC-22) |
| `GET /notifications` · `POST /notifications/:id/read` · `POST /notifications/read-all` | Mọi vai trò | |

**Flow 1 · Đơn (UC-01…04)**

| Phương thức, đường dẫn | Vai trò | Rule, ghi chú |
| --- | --- | --- |
| `POST /orders` · `PUT /orders/:id` | Customer | Lưu nháp, chống tạo trùng bằng `clientRequestId` |
| `POST /orders/:id/submit` | Customer | BR-ORD-01 (≥1 ngựa), 02 (điểm đi ≠ điểm đến), 03 (ngày đi ≥ hôm nay + L); lỗi trả theo từng trường |
| `GET /orders` · `GET /orders/:id` | Customer (của mình), Manager, Specialist, Coordinator | Lọc trạng thái, tìm mã, phân trang |
| `POST /orders/:id/decision` | Manager | `APPROVE` / `REJECT` / `NEED_INFO`; BR-ORD-05 lý do bắt buộc; chỉ `PENDING`; khóa hàng; duyệt thì sinh `documents`, `dossiers` (chỉ đơn quốc tế) và `trip` DRAFT |
| `POST /orders/:id/cancel` | Customer (trước duyệt) · Manager (sau duyệt, có lý do) | UC-04; giải phóng xe, tổ lái đã giữ |
| Tác vụ định kỳ | Hệ thống | Đơn `NEED_INFO` quá D ngày → `CANCELLED` (BR-ORD-06) |

**Flow 2 · Giấy tờ, hồ sơ (UC-05…08)**

| Phương thức, đường dẫn | Vai trò | Rule, ghi chú |
| --- | --- | --- |
| `GET /orders/:id/documents` | Customer, Specialist, Manager | Checklist theo ngựa |
| `POST /documents/:id/versions` (multipart) | Customer | Khóa khi hồ sơ cơ quan đang `SUBMITTED/REVIEWING/APPROVED` |
| `POST /documents/:id/review` | Specialist | `VALID` cần ngày hết hạn ≥ ngày đến + N (BR-DOC-03); `INVALID` bắt buộc lý do (BR-DOC-04) |
| `GET /files/:id` | Có quyền với đơn | Tải file riêng tư |
| `GET /orders/:id/dossiers` · `POST /dossiers/:id/status` | Specialist | `SUBMITTED` cần mọi giấy tờ của ngựa `VALID`; `APPROVED` cần file giấy phép |
| `GET/POST/PUT /document-types` | Specialist | UC-08 rút gọn: danh mục giấy tờ theo nước đến |
| Tác vụ định kỳ | Hệ thống | `VALID` quá hạn → `EXPIRED` |

**Flow 3 · Kế hoạch chuyến (UC-09…12)**

| Phương thức, đường dẫn | Vai trò | Rule, ghi chú |
| --- | --- | --- |
| `GET/POST/PUT /vehicles` · `POST /vehicles/:id/deactivate` | Coordinator (Manager đọc) | Không ngừng hoạt động xe đang ở kế hoạch đã duyệt |
| `GET/POST/PUT /locations` | Coordinator | Danh mục điểm (FR-TRP-02) |
| `GET /trips` · `GET /trips/:id` | Coordinator, Manager | |
| `PUT /trips/:id/plan` | Coordinator | Chặng theo thứ tự; BR-TRP-01…05: đủ chỗ cho số ngựa còn đi, giờ đến chặng sau ≥ giờ đi chặng trước; đơn quốc tế phải có chặng qua cửa khẩu đúng nước đến; khóa lạc quan bằng `revision` |
| `GET /trips/:id/assignment-options` · `PUT /trips/:id/assignments` | Manager | 1 Driver + 1 Escort mỗi xe, không trùng lịch |
| `POST /trips/:id/submit-plan` · `POST /trips/:id/review-plan` | Coordinator · Manager | Duyệt có khóa xe chống trùng lịch; trả lại bắt buộc lý do |
| `GET /orders/:id/readiness` | Manager, Coordinator | Join BR-TRP-06: (đơn trong nước hoặc mọi dossier `APPROVED`) và kế hoạch `APPROVED` và đủ tổ lái → đơn `READY` |

**Flow 4 · Vận chuyển, theo dõi (UC-13…19)**

| Phương thức, đường dẫn | Vai trò | Rule, ghi chú |
| --- | --- | --- |
| `GET /driver/trips` · `GET /driver/trips/:id` | Driver, Escort | Chỉ chuyến được phân công (BR-LEG-02); sai thì 404 |
| `POST /legs/:id/milestones` | Driver | Tuần tự BR-LEG-01; thời điểm không ở tương lai, nhập bù ≤ T phút (BR-LEG-03); `CUSTOMS_CLEARED` chỉ với chặng cửa khẩu; `clientRequestId` chống gửi trùng; đơn tự đổi `IN_TRANSIT` → `DELIVERED` |
| `PATCH /legs/:id/correct` | Coordinator | UC-14, bắt buộc lý do, ghi audit |
| `POST /legs/:id/horse-logs` · `GET /trips/:id/horse-logs` | Escort · mọi bên liên quan | UC-15 |
| `POST /trips/:id/incidents` · `PATCH /incidents/:id` | Driver · Coordinator | UC-16, 17; sự cố không đổi trạng thái đơn (BR-INC-03) |
| `POST /trips/:id/alerts` | Coordinator | UC-19 |
| `GET /orders/:id/timeline` | Customer (của mình), nhân viên liên quan | UC-18 |
| Socket.IO | | Phòng `order:<id>`, `trip:<id>`, `user:<id>`; sự kiện `leg:updated`, `order:updated`, `incident:new`, `alert:new`, `notification:new` |

### 5.4. Danh sách kiểm tra BE

- [ ] Mọi route có `requireAuth` + `requireRole` (trừ register, login, health).
- [ ] Mọi thay đổi trạng thái chạy trong transaction có khóa hàng và ghi audit.
- [ ] Không có SQL nối chuỗi; mọi tham số dùng `?`.
- [ ] Swagger mô tả đủ API ở mục 5.3, có ví dụ request.
- [ ] Mỗi rule BR có ít nhất một test âm.

---

## 6. FE làm gì: thiết kế trước, màn hình sau

Người chính: **Đức Anh**. **Bộ thiết kế làm trước màn hình** (Ngày 1–2): nếu không, 30 màn hình sẽ có 30 kiểu khác nhau và tuần 2 phải sửa lại toàn bộ.

### 6.1. Bộ thiết kế (design system)

**Màu:** lấy theo landing page để thống nhất nhận diện.

| Token | Giá trị | Dùng cho |
| --- | --- | --- |
| `colorPrimary` | `#1F2DE6` (cobalt) | Nút chính, liên kết, mục menu đang chọn |
| `colorText` | `#0B0C0E` | Chữ chính |
| `colorTextSecondary` | `#5D6470` | Chữ phụ, nhãn |
| `colorBgLayout` | `#EEF0F3` | Nền trang |
| `colorBgContainer` | `#FFFFFF` | Thẻ, bảng, form |
| `colorBorder` | `#E2E5EA` | Đường viền |
| `colorSuccess` | `#1D7A46` | Hợp lệ, đã giao |
| `colorWarning` | `#B26B00` | Cần bổ sung, sắp hết hạn |
| `colorError` | `#C4321C` | Từ chối, không hợp lệ, sự cố đỏ |

**Màu trạng thái cố định** (component `StatusTag`, dùng ở mọi màn hình):

| Nhóm | Trạng thái | Màu thẻ Ant Design |
| --- | --- | --- |
| Nháp | `DRAFT`, `NOT_SUBMITTED`, `NOT_STARTED` | `default` (xám) |
| Chờ xử lý | `PENDING`, `SUBMITTED`, `REVIEWING`, `PENDING_APPROVAL` | `processing` (xanh dương) |
| Cần hành động | `NEED_INFO`, `EXPIRED` | `warning` (cam) |
| Đạt | `APPROVED`, `VALID`, `READY`, `DELIVERED`, `COMPLETED` | `success` (xanh lá) |
| Đang chạy | `PREPARING`, `IN_TRANSIT`, `MOVING`, `AT_STOP` | `blue` |
| Dừng | `REJECTED`, `INVALID`, `CANCELLED` | `error` (đỏ) |

**Chữ:** IBM Plex Sans (có đủ dấu tiếng Việt), cỡ 14 cho nội dung bảng, 16 cho form, 20/24/30 cho tiêu đề. **Khoảng cách:** bội số của 4 (4, 8, 12, 16, 24, 32). **Bo góc:** 8 cho nút và ô nhập, 12 cho thẻ. **Chiều cao ô nhập:** 40.

Tất cả gom vào `apps/web/src/styles/theme-tokens.ts` và nạp qua `ConfigProvider` của Ant Design (giống `AntDesignProvider.tsx` ở dự án mẫu), kèm `locale={viVN}` và `dayjs.locale('vi')`.

### 6.2. Bố cục

| Khu vực | Bố cục |
| --- | --- |
| Khách (Customer) | Thanh trên: logo, Đơn của tôi, Hồ sơ, Theo dõi, chuông thông báo, tài khoản |
| Nhân viên (Admin, Manager, Specialist, Coordinator) | Sidebar trái theo vai trò (thu gọn được) + thanh trên có tìm kiếm, chuông, tài khoản; nội dung rộng tối đa 1440 px |
| Driver, Escort | Giao diện một cột, nút to (≥ 48 px), dùng tốt trên điện thoại qua trình duyệt; chặng hiện tại và **một** hành động kế tiếp luôn ở trên cùng |

**Mẫu trang dùng lại** (làm thành component ở Ngày 2):

| Component | Gồm |
| --- | --- |
| `PageHeader` | Tiêu đề, đường dẫn (breadcrumb), nút hành động chính bên phải |
| `ListPage` | Thanh lọc (trạng thái, tìm mã, khoảng ngày) + `Table` phân trang phía server + trạng thái rỗng |
| `DetailPage` | Cột trái thông tin chính; cột phải hoặc tab: lịch sử (timeline), file đính kèm |
| `ReasonModal` | Hộp xác nhận bắt buộc nhập lý do (từ chối, yêu cầu bổ sung, hủy, hiệu chỉnh) |
| `StatusTag`, `EmptyState`, `ErrorState`, `Timeline`, `FileUpload` | |

### 6.3. Trước khi code màn hình: phác thảo (wireframe)

Ngày 2, Đức Anh vẽ phác thảo đen trắng 8 màn hình chính (Figma hoặc Excalidraw), cả nhóm duyệt trong 15 phút:

1. Form tạo đơn (Customer)
2. Danh sách đơn + chi tiết duyệt (Manager)
3. Hồ sơ giấy tờ theo ngựa (Customer)
4. Thẩm định + bảng ngựa × cơ quan (Specialist)
5. Lập kế hoạch chặng (Coordinator)
6. Chuyến của tôi (Driver)
7. Timeline hành trình (Customer)
8. Bảng điều hành (Coordinator) và thống kê (Manager)

Có phác thảo rồi mới đưa cho AI kèm token màu để sinh code, kết quả đồng đều hơn nhiều so với mô tả bằng lời.

### 6.4. Tầng gọi API

- `lib/http.ts`: một instance Axios, `baseURL = import.meta.env.VITE_API_URL`; gắn token; gặp 401 thì đăng xuất và về trang đăng nhập; lỗi 400 có `fields` thì đổ vào form.
- `features/<module>/api.ts`: hàm gọi API theo đúng bảng 5.3.
- TanStack Query: khóa truy vấn thống nhất `['orders', filters]`, `['order', id]`; sau khi ghi thì `invalidateQueries`.
- `lib/socket.ts`: kết nối Socket.IO cùng gốc với API, vào phòng `order:<id>` / `trip:<id>`, nhận sự kiện thì làm mới truy vấn tương ứng.
- Form: react-hook-form + zod (dùng chung schema với API qua `packages/shared` khi được).
- Khi BE chưa có API: dùng dữ liệu giả trong `api.ts` theo đúng dạng Swagger, bật/tắt bằng `VITE_USE_MOCK`.

### 6.5. Màn hình theo vai trò

| Vai trò | Đường dẫn | Màn hình | UC |
| --- | --- | --- | --- |
| Công khai | `/login`, `/register`, `/staff/login` | Đăng nhập khách, đăng ký, đăng nhập nhân viên | UC-20 |
| Customer | `/orders`, `/orders/new`, `/orders/:id` | Danh sách đơn, tạo/sửa nháp, chi tiết + hủy | UC-01, 03, 04 |
| | `/orders/:id/documents` | Upload giấy tờ theo ngựa, xem lý do | UC-05 |
| | `/orders/:id/tracking` | Timeline hành trình realtime | UC-18 |
| Manager | `/manager/orders`, `/manager/orders/:id` | Danh sách, duyệt/từ chối/bổ sung, duyệt hủy | UC-02, 04 |
| | `/manager/trips/:id` | Phân công, duyệt kế hoạch, sẵn sàng khởi hành | UC-11, 12 |
| | `/manager/dashboard` | Thống kê | UC-22 |
| Specialist | `/specialist/orders`, `/specialist/orders/:id` | Thẩm định giấy tờ, hồ sơ cơ quan | UC-06, 07 |
| | `/specialist/document-types` | Danh mục giấy tờ theo nước | UC-08 |
| Coordinator | `/coordinator/vehicles`, `/coordinator/locations` | Xe, điểm dừng | UC-09 |
| | `/coordinator/trips`, `/coordinator/trips/:id/plan` | Lập kế hoạch chặng | UC-10 |
| | `/coordinator/operations` | Điều hành: chuyến đang chạy, hiệu chỉnh mốc, sự cố, cảnh báo | UC-14, 17, 19 |
| Driver | `/driver/trips`, `/driver/trips/:id` | Chuyến của tôi, xác nhận mốc, báo sự cố | UC-13, 16 |
| Escort | `/escort/trips/:id` | Nhật ký ngựa | UC-15 |
| Admin | `/admin/accounts` | Quản lý tài khoản | UC-21 |
| Mọi vai trò | `/notifications`, `/account` | Thông báo, đổi mật khẩu | |

### 6.6. Danh sách kiểm tra FE

- [ ] Không có mã màu viết thẳng trong component; chỉ dùng token.
- [ ] Mọi danh sách có trạng thái đang tải, rỗng, lỗi.
- [ ] Mọi hành động nguy hiểm dùng `ReasonModal`.
- [ ] Lỗi từng trường từ API hiện cạnh ô nhập, giữ nguyên dữ liệu đã nhập.
- [ ] Màn Driver/Escort dùng được ở bề ngang 390 px.
- [ ] Ẩn menu theo vai trò, nhưng không dựa vào việc ẩn để bảo mật (API vẫn chặn).

---

## 7. Docker và DevOps làm thế nào

Người chính: **Chính**. Làm **sớm** (Ngày 1–3), không để cuối: dự án mẫu bị hội đồng bắt lỗi chính vì Docker làm muộn và sai cấu hình.

### 7.1. Hai chế độ chạy

| Chế độ | Dùng khi | Lệnh | Chạy gì |
| --- | --- | --- | --- |
| Phát triển | Hằng ngày | `pnpm dev:infra` rồi `pnpm dev:api`, `pnpm dev:web` | Docker chỉ chạy MySQL (`docker-compose.dev.yml`); API và web chạy trực tiếp để tự nạp lại khi sửa code |
| Đầy đủ | Demo, nộp bài, thử như thật | `docker compose up -d --build` | 3 container: `web` (Nginx + bản build React), `api`, `db` |

### 7.2. Các file cần có

**`docker-compose.dev.yml`:** MySQL 8, cổng `3306`, volume `mysql_dev`, healthcheck `mysqladmin ping`.

**`docker-compose.yml`:**

```yaml
services:
  web:
    build: { context: ., dockerfile: docker/web.Dockerfile, args: { VITE_API_URL: /api/v1 } }
    ports: ["80:80"]
    depends_on: [api]
  api:
    build: { context: ., dockerfile: docker/api.Dockerfile }
    env_file: .env
    environment: { DB_HOST: db, NODE_ENV: production, UPLOAD_DIR: /app/var/uploads }
    volumes: [uploads:/app/var/uploads]          # giữ file giấy tờ khi tạo lại container
    depends_on: { db: { condition: service_healthy } }
  db:
    image: mysql:8.0
    environment: { MYSQL_ROOT_PASSWORD: ${DB_ROOT_PASSWORD}, MYSQL_DATABASE: ${DB_NAME} }
    volumes: [mysql_data:/var/lib/mysql]
    healthcheck: { test: ["CMD", "mysqladmin", "ping", "-h", "localhost", "-uroot", "-p${DB_ROOT_PASSWORD}"], interval: 10s, retries: 10 }
volumes: { mysql_data: {}, uploads: {} }
```

**`docker/api.Dockerfile`** (nhiều tầng, như dự án mẫu): tầng build cài thư viện + build `shared` + build `api`; tầng chạy `node:22-alpine`, chỉ chép bản build, chạy bằng user `node`, `HEALTHCHECK` gọi `/api/v1/health`. **Thêm so với dự án mẫu:** lệnh khởi động chạy `db:setup` trước khi mở API, để `docker compose up` trên máy mới là dùng được ngay.

**`docker/web.Dockerfile`:** tầng build `pnpm --filter web build`; tầng chạy `nginx:alpine` chép `dist`.

**`docker/nginx/default.conf`**: bổ sung đúng phần dự án mẫu thiếu:

```nginx
location /api/ {
  proxy_pass http://api:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  client_max_body_size 6m;                      # upload 5 MB
}
location /socket.io/ {                          # thiếu ở dự án mẫu → realtime chết khi chạy Docker
  proxy_pass http://api:3000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
}
location / { try_files $uri /index.html; }      # React Router
```

**`.env.example`** (không bao giờ commit `.env`): `NODE_ENV`, `PORT`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_ROOT_PASSWORD`, `JWT_SECRET` (≥ 32 ký tự), `JWT_TTL_MINUTES`, `CORS_ORIGIN`, `UPLOAD_DIR`. Web: `apps/web/.env.example` có `VITE_API_URL`, `VITE_USE_MOCK`.

### 7.3. CI trên GitHub Actions (`.github/workflows/ci.yml`)

Chạy mỗi lần push và mỗi PR:

1. Dựng dịch vụ MySQL 8 tạm.
2. `pnpm install --frozen-lockfile`
3. `pnpm lint` (TypeScript + ESLint)
4. `pnpm build`
5. `pnpm db:setup && pnpm db:setup` (lần 2 phải không làm gì)
6. `pnpm --filter api test` (đơn vị + tích hợp với MySQL tạm)
7. `pnpm --filter web test`
8. (Tuần 2) `docker compose build`, kiểm tra build Docker không lỗi.

CI đỏ thì không được gộp vào `main`. **Không tắt bước test để lấy dấu xanh** (hội đồng đã bắt lỗi CI đỏ ở dự án mẫu).

### 7.4. Danh sách kiểm tra Docker

- [ ] Máy sạch: `git clone` → `cp .env.example .env` → `docker compose up -d --build` → mở `http://localhost` đăng nhập được bằng tài khoản demo.
- [ ] Realtime chạy được qua Nginx (Driver xác nhận mốc, Customer thấy ngay).
- [ ] `docker compose down` rồi `up` lại: dữ liệu và file upload còn nguyên.
- [ ] Không có Redis, không có cổng MySQL mở ra ngoài ở chế độ đầy đủ.

---

## 8. Kiểm thử

Người chính: **Long** (tester), mọi người viết test cho phần mình làm.

| Loại | Công cụ | Phạm vi | Ai |
| --- | --- | --- | --- |
| Test đơn vị | Vitest | Hàm kiểm rule BR, tính trạng thái, format | Người viết code |
| Test tích hợp API | Vitest + Supertest + MySQL tạm (mỗi file tạo và xóa DB riêng) | Mỗi API trong 5.3: một nhánh đúng + các nhánh lỗi | Chính viết khung, Long viết ca |
| Bộ Postman | Postman collection + environment (như `PostMan/` của dự án mẫu) | Chạy tay theo kịch bản demo, đưa vào báo cáo | Long |
| Test giao diện | Vitest + Testing Library | `StatusTag`, form lỗi từng trường, phân quyền menu | Đức Anh |
| E2E (nếu kịp) | Playwright | Một luồng trọn: khách tạo đơn → giao ngựa | Long |

**Nguồn test case:** mỗi exception flow trong Chặng 5 là một test âm. 4 UC mẫu đã cho 18 ca; viết tiếp cho 18 UC còn lại. Bảng test case (`docs/test-cases.md`) có cột: Mã · UC · Bước · Đầu vào · Kết quả mong đợi · Rule · Tự động/Tay · Kết quả.

Kiểm tra phân quyền bắt buộc: mỗi API gọi thử bằng vai trò không được phép (403) và bằng Customer khác (404).

---

## 9. Bảng kế hoạch 14 ngày

**Theo dõi hằng ngày trên [GitHub Project](https://github.com/users/longptse180728/projects/6)**: mỗi việc dưới đây là một issue có công nghệ, việc cần làm, phụ thuộc và tiêu chí xong. Việc lớn được tách nhỏ trên bảng bằng hậu tố a/b/c (ví dụ BE-30 thành BE-30a xe và điểm dừng, BE-30b kế hoạch chặng).

Ký hiệu: **L** Long · **A** Đức Anh · **C** Chính. "Phụ thuộc" là mã việc phải xong trước. Mốc kiểm tra (✅) cuối mỗi giai đoạn: cả nhóm demo cho nhau xem trên `main`.

### Giai đoạn 1 · Nền móng · Ngày 1–3 · ✅ chạy `docker compose up`, đăng nhập được 6 vai trò

| Ngày | Mã | Người | Việc | Phụ thuộc | Xong khi |
| --- | --- | --- | --- | --- | --- |
| 1 | T0-01…06 | Cả nhóm | Khởi động (mục 3) | | Repo, bảng việc, quy ước |
| 1 | DB-01 | L | Liệt kê thực thể, lấy schema mẫu, bỏ 15 bảng, thêm `transport_scope`, `token_version` | T0-01 | Bản nháp `schema.sql` |
| 1 | BE-01, 02, 03, 04 | C | Khởi động API, pool mysql2, lỗi chuẩn, log | T0-03 | `GET /api/v1/health` trả 200 |
| 1 | FE-01 | A | Khung Vite + Router + Ant Design + `theme-tokens.ts` + `ConfigProvider` tiếng Việt | T0-03 | Trang trống đúng màu, đúng font |
| 1 | DO-01 | C | `docker-compose.dev.yml` (MySQL) | T0-03 | `pnpm dev:infra` chạy MySQL |
| 2 | DB-02 | L | Chỉ mục, enum khớp state, `seed.sql` nền | DB-01 | Chạy tay trên MySQL không lỗi |
| 2 | DB-03 | L | Script `db:setup` chạy 2 lần an toàn | DB-02, DO-01 | `pnpm db:setup && pnpm db:setup` xanh |
| 2 | BE-11 | C | **Hợp đồng API**: khai báo toàn bộ đường dẫn mục 5.3 trên Swagger (trả 501 tạm) với schema dữ liệu | DB-01 | `/docs` đủ 4 flow |
| 2 | FE-02 | A | Component dùng chung: `PageHeader`, `ListPage`, `DetailPage`, `StatusTag`, `ReasonModal`, `EmptyState`, `Timeline`, `FileUpload` | FE-01 | Trang `/_ui` hiển thị tất cả |
| 2 | FE-03 | A | Phác thảo 8 màn hình chính (6.3), cả nhóm duyệt | FE-02 | File Figma/Excalidraw |
| 3 | DB-04 | L | ERD trên Workbench; `docs/db.md`; bảng test case Flow 1–2 | DB-03 | ERD PNG + test case |
| 3 | BE-05, 06, 07 | C | Đăng ký, đăng nhập, JWT + `token_version`, phân quyền từ DB, rate limit | DB-03 | Test: sai vai trò 403, token cũ sau đổi mật khẩu 401 |
| 3 | BE-12 | C | Admin tài khoản (UC-21) | BE-06 | API khóa/mở/đặt lại mật khẩu |
| 3 | FE-04 | A | Đăng nhập khách/nhân viên, đăng ký, lưu phiên, `http.ts`, guard theo vai trò, layout khách + layout nhân viên + layout Driver | FE-02, BE-05 | Đăng nhập 6 vai trò, mỗi vai trò thấy menu riêng |
| 3 | DO-02 | C | Dockerfile api, web; Nginx (có `/socket.io`); `docker-compose.yml` có volume; CI bước 1–6 | DB-03 | CI xanh; `docker compose up` mở được trang đăng nhập |

### Giai đoạn 2 · Đơn và hồ sơ · Ngày 4–7 · ✅ Flow 1 và Flow 2 chạy hết luồng trên Docker

| Ngày | Mã | Người | Việc | Phụ thuộc | Xong khi |
| --- | --- | --- | --- | --- | --- |
| 4 | BE-08, 09 | C | Helper audit + thông báo + socket; upload an toàn | BE-02 | Test upload file giả mạo đuôi bị từ chối |
| 4 | BE-20 | C | Đơn: nháp, sửa, gửi (BR-ORD-01/02/03), danh sách, chi tiết | BE-06 | Test 6a–6d của UC-01 |
| 4 | FE-10 | A | Admin tài khoản; Customer: danh sách đơn, form tạo đơn (chọn trong nước/quốc tế, ngựa, lưu nháp, lỗi từng trường) | FE-04, BE-12 | Tạo và gửi được đơn từ web |
| 4 | QA-01 | L | Test tích hợp auth, accounts; Postman phần chung | BE-05 | Postman chạy xanh |
| 5 | BE-21 | C | Duyệt/từ chối/bổ sung có khóa hàng; sinh documents, dossiers (quốc tế), trip DRAFT; hủy đơn (UC-04); tác vụ tự hủy sau D ngày | BE-20 | Test 4b, 4c, 4d (hai Manager duyệt cùng lúc) |
| 5 | FE-11 | A | Manager: danh sách lọc trạng thái, chi tiết đơn, duyệt/từ chối/bổ sung qua `ReasonModal`; Customer: sửa và gửi lại, hủy | FE-10, BE-21 | Luồng Flow 1 trọn trên web |
| 5 | QA-02 | L | Test Flow 1 theo bảng test case; seed loại giấy tờ theo nước đến | BE-21 | Báo lỗi vào bảng việc |
| 6 | BE-22 | C | Giấy tờ: checklist, upload phiên bản, thẩm định (BR-DOC-03/04), tải file có quyền, tác vụ hết hạn | BE-21 | Test 5b, 6a của UC-06 |
| 6 | FE-12 | A | Customer: hồ sơ theo ngựa, upload, phiên bản, lý do không hợp lệ | BE-22 | Upload và thấy kết quả thẩm định |
| 6 | QA-03 | L | Test case Flow 3–4; seed xe, tổ lái, điểm dừng, cửa khẩu | DB-03 | Dữ liệu sẵn cho Flow 3 |
| 7 | BE-23 | C | Hồ sơ cơ quan: nộp, kết quả mỗi ngựa × cơ quan; bỏ qua với đơn trong nước; danh mục loại giấy tờ (UC-08) | BE-22 | Test chặn nộp khi giấy tờ chưa VALID |
| 7 | FE-13 | A | Specialist: danh sách cần thẩm định, thẩm định, bảng ngựa × cơ quan, danh mục giấy tờ | BE-23 | Luồng Flow 2 trọn trên web |
| 7 | QA-04 | L | Test Flow 2; chạy lại Flow 1; ✅ demo nội bộ trên Docker | FE-13 | Biên bản lỗi |

### Giai đoạn 3 · Chuyến và chặng · Ngày 8–11 · ✅ đủ 4 flow

| Ngày | Mã | Người | Việc | Phụ thuộc | Xong khi |
| --- | --- | --- | --- | --- | --- |
| 8 | BE-30 | C | Xe, điểm dừng CRUD; kế hoạch chặng (BR-TRP-01…05, chặng cửa khẩu đúng nước đến, `revision`) | BE-21 | Test sức chứa thiếu bị chặn |
| 8 | FE-20 | A | Coordinator: xe, điểm dừng, lập kế hoạch chặng (thêm/xóa/sắp xếp chặng, chọn xe) | BE-30 | Lưu được kế hoạch nháp |
| 8 | QA-05 | L | Test Flow 3 phần kế hoạch | BE-30 | |
| 9 | BE-31 | C | Phân công Driver/Escort, gửi duyệt, Manager duyệt/trả lại có khóa xe; readiness và Join BR-TRP-06 → `READY` | BE-30, BE-23 | Test đơn trong nước không kẹt Join |
| 9 | FE-21 | A | Manager: phân công, duyệt kế hoạch, thẻ "Sẵn sàng khởi hành" và lý do còn chặn | BE-31 | Luồng Flow 3 trọn trên web |
| 9 | QA-06 | L | Test Flow 3 hết; test mốc chặng (thứ tự, thời điểm, nhập bù) chuẩn bị cho ngày 10 | BE-31 | |
| 10 | BE-32 | C | Mốc chặng tuần tự, `CUSTOMS_CLEARED` cho quốc tế, chống gửi trùng, đơn tự đổi `IN_TRANSIT`/`DELIVERED`, phát socket; hiệu chỉnh mốc (UC-14) | BE-31 | Test 1a, 4a, 4b, 4c, 5b của UC-13 |
| 10 | FE-22 | A | Driver: chuyến của tôi, chặng hiện tại, một nút hành động, báo sự cố | BE-32 | Driver xác nhận mốc trên điện thoại |
| 10 | QA-07 | L | Test UC-13, 14 | BE-32 | |
| 11 | BE-33 | C | Nhật ký ngựa, sự cố (không đổi trạng thái đơn), cảnh báo, timeline, thống kê UC-22 | BE-32 | Test BR-INC-03 |
| 11 | FE-23 | A | Escort nhật ký; Customer timeline realtime; Coordinator điều hành (hiệu chỉnh, sự cố, cảnh báo); Manager thống kê | BE-33 | Customer thấy mốc mới không cần tải lại |
| 11 | QA-08 | L | Test UC-15…19; ✅ demo 4 flow trên Docker | FE-23 | Biên bản lỗi |

### Giai đoạn 4 · Kiểm thử và nộp · Ngày 12–14 · ✅ demo

| Ngày | Mã | Người | Việc | Phụ thuộc | Xong khi |
| --- | --- | --- | --- | --- | --- |
| 12 | QA-09 | L | Chạy toàn bộ test case, phân quyền 403/404 mọi API, ghi lỗi theo mức độ | QA-08 | Danh sách lỗi P0/P1/P2 |
| 12 | BE-40 | C | Sửa lỗi BE; seed demo (`db:seed:demo`): đơn trong nước đã giao, đơn Côn Minh đang chạy, đơn Phnom Penh chờ duyệt | QA-09 | CI xanh |
| 12 | FE-30 | A | Sửa lỗi FE; trạng thái rỗng/lỗi; rà 390 px cho Driver/Escort | QA-09 | |
| 13 | DOC-01 | L | Báo cáo: SRS rút gọn, ERD, sơ đồ kiến trúc (lấy từ landing page), bảng test case + kết quả, hướng dẫn chạy | QA-09 | Bản nháp báo cáo |
| 13 | DO-03 | C | Thử trên máy sạch theo 7.4; sửa README; gắn tag `v1.0` | BE-40 | Máy thứ hai chạy được từ đầu |
| 13 | FE-31 | A | Chụp màn hình cho báo cáo; cập nhật landing page (phần nhóm, tiến độ) | FE-30 | |
| 14 | DEMO-01 | Cả nhóm | Kịch bản demo 10–15 phút theo 4 flow; tập 2 lần; quay video dự phòng | DO-03 | Video + slide |
| 14 | DEMO-02 | Cả nhóm | Chuẩn bị câu hỏi hội đồng (mục 7 báo cáo đánh giá dự án mẫu): thanh toán, dựng DB từ đầu, thu hồi token, hai người duyệt cùng lúc, mất mạng khi gửi mốc | DEMO-01 | Mỗi người trả lời được phần mình |

### Nếu còn thời gian (theo thứ tự)

1. Bản đồ tuyến tĩnh (Leaflet) cho Customer và Coordinator.
2. E2E Playwright một luồng trọn.
3. Nhắc hạn giấy tờ trước N ngày.
4. Báo giá và thanh toán (Phase 2; nếu làm thì **không** cho khách tự xác nhận đã trả tiền).

---

## 10. Quy trình hằng ngày, Git, định nghĩa "xong"

### 10.1. Nhịp mỗi ngày

| Giờ | Việc |
| --- | --- |
| Đầu ngày, 15 phút | Họp đứng: hôm qua xong gì, hôm nay làm mã việc nào, vướng gì. Cập nhật bảng việc |
| Trong ngày | Mỗi việc một nhánh, mỗi việc một phiên AI; đẩy code ít nhất 2 lần/ngày |
| Cuối ngày | Mở PR cho việc đã xong; review PR của người khác; ghi việc trễ |

### 10.2. Git

- Nhánh: `feat/BE-21-duyet-don`, `fix/QA-09-loi-upload`, `docs/DB-04-erd`.
- Commit: `feat(orders): duyệt đơn có khóa hàng (UC-02)`; mỗi commit một ý.
- PR: tiêu đề có mã việc; mô tả gồm UC/BR liên quan, cách test, ảnh màn hình (FE); ít nhất 1 người duyệt; CI xanh mới gộp.
- Không push thẳng `main`. Không commit `.env`, `var/`, `node_modules`, file backup.

### 10.3. Định nghĩa "xong" cho một việc

- [ ] Làm đủ main flow và mọi exception flow của UC liên quan.
- [ ] Có test cho từng rule BR (BE) hoặc kiểm tay theo test case (FE), ghi kết quả.
- [ ] Swagger cập nhật (BE); dùng đúng component và token (FE).
- [ ] CI xanh, đã được người khác review.
- [ ] Người làm giải thích được code, kể cả phần AI viết.

---

## 11. Rủi ro và phương án

| Rủi ro | Dấu hiệu | Phương án |
| --- | --- | --- |
| Flow 4 lớn, trễ | Ngày 10 chưa xong BE-32 | Cắt nhật ký ngựa có ảnh, giữ văn bản; Long nhận FE-23 phần Escort |
| Một người ốm 1–2 ngày | Thẻ việc đứng yên | Mỗi tối đẩy code; người khác nhận việc theo thứ tự ưu tiên của giai đoạn |
| BE và FE lệch dữ liệu | FE gọi API lỗi 400 lạ | Swagger là nguồn duy nhất; đổi API phải sửa Swagger và báo nhóm trong ngày |
| Chép code mẫu mang theo lỗi cũ | Review thấy Redis, TypeORM, SQL dồn dòng | Đối chiếu bảng lỗi trong `ke-hoach-dung-lai-du-an.md` mục 2 khi review |
| Join kẹt với đơn trong nước | Đơn trong nước không lên `READY` | Chốt với giảng viên trước Ngày 3; test riêng ở BE-31 |
| AI sinh code sai mà không ai biết | Test xanh nhưng hành vi sai khi bấm tay | Test âm theo exception flow; QA bấm tay cuối mỗi giai đoạn |
| Docker chạy được trên máy này, máy khác không | Lỗi khi demo | DO-03 thử trên máy sạch Ngày 13; quay video dự phòng Ngày 14 |

---

## 12. Nguồn tham khảo

- GitHub Blog: [Spec-driven development with AI: Get started with a new open source toolkit](https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/)
- [GitHub Spec Kit](https://github.github.com/spec-kit/)
- Microsoft Developer Blog: [Spec-driven development with Spec Kit](https://developer.microsoft.com/blog/spec-driven-development-spec-kit/)
- Claude Code docs: [Best practices](https://code.claude.com/docs/en/best-practices)
- Anthropic Engineering: [Claude Code best practices](https://www.anthropic.com/engineering/claude-code-best-practices)
- Addy Osmani: [AGENTS.md, giving agents project context](https://addyosmani.com/agents/15-agents-md/)
- freeCodeCamp: [How to manage context files in your codebase](https://freecodecamp.org/news/how-to-manage-context-files-in-your-codebase-and-get-better-agent-output)
- Dự án mẫu `KI_8\WDP\wdp\HorseRoute`: `docs/danh-gia-hoi-dong-10-11-2026.md`, `docker/`, `.github/workflows/ci.yml`, `apps/web/src/app/providers/AntDesignProvider.tsx`
