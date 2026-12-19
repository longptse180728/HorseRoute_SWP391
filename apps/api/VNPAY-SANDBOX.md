# VNPAY Sandbox cho dự án

Đây là tích hợp với cổng thử nghiệm chính thức VNPAY, không thu tiền thật.

1. Đăng ký thông tin kết nối tại https://sandbox.vnpayment.vn/devreg/ .
2. Sao chép các biến trong `apps/api/.env.vnpay.example` vào `apps/api/.env`. Điền TmnCode và HashSecret nhận từ VNPAY; không đưa HashSecret vào frontend hoặc Git.
3. Đặt `VNPAY_RETURN_URL` thành địa chỉ frontend thật + `/payments/vnpay/return`.
4. Khi đã deploy, đăng ký IPN URL với VNPAY: `https://<API công khai>/api/v1/payments/vnpay/ipn`. Chạy localhost thì bỏ qua bước này: máy chủ tự hỏi VNPAY kết quả giao dịch khi khách quay về.
5. Khởi động lại backend. Trong Đơn của tôi, chọn Đặt cọc hoặc Thanh toán phần còn lại → Tiếp tục đến VNPAY Sandbox.
6. Chọn phương thức và dùng thông tin thanh toán thử nghiệm do VNPAY cung cấp trên tài liệu Sandbox.

## Khi nào tiền được ghi nhận

Không lấy tham số `vnp_ResponseCode` trên trình duyệt làm bằng chứng thanh toán. Tiền chỉ được ghi khi VNPAY xác nhận với máy chủ, đúng chữ ký và đúng số tiền, qua một trong ba đường; đường nào tới trước thì ghi, các đường sau không ghi lần hai:

1. **IPN**: VNPAY gọi vào API.
2. **Trang trả về**: API tự hỏi VNPAY bằng lệnh `querydr`. VNPAY không trả lời được thì dùng kết quả có chữ ký VNPAY trên địa chỉ trả về.
3. **Kiểm tra định kỳ**: cứ 5 phút API hỏi lại các giao dịch còn treo (khách đóng trình duyệt giữa chừng). Quá 30 phút chưa trả thì đóng phiên.

VNPAY đã nhận tiền nhưng đơn không nhận được nữa (trả hai lần, đơn đã hủy, báo giá đã đổi) thì không ghi vào đơn; quản lý và khách nhận thông báo "Giao dịch cần đối soát".

Tài liệu: https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html

Kiểm thử cục bộ: `node apps/api/test/vnpay.mysql.cjs` (dùng database thử nghiệm riêng). Kiểm thử này dùng khóa giả, không chứng minh tài khoản merchant đã kết nối thành công với VNPAY. Sau khi cấu hình cần chạy một lượt Sandbox trên cổng chính thức.
