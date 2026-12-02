# Migration

Thay đổi cấu trúc DB sau khi `schema.sql` đã được dùng: thêm file `NNN-ten-ngan.sql` (ví dụ `001-them-cot-x.sql`).

- Số 3 chữ số, tăng dần, **không trùng** (`db:setup` báo lỗi nếu trùng).
- Không sửa file đã gộp vào `dev`: muốn đổi tiếp thì tạo file mới.
- `pnpm db:setup` tự chạy file chưa chạy và ghi vào bảng `schema_migrations`.
