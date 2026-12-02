# Cross-Border Racehorse Transport System

Đồ án SWP391 · Nhóm 1. Hệ thống web theo dõi đơn vận chuyển ngựa đua **trong nước** và **quốc tế sang Campuchia, Trung Quốc**: khách gửi yêu cầu, quản lý duyệt, chuyên viên thẩm định giấy tờ và hồ sơ kiểm dịch, điều phối lập kế hoạch chuyến, tài xế và hộ tống cập nhật từng chặng, khách theo dõi hành trình.

## Thành viên

| Thành viên | MSSV | Mảng chính |
| --- | --- | --- |
| Phạm Trương Long | SE180728 | Phân tích, cơ sở dữ liệu, kiểm thử |
| Lê Đức Anh | SE183815 | Frontend |
| Nguyễn Viết Chính | SE180707 | Backend, DevOps |

## Công nghệ

TypeScript · React 18 + Vite + Ant Design · Node.js 22 + Express 5 + mysql2 · MySQL 8 · Socket.IO · Docker Compose + Nginx · GitHub Actions · Vitest, Supertest, Postman. Danh sách đầy đủ: [docs/ke-hoach-chi-tiet-A-Z.md](docs/ke-hoach-chi-tiet-A-Z.md#1b-danh-sách-công-nghệ-đầy-đủ).

## Tài liệu

- [Kế hoạch chi tiết A–Z](docs/ke-hoach-chi-tiet-A-Z.md): thứ tự làm, DB, BE, FE, Docker, kiểm thử, bảng 14 ngày.
- [Kế hoạch dựng lại từ dự án mẫu](docs/ke-hoach-dung-lai-du-an.md): phạm vi giữ, bỏ, đổi; lỗi cần tránh.
- [Các luồng chính](Cac_luong_chinh_HorseRoute.md): 4 flow và use case.
- [Quy trình Git](CONTRIBUTING.md): nhánh `main`, `dev`, nhánh tính năng, review, gộp.
- Bảng việc: [GitHub Project](https://github.com/users/longptse180728/projects/6).

## Chạy dự án

Cần Node.js 22+, pnpm (`npm install -g pnpm`), Docker Desktop.

```bash
pnpm install
cp .env.example .env        # PowerShell: Copy-Item .env.example .env ; điền JWT_SECRET
pnpm dev:infra              # MySQL bằng Docker (task DO-01)
pnpm db:setup               # tạo bảng và dữ liệu nền (task DB-03)
pnpm dev:api                # http://localhost:3000/api/v1/health
pnpm dev:web                # http://localhost:5173
```

Kiểm tra trước khi mở PR: `pnpm lint`, `pnpm test`, `pnpm build`.
