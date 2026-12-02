# AGENTS.md

Ngữ cảnh cho AI (Claude Code, Copilot, Cursor…) khi làm việc trong repo này. Chỉ ghi điều AI hay làm sai; giữ ngắn.

- Lệnh: `pnpm install`, `pnpm dev:infra` (MySQL), `pnpm db:setup`, `pnpm dev:api`, `pnpm dev:web`, `pnpm lint`, `pnpm test`, `pnpm build`.
- Phạm vi: 22 use case, 4 flow; nước đi/đến chỉ `VN`, `KH`, `CN`. Không làm thanh toán, báo giá, GPS realtime, mobile.
- DB: chỉ đổi cấu trúc qua `database/schema.sql` (bảng mới) hoặc `database/migrations/NNN-ten.sql` (số không trùng). `pnpm db:setup` phải chạy 2 lần liên tiếp trên DB trống không lỗi (CI kiểm).
- Enum trạng thái nằm ở `packages/shared/src/enums.ts` và phải khớp ENUM trong `schema.sql`.
- API: không TypeORM, Prisma, Redis. SQL viết bằng `mysql2` với tham số `?`, không nối chuỗi. Mỗi module: `routes`, `controller`, `service`, `repository`, `schema` (Zod); file dưới ~400 dòng.
- API: mọi route (trừ health, register, login) qua `requireAuth` + `requireRole`; vai trò đọc từ DB, không tin token. Đổi trạng thái = transaction + `SELECT … FOR UPDATE` + ghi `audit_logs`.
- Web: Ant Design, chỉ dùng màu trong `apps/web/src/styles/theme-tokens.ts`; hành động nguy hiểm dùng `ReasonModal` có lý do bắt buộc.
- Mỗi rule BR có ít nhất một test âm (Vitest + Supertest).
- Git: làm trên nhánh `feat|fix|docs|chore/<mã-task>-<mô-tả>` từ `dev`, PR vào `dev`. Không push thẳng `dev`, `main`. Xem `CONTRIBUTING.md`.
- Không commit `.env`, `var/`, file dump DB, dữ liệu thật của khách.
- Tài liệu: `docs/ke-hoach-chi-tiet-A-Z.md` (kế hoạch, API mục 5.3, UI mục 6), `Cac_luong_chinh_HorseRoute.md` (4 flow).
