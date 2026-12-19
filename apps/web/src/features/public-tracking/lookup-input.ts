export type LookupPair = Readonly<{ orderCode: string; phoneLast4: string }>;
export function validateLookup(orderCode: string, phoneLast4: string):
  { ok: true; pair: LookupPair } | { ok: false; field: 'orderCode' | 'phoneLast4' } {
  if (typeof orderCode !== 'string') return { ok: false, field: 'orderCode' };
  if (typeof phoneLast4 !== 'string') return { ok: false, field: 'phoneLast4' };
  const code = orderCode.trim();
  if (orderCode.length > 40 || !/^[A-Za-z0-9-]{1,20}$/.test(code)) return { ok: false, field: 'orderCode' };
  if (phoneLast4.length !== 4 || !/^[0-9]{4}$/.test(phoneLast4)) return { ok: false, field: 'phoneLast4' };
  return { ok: true, pair: Object.freeze({ orderCode: code.toUpperCase(), phoneLast4 }) };
}
