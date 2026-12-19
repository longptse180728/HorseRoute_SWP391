const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const { createMailer } = require('../src/shared/mail/mailer');
const env = { NODE_ENV: 'production', MAIL_WEBHOOK_URL: 'https://script.test/exec', MAIL_WEBHOOK_SECRET: 'bi-mat', SMTP_USER: 'a@b.c', SMTP_PASSWORD: 'x' };
const mail = { to: 'khach@example.com', subject: 'Mã', text: '123456' };
const reply = (t, body, status = 200) => t.mock.method(globalThis, 'fetch', async () => new Response(body, { status }));

test('gửi qua webhook trước SMTP, kèm chuỗi bí mật', async t => {
  const call = reply(t, '{"ok":true}');
  const mailer = createMailer(env);
  assert.equal(mailer.configured, true);
  await mailer.send(mail);
  const [url, init] = call.mock.calls[0].arguments;
  assert.equal(url, env.MAIL_WEBHOOK_URL);
  assert.deepEqual(JSON.parse(init.body), { secret: 'bi-mat', ...mail });
});

test('HTTP 200 nhưng không có ok: true thì báo lỗi, không lộ nội dung thư', async t => {
  reply(t, '{"ok":false,"error":"FORBIDDEN"}');
  await assert.rejects(createMailer(env).send(mail), e => /FORBIDDEN/.test(e.message) && !e.message.includes('123456'));
});

test('trang đăng nhập HTML hoặc lỗi HTTP cũng là gửi hỏng', async t => {
  reply(t, '<html>Sign in</html>');
  await assert.rejects(createMailer(env).send(mail), /MAIL_WEBHOOK_FAILED/);
});

test('thiếu chuỗi bí mật thì không bật webhook; địa chỉ http bị từ chối', () => {
  assert.equal(createMailer({ NODE_ENV: 'production', MAIL_WEBHOOK_URL: env.MAIL_WEBHOOK_URL }).configured, false);
  assert.throws(() => createMailer({ ...env, MAIL_WEBHOOK_URL: 'http://script.test/exec' }), /https/);
});

test('MAIL_DISABLED chặn cả webhook', async t => {
  const call = reply(t, '{"ok":true}');
  await createMailer({ ...env, MAIL_DISABLED: 'true' }).send(mail);
  assert.equal(call.mock.callCount(), 0);
});
