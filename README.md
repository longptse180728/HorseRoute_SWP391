# Cross-Border Racehorse Transport System (HorseRoute)

Đồ án SWP391 · Nhóm 1. Hệ thống quản lý vận chuyển ngựa đua trong nước và quốc tế: khách đặt chuyến, chuyên viên duyệt giấy tờ, quản lý duyệt kế hoạch, điều phối lập tuyến và phân công, tài xế và hộ tống chạy chuyến, khách theo dõi.

| Thành viên | MSSV |
| --- | --- |
| Phạm Trương Long | SE180728 |
| Lê Đức Anh | SE183815 |
| Nguyễn Viết Chính | SE180707 |

| Thành phần | Công nghệ |
| --- | --- |
| `apps/api` | Node.js 22, Express 5, TypeORM, MySQL 8.4, Redis, Socket.IO, JWT |
| `apps/web` | React 18, Vite, Ant Design, MapLibre, Leaflet |
| `apps/mobile` | Expo (React Native), cài riêng bằng npm, xem `apps/mobile/README.md` |
| `packages/shared` | Kiểu dữ liệu, trạng thái, công thức tính giá dùng chung |

**Cách nhóm dùng database:** mỗi người một MySQL trên máy mình (chạy bằng Docker). Dữ liệu ban đầu lấy từ file `wdp_full.sql` (bản sao DB cũ, **gửi riêng trong nhóm, không có trên GitHub**). Thay đổi cấu trúc bảng được đồng bộ bằng **migration** trong git: ai đổi cấu trúc thì viết migration và push, người khác `git pull` rồi chạy `pnpm db:setup`.

---

## Phần 1. Cài công cụ (làm một lần)

| Công cụ | Tải ở | Ghi chú |
| --- | --- | --- |
| Git | git-scm.com | Cài mặc định |
| Node.js **22 trở lên** | nodejs.org (bản LTS) | Cài mặc định |
| Docker Desktop | docker.com/products/docker-desktop | Bật **WSL 2** khi được hỏi, khởi động lại máy nếu được yêu cầu |
| MySQL Workbench 8 | dev.mysql.com/downloads/workbench | Dùng để xem và kiểm tra dữ liệu |
| VS Code | code.visualstudio.com | Thêm extension ESLint, Prettier |

Mở **PowerShell mới** sau khi cài xong, rồi cài pnpm (dự án dùng pnpm 9):

```powershell
npm install -g pnpm@9
```

Kiểm tra đủ công cụ (mở Docker Desktop trước, đợi góc dưới hiện **Engine running**):

```powershell
git --version; node -v; pnpm -v; docker --version
```

`node -v` phải từ `v22` trở lên, `pnpm -v` bắt đầu bằng `9`.

## Phần 2. Lấy code về

Chọn chỗ để code (ví dụ Desktop), rồi:

```powershell
git clone https://github.com/longptse180728/HorseRoute_SWP391.git
```
```powershell
cd HorseRoute_SWP391; git checkout dev
```

Repo để riêng tư: GitHub sẽ hỏi đăng nhập. Nếu báo không có quyền, nhờ Long mời bạn vào repo (Settings → Collaborators).

## Phần 3. Cài thư viện

```powershell
pnpm install
```
```powershell
pnpm --filter @my-project/shared build
```

Lệnh thứ hai build gói dùng chung; API và web cần bản build này. Sau này ai sửa `packages/shared` thì chạy lại lệnh đó.

## Phần 4. Tạo file cấu hình `.env`

```powershell
Copy-Item .env.example .env
```
```powershell
Copy-Item apps/web/.env.example apps/web/.env
```

Tạo khóa bí mật cho đăng nhập, copy dòng in ra:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Mở file `.env` (thư mục gốc) bằng VS Code:

