# HorseRoute – Các luồng chính của dự án

Tài liệu tóm tắt **4 luồng nghiệp vụ chính** (Flow 1–4) và **luồng tổng** nối chúng lại, trích từ Chặng 5 (Use case + Workflow). Chỉ giữ happy path và các điểm rẽ nhánh quan trọng.

## Luồng tổng

```mermaid
flowchart TD
  S([Customer gửi đơn]) --> F1[Flow 1: Manager xét duyệt]
  F1 -- Bị từ chối / Hủy --> X([Kết thúc])
  F1 -- Đã duyệt --> FK{{Fork}}
  FK --> F2[Flow 2: Hồ sơ pháp lý, mỗi ngựa x mỗi cơ quan]
  FK --> F3[Flow 3: Lộ trình, phương tiện, nhân sự, Manager duyệt kế hoạch]
  F2 --> J{{Join: BR-TRP-06}}
  F3 --> J
  J --> R[Đơn Sẵn sàng khởi hành]
  R --> F4[Flow 4: Driver cập nhật chặng, nhật ký]
  F4 --> G([Đơn Đã giao])
  F4 -. sự cố .-> INC[Ghi nhận sự cố, thông báo Coordinator và Manager]
  INC -. không đổi trạng thái đơn, BR-INC-03 .-> F4
```

**Tóm tắt:** Customer gửi đơn → Manager duyệt → **song song** Flow 2 (giấy tờ) và Flow 3 (kế hoạch chuyến) → chỉ khi **cả hai xong** (Join, BR-TRP-06) đơn mới Sẵn sàng khởi hành → Flow 4 vận chuyển và theo dõi → Đã giao.

---

## Flow 1 – Tiếp nhận và xét duyệt đơn

**Actor:** Customer, Manager, Hệ thống

| UC | Tên | Actor |
| --- | --- | --- |
| UC-01 | Tạo và gửi yêu cầu vận chuyển | Customer |
| UC-02 | Xét duyệt yêu cầu vận chuyển | Manager |
| UC-03 | Bổ sung và gửi lại yêu cầu | Customer |
| UC-04 | Yêu cầu hủy đơn | Customer, Manager |

**Luồng chính:**

1. Customer tạo yêu cầu: điểm đi, điểm đến, thời gian khởi hành, yêu cầu đặc biệt, khai báo từng ngựa (có thể Lưu nháp).
2. Customer chọn Gửi → hệ thống kiểm tra dữ liệu (BR-ORD-01, 02, 03).
3. Đơn sang **Chờ duyệt**, hệ thống thông báo Manager.
4. Manager xem chi tiết đơn và ra quyết định:
   - **Duyệt** → đơn sang **Đã duyệt**, hệ thống sinh Dossier cho từng ngựa và Trip nháp, thông báo Customer, Specialist, Coordinator → kích hoạt Flow 2 và Flow 3.
   - **Yêu cầu bổ sung** (bắt buộc ghi chú) → đơn sang **Cần bổ sung** → Customer sửa và gửi lại → quay lại kiểm tra dữ liệu. Quá D ngày không bổ sung → tự chuyển **Đã hủy** (BR-ORD-06).
   - **Từ chối** (bắt buộc lý do) → đơn sang **Bị từ chối**, kết thúc.

```mermaid
flowchart TD
  subgraph Customer
    A([Bắt đầu]) --> B[Tạo yêu cầu, khai báo ngựa]
    B --> C{Gửi hay lưu nháp?}
    C -- Lưu nháp --> B
    H[Sửa và gửi lại]
  end
  subgraph HeThong[Hệ thống]
    C -- Gửi --> D{Dữ liệu hợp lệ? BR-ORD-01,02,03}
    D -- Không --> B
    D -- Có --> E[Đơn sang Chờ duyệt, thông báo Manager]
    K[Đơn sang Đã duyệt, sinh Dossier và Trip nháp]
    Q[Quá D ngày, tự chuyển Đã hủy BR-ORD-06]
  end
  subgraph Manager
    E --> F{Quyết định}
    F -- Duyệt --> K
    F -- Yêu cầu bổ sung, có ghi chú --> G[Đơn sang Cần bổ sung]
    F -- Từ chối, có lý do --> R[Đơn sang Bị từ chối]
  end
  G --> H
  H --> D
  G -. quá hạn .-> Q
  K --> S([Kích hoạt Flow 2 và Flow 3])
  R --> T([Kết thúc])
  Q --> T
```

---

## Flow 2 – Hồ sơ pháp lý (giấy tờ ngựa)

**Actor:** Customer, Specialist, Hệ thống. Cơ quan chức năng **không đăng nhập**, Specialist nhập kết quả thay cơ quan.

