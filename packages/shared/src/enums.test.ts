import { describe, expect, it } from 'vitest';
import { COUNTRY_LABELS, COUNTRIES, ORDER_STATUSES, ORDER_STATUS_LABELS, transportScopeOf } from './index.js';

describe('shared enums', () => {
  it('suy ra phạm vi vận chuyển từ nước đến', () => {
    expect(transportScopeOf('VN')).toBe('DOMESTIC');
    expect(transportScopeOf('KH')).toBe('INTERNATIONAL');
    expect(transportScopeOf('CN')).toBe('INTERNATIONAL');
  });

  it('mọi trạng thái đơn và mọi nước đều có nhãn tiếng Việt', () => {
    for (const s of ORDER_STATUSES) expect(ORDER_STATUS_LABELS[s]).toBeTruthy();
    for (const c of COUNTRIES) expect(COUNTRY_LABELS[c]).toBeTruthy();
  });
});
