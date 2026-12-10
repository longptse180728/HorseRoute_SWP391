// Uses ONLY a Redis process spawned by this test with persistence disabled, never the application's .env/store.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const Redis = require('ioredis');
require('ts-node').register({ project: path.resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const { RedisTrackingLimiter, TrackingThrottle } = require('../src/features/public-tracking/public-tracking-limiter');
const binary = process.env.PUBLIC_TRACKING_REDIS_SERVER || (process.platform !== 'win32' ? '/usr/bin/redis-server' : '');
const available = binary && path.isAbsolute(binary) && fs.existsSync(binary);
const hash = 'public-tracking:{lookup}:v1';

test('isolated real Redis: atomic reservations, concurrency, replays, windows, quotas and recovery', {
  skip: available ? false : 'No isolated redis-server binary; set PUBLIC_TRACKING_REDIS_SERVER to an absolute executable path. Never uses shared Redis.',
}, async t => {
  const port = await new Promise(resolve => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const port = server.address().port; server.close(() => resolve(port));
    });
  });
  const child = spawn(binary, ['--bind', '127.0.0.1', '--port', String(port), '--save', '', '--appendonly', 'no'], { windowsHide: true });
  let client;
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Isolated Redis startup timed out')), 10000);
      let output = '';
      child.on('error', error => { clearTimeout(timeout); reject(error); });
      child.on('exit', code => { clearTimeout(timeout); reject(new Error(`Isolated Redis exited: ${code}`)); });
      child.stdout.on('data', data => {
        output += data;
        if (/Ready to accept connections/i.test(output)) { clearTimeout(timeout); resolve(); }
      });
    });
    client = new Redis({ host: '127.0.0.1', port, lazyConnect: true, maxRetriesPerRequest: 0, enableOfflineQueue: false });
    await client.connect();
    const info = await client.info('server');
    assert.match(info, new RegExp(`process_id:${child.pid}\\r?\\n`), 'must be the process spawned by this test');
    const limiter = new RedisTrackingLimiter(client);
    const clear = () => client.del(hash);
    const state = async () => Object.fromEntries(Object.entries(await client.hgetall(hash)).map(([key, value]) => [key, JSON.parse(value)]));
    const countPending = states => Object.entries(states).filter(([key]) => key[0] === 'c')
      .reduce((total, [, value]) => total + Object.keys(value.p).length, 0);

    await t.test('40 concurrent distributed attempts at a nonexistent code admit at most five before DB access', async () => {
      await clear();
      const results = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => limiter.admit('client-' + i, 'NONEXISTENT')));
      const admitted = results.filter(result => result.status === 'fulfilled');
      assert.equal(admitted.length, 5);
      for (const result of results.filter(result => result.status === 'rejected')) assert.ok(result.reason instanceof TrackingThrottle);
      assert.equal(countPending(await state()), 5);
      await Promise.all(admitted.map(result => limiter.settle(result.value, false)));
      const before = await state();
      await assert.rejects(limiter.admit('another-client', 'NONEXISTENT'), TrackingThrottle);
      assert.deepEqual(await state(), before, 'denied retries must not extend windows or mutate counters');
      const ttl = await client.pttl(hash); assert.ok(ttl > 0 && ttl <= 1800000);
    });

    await t.test('success refunds only its own pending reservation, retains failures and cannot be replayed', async () => {
      await clear();
      const fail = await limiter.admit('ip', 'CODE'); await limiter.settle(fail, false);
      const good = await limiter.admit('ip', 'CODE'); const pending = await limiter.admit('other-ip', 'CODE');
      await limiter.settle(good, true);
      const before = await state(); assert.equal(countPending(before), 1);
      await assert.rejects(limiter.settle(good, true), TrackingThrottle);
      assert.deepEqual(await state(), before);
      await limiter.settle(pending, false);
      const codeState = Object.entries(await state()).find(([key]) => key[0] === 'c')[1];
      assert.equal(codeState.n, 2); assert.equal(Object.keys(codeState.p).length, 0);
    });

    await t.test('success polling lane, failed-IP lane, total-IP limit and failure windows', async () => {
      await clear();
      for (let i = 0; i < 10; i++) await limiter.settle(await limiter.admit('ip', 'CODE'), true);
      await assert.rejects(limiter.settle(await limiter.admit('ip', 'CODE'), true), TrackingThrottle);
      for (const [key, value] of Object.entries(await state())) if ('icp'.includes(key[0])) assert.equal(value.n, 0);
      await clear();
      for (let i = 0; i < 10; i++) await limiter.settle(await limiter.admit('ip'), false);
      await assert.rejects(limiter.admit('ip'), TrackingThrottle);
      await clear();
      for (let i = 0; i < 60; i++) await limiter.total('ip');
      await assert.rejects(limiter.total('ip'), TrackingThrottle);
      // Advance synthetic bucket expiry in this owned fixture, with Redis TIME still authoritative.
      for (const [key, value] of Object.entries(await state())) await client.hset(hash, key, JSON.stringify({ ...value, e: 1 }));
      await limiter.total('ip');
    });

    await t.test('repeated admission command cannot allocate the same reservation twice', async () => {
      await clear();
      const replay = new RedisTrackingLimiter({ status: 'ready', eval: async (...args) => {
        const first = await client.eval(...args);
        if (args[3] === 'admit') assert.deepEqual(await client.eval(...args), first);
        return first;
      } });
      const ticket = await replay.admit('ip', 'CODE'); assert.equal(countPending(await state()), 1);
      await replay.settle(ticket, false); assert.equal(countPending(await state()), 0);
    });

    await t.test('failure window recovery, bounded slot keys and no raw credential keys', async () => {
      await clear();
      for (let i = 0; i < 5; i++) await limiter.settle(await limiter.admit('ip', 'VCN-20261209-0001'), false);
      await assert.rejects(limiter.admit('new-ip', 'VCN-20261209-0001'), TrackingThrottle);
      for (const [key, value] of Object.entries(await state())) await client.hset(hash, key, JSON.stringify({ ...value, e: 1 }));
      await limiter.settle(await limiter.admit('new-ip', 'VCN-20261209-0001'), true);
      for (const field of Object.keys(await state())) assert.match(field, /^[ticps][0-9]{1,4}$/);
      assert.ok(await client.hlen(hash) <= 28672);
      assert.doesNotMatch(JSON.stringify(await state()), /VCN|phone|new-ip/);
    });

    await t.test('interrupted owner has bounded reservation windows even while unrelated traffic keeps the hash active', async () => {
      await clear();
      const worker = spawn(process.execPath, ['-e', `
        require('ts-node').register({project: ${JSON.stringify(path.resolve(__dirname, '../tsconfig.json'))}, transpileOnly:true});
        const Redis=require('ioredis');
        const {RedisTrackingLimiter}=require('./src/features/public-tracking/public-tracking-limiter');
        (async()=>{const c=new Redis({host:'127.0.0.1',port:${port},lazyConnect:true,maxRetriesPerRequest:0,enableOfflineQueue:false});
          await c.connect(); await new RedisTrackingLimiter(c).admit('interrupted','CODE');
          c.disconnect(); process.exit(0);})().catch(()=>process.exit(1));
      `], { cwd: path.resolve(__dirname, '..'), windowsHide: true, stdio: 'ignore' });
      await new Promise((resolve, reject) => {
        worker.once('error', reject); worker.once('exit', code => code === 0 ? resolve() : reject(new Error('Isolated reservation worker failed')));
      });
      assert.equal(countPending(await state()), 1);
      const time = await client.time(); const now = Number(time[0]) * 1000 + Math.floor(Number(time[1]) / 1000);
      for (const [key, value] of Object.entries(await state())) {
        assert.ok(value.e > now && value.e <= now + 900000, 'no infinite reservation window');
        // Shorten ONLY this owned fixture's deadlines; production thresholds are unchanged.
        await client.hset(hash, key, JSON.stringify({ ...value, e: now + 30 }));
      }
      await limiter.total('unrelated-active-peer');
      await new Promise(resolve => setTimeout(resolve, 60));
      const fresh = await limiter.admit('interrupted', 'CODE');
      assert.equal(countPending(await state()), 1, 'expired pending token must not occupy the recovered budget');
      await limiter.settle(fresh, false); assert.equal(countPending(await state()), 0);
      await client.pexpire(hash, 30); await new Promise(resolve => setTimeout(resolve, 60));
      assert.equal(await client.exists(hash), 0, 'Redis physical TTL expires an inactive fixture hash');
    });

    await t.test('disconnected shared store fails closed', async () => {
      client.disconnect(); await assert.rejects(limiter.total('ip'), /unavailable/);
    });
  } finally {
    client?.disconnect(); child.kill();
  }
});
