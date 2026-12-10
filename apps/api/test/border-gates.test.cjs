const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({ project: require('node:path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const { corridorsBetween, corridorsTo } = require('../src/features/trips/border-gates');

test('inbound CN/KH → VN reuses the corridors reversed: leave from the foreign side, enter on the Vietnamese side', () => {
  for (const foreign of ['CN', 'KH']) {
    const out = corridorsTo(foreign), back = corridorsBetween(foreign, 'VN');
    assert.equal(back.length, out.length);
    assert.ok(back.length > 0);
    back.forEach((corridor, i) => {
      assert.equal(corridor.code, out[i].code);
      assert.equal(corridor.gates[0].exit.country, out[i].gates.at(-1).entry.country);
      assert.equal(corridor.gates.at(-1).entry.country, 'Việt Nam');
    });
  }
  assert.deepEqual(corridorsBetween('VN', 'KH'), corridorsTo('KH'));
  assert.deepEqual(corridorsBetween('CN', 'KH'), []);
  // The shared table is not mutated by reversing.
  assert.equal(corridorsTo('KH')[0].gates[0].exit.country, 'Việt Nam');
});
