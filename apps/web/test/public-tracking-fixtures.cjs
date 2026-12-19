const { publicMap } = require('./journey-fixtures.cjs');
function snapshot(status = 'IN_TRANSIT') {
  return { schemaVersion: 1, status, international: true, origin: { country: 'VN', label: 'Việt Nam' }, destination: { country: 'KH', label: 'Campuchia' },
    horseCount: 2, plannedDepartureAt: '2026-12-09T02:00:00Z', actualDepartureAt: '2026-12-09T02:05:00Z',
    plannedArrivalAt: '2026-12-10T10:00:00Z', actualArrivalAt: null, deliveredAt: null,
    lastTrackingUpdateAt: '2026-12-09T08:00:00Z', fetchedAt: '2026-12-09T12:00:00Z', map: publicMap(),
    progress: { step: 3, label: 'Đang vận chuyển' },
    events: [{ key: 'event-1', kind: 'DEPARTED', title: 'Đã khởi hành', at: '2026-12-09T02:05:00Z' }], eventsTruncated: false,
    welfare: { state: 'PARTIAL', reportedCount: 1, notReportedCount: 1, attentionCount: 0, lastReportedAt: '2026-12-09T08:00:00Z' },
    delay: null, refresh: { enabled: status === 'IN_TRANSIT', intervalSeconds: 60 } };
}
module.exports = { snapshot };