| UC | Tên | Actor |
| --- | --- | --- |
| UC-05 | Nộp giấy tờ ngựa | Customer |
| UC-06 | Thẩm định giấy tờ và yêu cầu bổ sung | Specialist |
| UC-07 | Nộp hồ sơ cơ quan và ghi nhận kết quả | Specialist |
| UC-08 | Quản lý danh mục quy định kiểm dịch | Specialist |

**Luồng chính:**

1. Customer nộp giấy tờ cho từng ngựa → giấy tờ ở **Đã nộp**.
2. Specialist mở bảng tổng quan hồ sơ, đối chiếu từng giấy tờ với danh mục quy định.
3. Specialist thẩm định:
   - **Hợp lệ** → hệ thống kiểm tra hạn hiệu lực (BR-DOC-03), ghi audit log.
   - **Không hợp lệ** (bắt buộc lý do) → thông báo Customer mục cần nộp lại → Customer nộp bản mới → quay lại bước 2.
4. Khi giấy tờ đủ, Specialist nộp hồ sơ lên cơ quan và ghi nhận kết quả cho **mỗi ngựa × mỗi cơ quan**.
5. Mọi ngựa có hồ sơ cơ quan **Được duyệt** → Flow 2 hoàn tất, chờ Join.

---

## Flow 3 – Lập kế hoạch chuyến

**Actor:** Coordinator, Manager, Hệ thống

| UC | Tên | Actor |
| --- | --- | --- |
| UC-09 | Quản lý phương tiện và danh mục điểm | Coordinator |
| UC-10 | Lập kế hoạch chuyến và lộ trình | Coordinator |
| UC-11 | Phân công Driver/Escort | Manager |
| UC-12 | Duyệt kế hoạch chuyến | Manager |

**Luồng chính:**

1. Từ Trip nháp, Coordinator lập kế hoạch: chọn phương tiện, lộ trình, các chặng/điểm dừng (ràng buộc BR-TRP-01 đến 05, ví dụ sức chứa BR-TRP-02).
2. Manager phân công Driver/Escort cho chuyến.
3. Manager duyệt kế hoạch chuyến.
4. Kế hoạch được duyệt → Flow 3 hoàn tất, chờ Join.

> Phụ thuộc chéo với Flow 2: Coordinator cần biết số ngựa thực sự đi (sau khi có ngựa bị cơ quan từ chối) để tính sức chứa.

---

## Join – Sẵn sàng khởi hành

- Đơn chỉ sang **Sẵn sàng khởi hành** khi **cả Flow 2 và Flow 3 đều xong** (BR-TRP-06).
- Đây là điểm dễ kẹt nhất: một nhánh chậm thì cả đơn đứng lại.

---

## Flow 4 – Vận chuyển và theo dõi

**Actor:** Driver, Coordinator, Customer, Hệ thống

| UC | Tên | Actor |
| --- | --- | --- |
| UC-13 | Cập nhật trạng thái chặng | Driver |
| UC-14 | Hiệu chỉnh trạng thái chặng | Coordinator |
| UC-15 | Ghi nhật ký tình trạng ngựa | Driver |
| UC-16 | Báo sự cố | Driver |
| UC-17 | Tiếp nhận và đóng sự cố | Coordinator |
| UC-18 | Theo dõi tiến độ chuyến | Customer |
| UC-19 | Gửi cảnh báo thủ công | Coordinator |

**Luồng chính:**

1. Driver mở chuyến được phân công; hệ thống hiển thị chặng hiện tại và **một** hành động hợp lệ kế tiếp (chặng đi tuần tự, BR-LEG-01).
2. Driver xác nhận từng mốc (ví dụ Đã đến điểm dừng); hệ thống kiểm tra thời điểm (BR-LEG-03) và thứ tự.
3. Hệ thống lưu trạng thái, thời điểm, người cập nhật; cập nhật trạng thái đơn nếu cần (FR-ORD-15); thông báo Customer, Coordinator.
4. Trong suốt chuyến, Driver ghi nhật ký tình trạng ngựa.
5. Customer theo dõi tiến độ trên timeline.
6. Coordinator hiệu chỉnh mốc khi cần (ví dụ nhập bù vượt T phút) và gửi cảnh báo thủ công.
7. Hoàn thành chặng cuối → đơn **Đã giao**.

**Vòng phụ – Sự cố:** Driver báo sự cố → hệ thống thông báo Coordinator và Manager → Coordinator tiếp nhận và đóng sự cố. Ở MVP sự cố **không đổi trạng thái đơn** (BR-INC-03), luồng chính tiếp tục.

---

## Chức năng chung

| UC | Tên | Actor |
| --- | --- | --- |
| UC-20 | Đăng nhập | Mọi actor |
| UC-21 | Quản lý tài khoản | Admin |
| UC-22 | Xem thống kê | Manager |

*Phase 2 (chưa làm):* Duyệt đổi lộ trình/chi phí (FR-INC-05), Bàn giao nghiệm thu (FR-HND-01).
