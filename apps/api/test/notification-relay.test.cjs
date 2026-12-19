const { test } = require('node:test'); const assert = require('node:assert/strict');
require('ts-node').register({ project: require('path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const { NotificationRelay } = require('../src/features/notifications/notification-relay');

test('relay skips notifications created before start and emits each new one once to its recipient', async () => {
  const rows = [{ id: '10', recipientId: '1', content: 'cũ', eventType: 'ORDER_CREATED', relatedType: null, relatedId: null, orderId: null, documentId: null, horseId: null, tripId: null, createdAt: new Date('2026-11-18T01:00:00Z') }];
  const db = { query: async (sql, params = []) => {
    if (sql.includes('MAX(id)')) return [{ maxId: '10' }];
    if (sql.includes('CAST(id AS CHAR) id')) return rows.filter(r => BigInt(r.id) >= BigInt(params[0]) && BigInt(r.id) <= BigInt(params[1]));
    return rows.filter(r => BigInt(r.id) >= BigInt(params[0])).sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1).slice(0, Number(params[1]));
  } };
  const sent = [];
  const relay = new NotificationRelay(db, { emitToUsers: (ids, event, payload) => sent.push({ ids, event, payload }) }, 60000);
  await relay.start();
  // An earlier auto-increment id can become visible after MAX(id) if its transaction commits late.
  rows.push({ id: '9', recipientId: '1', content: 'thông báo commit muộn', eventType: 'ORDER_UPDATED', relatedType: null, relatedId: null, orderId: null, documentId: null, horseId: null, tripId: null, createdAt: new Date('2026-11-19T00:59:00Z') });
  rows.push({ id: '11', recipientId: '7', content: 'Yêu cầu bổ sung', eventType: 'DOCUMENT_SUPPLEMENT', relatedType: 'DOCUMENT', relatedId: '5', orderId: '100', documentId: '5', horseId: '21', createdAt: new Date('2026-11-19T01:00:00Z') });
  await relay.tick();
  await relay.tick();
  relay.stop();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].ids, ['7']);
  assert.equal(sent[1].event, 'notification:new');
  assert.equal(sent[1].payload.orderId, '100');
  assert.equal(sent[1].payload.createdAt, '2026-11-19T01:00:00.000Z');
  assert.equal(sent[0].payload.id, '9');
  assert.equal(sent[0].payload.content, 'thông báo commit muộn');
});

test('review notice carries the manager note and always fits the 500-character column', () => {
  const { reviewNotice } = require('../src/features/orders/orders.service');
  assert.equal(reviewNotice('VCN-1', 'cần bổ sung thông tin', ' Thay giấy\n phép '), 'Đơn VCN-1 cần bổ sung thông tin: Thay giấy phép');
  assert.equal(reviewNotice('VCN-1', 'đã được duyệt', ''), 'Đơn VCN-1 đã được duyệt. Mở chi tiết để xem.');
  assert.ok(reviewNotice('VCN-20261217-0001', 'cần bổ sung thông tin', 'x'.repeat(2000)).length < 500);
});
