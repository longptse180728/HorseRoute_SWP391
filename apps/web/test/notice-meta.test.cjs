const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bundle } = require('./journey-fixtures.cjs');

test('báo khách trả đủ tiền không bị ghi nhầm thành đã thông quan', async () => {
  const { noticeTitle } = await bundle('src/features/notifications/notice-meta.ts');
  assert.equal(noticeTitle('DELIVERY_CLEARED'), 'Khách đã thanh toán đủ');
});
