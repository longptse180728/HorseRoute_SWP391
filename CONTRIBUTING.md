# Quy trình làm việc với Git

Áp dụng cho cả nhóm. Mục tiêu: `main` luôn chạy được để demo, `dev` là nơi gộp code của cả nhóm, mỗi tính năng làm trên nhánh riêng.

## Các nhánh

| Nhánh | Vai trò | Ai được gộp vào |
| --- | --- | --- |
| `main` | Bản ổn định, dùng để demo và nộp | Chỉ gộp từ `dev`, sau khi **cả nhóm** đã duyệt |
| `dev` | Bản tích hợp, chứa code mới nhất đã review | Gộp từ nhánh tính năng qua Pull Request |
| `feat/<mã-task>-<mô-tả>` | Làm một task | Người làm task |
| `fix/<mã-task>-<mô-tả>` | Sửa lỗi | Người sửa |
| `docs/<mã-task>-<mô-tả>` | Tài liệu | Người viết |

Mã task lấy từ GitHub Project (ví dụ `BE-21`, `FE-11`, `DB-02`). Ví dụ tên nhánh: `feat/BE-21-duyet-don`, `fix/QA-09-loi-upload`.

Không ai push thẳng lên `main` hoặc `dev`.

## Làm một task từ đầu đến cuối

### 1. Nhận task

Trên GitHub Project, kéo thẻ sang **In progress**, gán tên mình.

### 2. Tạo nhánh tính năng từ `dev` mới nhất

```bash
git checkout dev
git pull origin dev
git checkout -b feat/BE-21-duyet-don
```

### 3. Code và commit

Commit nhỏ, mỗi commit một ý, ghi mã task:

```bash
git add <file>
git commit -m "feat(orders): duyệt đơn có khóa hàng (BE-21, UC-02)"
```

Loại commit: `feat` (tính năng), `fix` (sửa lỗi), `docs` (tài liệu), `test`, `refactor`, `chore` (cấu hình, thư viện).

Đẩy nhánh lên GitHub ít nhất cuối mỗi ngày để không mất code:

```bash
git push -u origin feat/BE-21-duyet-don
```

### 4. Tự duyệt trước khi gộp

- Chạy `pnpm lint` và `pnpm test`, tất cả xanh.
- Đọc lại toàn bộ thay đổi (`git diff dev`), kể cả phần AI viết; giải thích được từng dòng.
- Đủ tiêu chí "xong" của task (ghi trong issue).

### 5. Kéo `dev` mới nhất về và xử lý conflict

Trong lúc mình làm, người khác có thể đã gộp code vào `dev`. Kéo về nhánh mình **trước khi** mở PR:

```bash
git checkout feat/BE-21-duyet-don
git fetch origin
git merge origin/dev
```

Nếu có conflict:

1. `git status` xem file nào conflict.
2. Mở từng file, tìm `<<<<<<<`, `=======`, `>>>>>>>`, giữ đúng phần cần giữ (hỏi người viết phần kia nếu không chắc).
3. Chạy lại `pnpm lint` và `pnpm test`.
4. `git add <file đã sửa>` rồi `git commit` (Git tự điền tin nhắn merge).
5. `git push`.

### 6. Mở Pull Request vào `dev`

- **Base:** `dev`, **compare:** nhánh của mình.
- Tiêu đề: `[BE-21] Duyệt đơn có khóa hàng`.
- Nội dung: link issue (`Closes #12`), UC/BR liên quan, cách test, ảnh màn hình (nếu là FE).
- Mời **ít nhất 1 người khác** review.
- Kéo thẻ trên Project sang **In review**.

### 7. Review và gộp vào `dev`

- Người review đọc code, chạy thử nếu cần, góp ý hoặc **Approve**.
- CI phải xanh.
- Người làm task bấm **Merge** (chọn *Squash and merge* để lịch sử `dev` gọn), xóa nhánh tính năng.
- Thẻ trên Project sang **Done** (tự động nếu PR có `Closes #...`).

### 8. Gộp `dev` lên `main`

Cuối mỗi giai đoạn (Ngày 3, 7, 11, 14) hoặc khi nhóm thống nhất:

1. Một người mở PR **`dev` → `main`**, tiêu đề `Release: Giai đoạn 2 – Flow 1, 2`.
2. **Cả 3 người** chạy thử bản `dev` (theo kịch bản demo của giai đoạn) và **Approve**.
3. CI xanh thì bấm **Merge** (chọn *Create a merge commit*, không squash, để giữ lịch sử).
4. Gắn tag: `git tag v0.2 && git push origin v0.2`.

## Sơ đồ

```
main  ──────────────●───────────────────────●──────────  (chỉ nhận từ dev, cả nhóm duyệt)
                   ↑                       ↑
dev   ──●────●─────┴────●────●────●────────┴──────────  (nhận từ nhánh tính năng qua PR)
         ↑    ↑          ↑    ↑    ↑
feat/... ●────┘ feat/... ●────┘    ...
        (tạo từ dev, kéo dev mới nhất về, xử lý conflict, PR vào dev)
```

## Không được

- Push thẳng lên `main` hoặc `dev`.
- Commit `.env`, mật khẩu, token, `node_modules`, `dist`, file trong `var/`, ảnh/PDF thật của khách.
- Gộp PR khi CI đỏ hoặc chưa ai duyệt.
- Dùng `git push --force` lên nhánh của người khác, `dev` hoặc `main`.
