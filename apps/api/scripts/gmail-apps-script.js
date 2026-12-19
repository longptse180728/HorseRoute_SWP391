// Dán vào https://script.google.com rồi Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
// Thay SECRET bằng chuỗi ngẫu nhiên dài, trùng MAIL_WEBHOOK_SECRET của API. Không commit giá trị thật.
const SECRET = 'THAY_CHUOI_BI_MAT';

function doPost(e) {
  try {
    const mail = JSON.parse(e.postData.contents);
    if (SECRET.length < 32 || mail.secret !== SECRET) return reply({ ok: false, error: 'FORBIDDEN' });
    MailApp.sendEmail({ to: mail.to, subject: mail.subject, body: mail.text, name: 'HorseRoute' });
    return reply({ ok: true });
  } catch (error) {
    return reply({ ok: false, error: String(error.message || error) });
  }
}

// Chạy một lần trong trình soạn thảo để cấp quyền gửi thư.
function capQuyen() {
  Logger.log('Số thư còn gửi được hôm nay: ' + MailApp.getRemainingDailyQuota());
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
