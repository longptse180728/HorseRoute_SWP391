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

## Chạy dự án trên máy (Windows, PowerShell)

Làm lần lượt từng bước. Mỗi lệnh dán vào PowerShell rồi Enter.

### Bước 1. Cài công cụ (một lần)

| Công cụ | Cài ở đâu | Ghi chú |
| --- | --- | --- |
| Git | git-scm.com | Cài mặc định |
| Node.js **22 trở lên** | nodejs.org (bản LTS) | Cài mặc định |
| Docker Desktop | docker.com | Bật WSL 2 khi được hỏi; **mở Docker Desktop và đợi hiện "Engine running"** trước khi chạy bước 4 |
| VS Code | code.visualstudio.com | Thêm extension ESLint, Prettier |

Cài pnpm rồi kiểm tra đủ công cụ (mở PowerShell **mới** sau khi cài):

```powershell
npm install -g pnpm
```
```powershell
git --version; node -v; pnpm -v; docker --version
```

`node -v` phải từ v22 trở lên.

### Bước 2. Lấy code về và sang nhánh `dev`

```powershell
git clone https://github.com/longptse180728/HorseRoute_SWP391.git
```
```powershell
cd HorseRoute_SWP391; git checkout dev
```

### Bước 3. Cài thư viện và tạo file cấu hình

```powershell
pnpm install
```
```powershell
Copy-Item .env.example .env
```

Tạo khóa bí mật cho đăng nhập, copy dòng in ra:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Mở file `.env` bằng VS Code, dán chuỗi vừa tạo vào sau `JWT_SECRET=` (không có dấu cách, không có ngoặc), rồi lưu. Các dòng còn lại giữ nguyên.

### Bước 4. Bật MySQL bằng Docker

```powershell
pnpm dev:infra
```

Lần đầu Docker tải image MySQL, mất 1 đến 2 phút. Kiểm tra: `docker ps` phải thấy container `horseroute-mysql-dev` có chữ `healthy`.

### Bước 5. Tạo bảng và dữ liệu nền

```powershell
pnpm db:setup
```

Thành công khi dòng cuối là `Xong: database horseroute có 24 bảng.` (hoặc 25 nếu đã có bảng `schema_migrations`). Chạy lại nhiều lần đều an toàn.

### Bước 6. Chạy API (cửa sổ PowerShell thứ nhất)

```powershell
pnpm dev:api
```

Mở http://localhost:3000/api/v1/health, thấy `{"status":"ok","db":"ok"}` là API và MySQL đã nối được. **Để cửa sổ này mở.**

### Bước 7. Chạy web (cửa sổ PowerShell thứ hai)

Mở cửa sổ PowerShell mới, vào đúng thư mục dự án (`cd HorseRoute_SWP391`), rồi:

```powershell
pnpm dev:web
```

Mở http://localhost:5173 là thấy trang web.

### Tắt, bật lại hằng ngày

- Tắt API, web: bấm `Ctrl+C` ở mỗi cửa sổ.
- Tắt MySQL (giữ dữ liệu): `pnpm dev:infra:down`.
- Hôm sau chỉ cần: mở Docker Desktop, `git checkout dev; git pull origin dev`, `pnpm install` (nếu có thư viện mới), `pnpm dev:infra`, `pnpm db:setup`, rồi chạy API và web.
- Xóa sạch dữ liệu để làm lại từ đầu: `docker compose -f docker-compose.dev.yml down -v`, rồi lại bước 4 và 5.

### Gặp lỗi?

| Lỗi | Cách xử lý |
| --- | --- |
| `docker: error during connect` hoặc `Cannot connect to the Docker daemon` | Chưa mở Docker Desktop. Mở và đợi "Engine running" |
| `db:setup` báo không kết nối được MySQL | Đợi thêm 20 giây (MySQL khởi động chậm lần đầu) rồi chạy lại |
| `INVALID_ENV` khi chạy API | Thiếu biến trong `.env`; thông báo ghi rõ tên biến. Thường là chưa điền `JWT_SECRET` (cần ít nhất 32 ký tự) |
| `port is already allocated` ở cổng 3306 | Máy đang chạy MySQL khác. Tắt nó, hoặc đổi `DB_PORT=3307` trong `.env` rồi chạy lại bước 4 |
| `pnpm: command not found` | Mở PowerShell mới sau khi cài pnpm; vẫn lỗi thì chạy lại `npm install -g pnpm` |
| `ERR_PNPM_IGNORED_BUILDS` | Chạy `git pull origin dev` để lấy cấu hình mới nhất rồi `pnpm install` lại |

## Làm việc với Git (tóm tắt)

Chi tiết ở [CONTRIBUTING.md](CONTRIBUTING.md).

1. Nhận task trên [GitHub Project](https://github.com/users/longptse180728/projects/6), kéo thẻ sang **In progress**.
2. Tạo nhánh từ `dev` mới nhất: `git checkout dev; git pull origin dev; git checkout -b feat/BE-05-auth`.
3. Code, commit nhỏ, ghi mã task trong tin nhắn commit.
4. Trước khi mở PR: `pnpm lint`, `pnpm test`, `pnpm build` đều phải đạt; `git merge origin/dev` và xử lý conflict.
5. Push nhánh, mở Pull Request **vào `dev`**, mời 1 người duyệt, kéo thẻ sang **In review**.
6. Duyệt xong thì gộp vào `dev`. Chỉ gộp `dev` vào `main` khi cả nhóm đã duyệt.
