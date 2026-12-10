const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const ts = require('../../api/node_modules/typescript');
const source = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../src/features/customer/booking-draft.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const out = {}; vm.runInNewContext(source, { exports: out, require: require('node:module').createRequire(path.resolve(__dirname, '../package.json')), Date, JSON });
const { readBookingDraft, bookingDraftKey } = out;
const now = Date.now(), values = new Map(), storage = { getItem: k => values.get(k) || null, removeItem: k => values.delete(k) };
const contact = { name: 'Test', phone: '0900000000', address: 'Test', city: 'Test', ward: 'Test', identityNumber: '', country: 'VN' };
const snapshot = () => ({ savedAt: now, requestId: 'ac53d431-8edb-4d99-99c3-7b6decc19de2', savedId: '42', draft: { date: '2026-12-20', notes: 'Care', selected: ['1'], booking: { sender: contact, recipient: contact, pickupTime: '08:00', vehicleClass: 'LIGHT', vehicleCapacity: 2, distanceKm: 100, durationDays: 1, insurance: 'NONE', feed: 'STANDARD', extraStall: false, water: 'EVERY_2_HOURS', waterRounds: 0, border: '', documentLanguage: '', customsCode: '', importPermit: '', paymentMethod: 'BANK', termsAccepted: true } } });
test('reload retains selected horses and retry identity, requires fresh consent, isolates accounts', () => {
    values.set(bookingDraftKey('1'), JSON.stringify(snapshot()));
    const restored = readBookingDraft(storage, '1', now);
    assert.equal(restored.savedId, '42'); assert.equal(restored.requestId, snapshot().requestId);
    assert.equal(restored.draft.selected[0], '1'); assert.equal(restored.draft.booking.termsAccepted, false);
    assert.equal(readBookingDraft(storage, '2', now), null);
});
test('expired, malformed and structurally incomplete drafts are discarded', () => {
    for (const value of ['{', JSON.stringify({ draft: {} }), JSON.stringify({ ...snapshot(), savedAt: now - 24 * 60 * 60 * 1000 - 1 })]) {
        values.set(bookingDraftKey('1'), value); assert.equal(readBookingDraft(storage, '1', now), null);
    }
    assert.equal(values.has(bookingDraftKey('1')), false);
    assert.equal(readBookingDraft({ getItem: () => { throw Error('blocked') }, removeItem() { } }, '1', now), null);
});
test('F-14: draft without border, customs code and import permit (customer no longer enters them) survives reload',()=>{
 const value=snapshot();for(const key of ['border','customsCode','importPermit'])delete value.draft.booking[key];
 value.draft.booking.sender={...contact,country:'CN'};
 values.set(bookingDraftKey('1'),JSON.stringify(value));
 const restored=readBookingDraft(storage,'1',now);
 assert.ok(restored,'draft must not be discarded');assert.equal(restored.draft.booking.sender.country,'CN');assert.equal(restored.draft.date,'2026-12-20');
});