- Dán chuỗi vừa tạo vào sau `JWT_SECRET=` (không có dấu cách, không có ngoặc).
- Kiểm tra các dòng sau đúng như vậy, còn lại giữ nguyên:

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=wdp
DB_USER=root
DB_PASSWORD=root
DB_SSL=false
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
```

Không gửi file `.env` cho nhau, không commit file này. Mỗi người tự tạo trên máy mình.

## Phần 5. Bật MySQL và Redis bằng Docker

```powershell
pnpm dev:infra
```

Lần đầu Docker tải image, mất 1 đến 3 phút. Kiểm tra:

```powershell
docker ps
```

Phải thấy hai container `horseroute-mysql` (có chữ `healthy`) và `horseroute-redis`. Nếu `horseroute-mysql` mới hiện `starting`, đợi thêm khoảng 20 giây.

## Phần 6. Nạp dữ liệu từ `wdp_full.sql`

1. Nhận file `wdp_full.sql` từ Long qua kênh riêng của nhóm (Drive, Zalo…). File có dữ liệu thật (email, số điện thoại), **không đưa lên GitHub, không gửi ra ngoài nhóm**.
2. Để file **ngoài thư mục code**, ví dụ tạo thư mục `C:\Users\<tên-máy>\Desktop\db_export` và đặt file vào đó.
3. Mở PowerShell, vào thư mục chứa file rồi nạp (dùng `cmd /c` để giữ đúng dấu tiếng Việt):

```powershell
cd $HOME\Desktop\db_export
```
```powershell
cmd /c "docker exec -i horseroute-mysql mysql -uroot -proot --default-character-set=utf8mb4 < wdp_full.sql"
```

Không báo lỗi là xong (mất khoảng 10 giây). Lệnh tự tạo database `wdp` gồm 42 bảng và dữ liệu.

## Phần 7. Xem dữ liệu bằng MySQL Workbench

1. Mở MySQL Workbench, ở trang Home bấm dấu **+** cạnh *Database Connections* (hoặc *MySQL Connections*).
2. Điền:
   - Connection Name: `HorseRoute local`
   - Hostname: `127.0.0.1`
   - Port: `3306`
   - Username: `root`
   - Password: `root` (bấm *Store in Vault…* để lưu)
3. Bấm *Test Connection* → OK, rồi lưu và mở kết nối.
4. Ở cột *SCHEMAS*, mở `wdp` là thấy các bảng. Thử chạy:

```sql
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'wdp';
```

Kết quả phải là **42**.

**Cẩn thận:** Workbench bật sẵn *auto-commit*. Sửa ô nào trên lưới kết quả là lưu thẳng vào DB. Đổi cấu trúc bảng thì **không sửa tay trong Workbench**, phải viết migration (Phần 10), nếu không máy những người khác sẽ lệch với máy bạn.

## Phần 8. Cập nhật cấu trúc DB theo code mới nhất

```powershell
pnpm db:setup
```

Lệnh chạy những migration trong code mà DB của bạn chưa có, rồi in tên từng migration vừa chạy (lần đầu sau khi nạp `wdp_full.sql` hiện có 1: `CrewLicenses1800000096000`). Lần sau không có gì mới thì in `đã chạy 0 migration mới`. Chạy lại bao nhiêu lần cũng an toàn.

## Phần 9. Chạy API và web

Mở **hai cửa sổ PowerShell** trong thư mục dự án.

Cửa sổ 1, API:

```powershell
pnpm dev:api
```

Kiểm tra: http://localhost:3000/api/v1/health trả về trạng thái tốt. Tài liệu API (Swagger): http://localhost:3000/docs.

Cửa sổ 2, web:

```powershell
pnpm dev:web
```

Mở http://localhost:5173.

**Tạo tài khoản để đăng nhập** (khách hàng tự đăng ký được trên web ở `/login`; nhân viên phải tạo bằng lệnh):

```powershell
pnpm db:create-user --email ban.admin@local.test --role ADMIN --name "Tên bạn" --password "Doi-mat-khau-1"
```

Đổi `--role` để tạo vai trò khác: `MANAGER`, `SPECIALIST`, `COORDINATOR`, `DRIVER`, `ESCORT`. Nhân viên đăng nhập ở http://localhost:5173/staff/login.

## Phần 10. Đổi cấu trúc DB bằng migration (cách cả nhóm đồng bộ)

Khi task của bạn cần thêm bảng, thêm hoặc sửa cột:

1. Tạo nhánh từ `dev` như quy trình Git (`CONTRIBUTING.md`).
2. Tạo file migration trong `apps/api/src/database/migrations/`, tên `<số mốc thời gian>-<TenMoTa>.ts`. Có thể sinh tự động từ thay đổi entity:

   ```powershell
   pnpm --filter api migration:generate src/database/migrations/TenMoTa
   ```

   hoặc viết tay theo mẫu các file có sẵn (hàm `up` để áp dụng, `down` để quay lại).
3. Số mốc thời gian **không được trùng** với file đã có. Không sửa migration đã gộp vào `dev`: muốn đổi tiếp thì tạo file mới.
4. Chạy thử trên máy mình: `pnpm db:setup`, rồi mở Workbench kiểm tra bảng hoặc cột mới.
5. Commit cả file migration lẫn code dùng nó, mở PR vào `dev`.
6. Người khác sau khi `git pull origin dev` chỉ cần chạy `pnpm db:setup` là DB trên máy họ có thay đổi đó.

Migration chỉ đồng bộ **cấu trúc**. **Dữ liệu** mỗi người nhập khi test nằm riêng trên máy người đó. Cần dữ liệu mẫu giống nhau thì đưa vào migration hoặc script seed, hoặc Long xuất bản `wdp_full.sql` mới gửi cả nhóm.

## Phần 11. Mỗi ngày làm việc

1. Mở Docker Desktop.
2. Lấy code mới, cài thư viện mới (nếu có), bật MySQL, Redis và cập nhật DB:

```powershell
git checkout dev; git pull origin dev
```
```powershell
pnpm install; pnpm --filter @my-project/shared build
```
```powershell
pnpm dev:infra; pnpm db:setup
```

3. Chạy API và web như Phần 9.
4. Tắt: `Ctrl+C` ở cửa sổ API và web; tắt MySQL, Redis (giữ dữ liệu): `docker compose -f docker-compose.dev.yml down`.

Làm lại DB từ đầu (xóa hết dữ liệu trên máy mình): `docker compose -f docker-compose.dev.yml down -v`, rồi làm lại Phần 5, 6, 8.

## Phần 12. Gặp lỗi?

| Lỗi | Cách xử lý |
| --- | --- |
| `error during connect` hoặc `Cannot connect to the Docker daemon` | Chưa mở Docker Desktop. Mở và đợi **Engine running** |
| `port is already allocated` ở cổng 3306 hoặc 6379 | Máy đang chạy MySQL hoặc Redis khác (MySQL cài thẳng trên Windows, hoặc container của dự án khác). Tắt cái đó đi (Services của Windows, hoặc `docker stop <tên container>`) rồi chạy lại `pnpm dev:infra` |
| Nạp `wdp_full.sql` báo `No such container` | Chưa chạy `pnpm dev:infra`, hoặc container chưa `healthy` |
| Workbench báo `Access denied for user '...'` | Kết nối đang dùng sai user. Sửa Username thành `root`, Password `root` |
| API báo `INVALID_ENV` | Thiếu biến trong `.env`, thông báo ghi rõ tên biến; thường là `JWT_SECRET` |
| API báo lỗi kết nối Redis | Container `horseroute-redis` chưa chạy: `pnpm dev:infra` |
| API báo `Table 'wdp.xxx' doesn't exist` | Chưa nạp `wdp_full.sql` (Phần 6) hoặc chưa chạy `pnpm db:setup` |
| `Cannot find module '@my-project/shared'` | Chưa build gói dùng chung: `pnpm --filter @my-project/shared build` |
| Chữ tiếng Việt thành `?` hoặc ký tự lạ sau khi nạp | Đã nạp bằng `Get-Content` thay vì `cmd /c`. Làm lại DB từ đầu (Phần 11) rồi nạp đúng lệnh ở Phần 6 |
| `pnpm: command not found` | Mở PowerShell mới; vẫn lỗi thì chạy lại `npm install -g pnpm@9` |

## Tài liệu khác

- Quy trình Git (nhánh `main`, `dev`, nhánh tính năng, PR, review): [CONTRIBUTING.md](CONTRIBUTING.md)
- README cũ của dự án (Docker đầy đủ, kiểm thử, demo, VNPay): [docs/README-cu.md](docs/README-cu.md)
- App mobile: [apps/mobile/README.md](apps/mobile/README.md)
- Đánh giá và kế hoạch xử lý lỗi: `docs/danh-gia-hoi-dong-10-11-2026.md`, `docs/ke-hoach-xu-ly-loi-10-11-2026.md`
