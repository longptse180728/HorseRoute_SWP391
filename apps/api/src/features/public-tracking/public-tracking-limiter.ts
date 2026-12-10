import { createHash, randomUUID } from 'crypto';
import type Redis from 'ioredis';

export class TrackingThrottle extends Error {
  constructor(readonly retryAfter: number) { super('Public lookup throttled'); }
}
export class TrackingLimiterUnavailable extends Error {
  constructor() { super('Public lookup limiter unavailable'); }
}
export interface TrackingLimiter {
  total(ip: string): Promise<void>;
  admit(ip: string, code?: string): Promise<string>;
  settle(ticket: string, success: boolean): Promise<void>;
}

/** One atomic script: failed budgets include in-flight reservations BEFORE any DB access.
 * Successful settlement refunds only its own reservation, never other failures.
 * Fixed hash slots bound cardinality (collisions can only throttle more strictly).
 * No credentials, phones, or raw code/IP keys are stored. All windows have finite TTL.
 */
export const LIMITER_SCRIPT = `
redis.replicate_commands()
local tm=redis.call('TIME')
local now=tonumber(tm[1])*1000+math.floor(tonumber(tm[2])/1000)
local mode=ARGV[1]
local specs=cjson.decode(ARGV[2])
local function load(field,window)
  local raw=redis.call('HGET',KEYS[1],field)
  local s=raw and cjson.decode(raw) or nil
  if not s or s.e<=now then s={n=0,p={},e=now+window} end
  return s
end
local function save(field,s)
  redis.call('HSET',KEYS[1],field,cjson.encode(s))
  redis.call('PEXPIRE',KEYS[1],1800000)
end
local function denied(e) return {0,math.max(1,math.ceil((e-now)/1000))} end
if mode=='total' then
  local s=load(specs[1],60000)
  if s.n>=60 then return denied(s.e) end
  s.n=s.n+1; save(specs[1],s); return {1}
end
if mode=='admit' then
  local rows={}; local retry=0; local token=ARGV[5]
  for i,spec in ipairs(specs) do
    local s=load(spec[1],spec[3]); rows[i]=s
    local pending=0; for _ in pairs(s.p) do pending=pending+1 end
    if not s.p[token] and s.n+pending>=spec[2] then retry=math.max(retry,s.e) end
  end
  if retry>0 then return denied(retry) end
  local ticket={}
  for i,spec in ipairs(specs) do
    local s=rows[i]; s.p[token]=true; save(spec[1],s)
    ticket[i]={spec[1],s.e,token}
  end
  return {1,cjson.encode(ticket)}
end
if mode=='settle' then
  local success=ARGV[3]=='1'
  local changed=false
  for _,spec in ipairs(specs) do
    local raw=redis.call('HGET',KEYS[1],spec[1])
    if raw then
      local s=cjson.decode(raw)
      if s.e==spec[2] and s.e>now and s.p[spec[3]] then
        s.p[spec[3]]=nil; changed=true; if not success then s.n=s.n+1 end
        save(spec[1],s)
      end
    end
  end
  if success and ARGV[4]~='' then
    -- A replay/expired ticket must not grant an unaccounted successful response.
    if not changed then return {0,1} end
    local s=load(ARGV[4],60000)
    if s.n>=10 then return denied(s.e) end
    s.n=s.n+1; save(ARGV[4],s)
  end
  return {1}
end
return redis.error_reply('INVALID_MODE')
`;

type Client = Pick<Redis, 'status' | 'connect' | 'eval'>;
function slot(prefix: string, value: string, slots: number): string {
  return prefix + (createHash('sha256').update(value).digest().readUInt32BE(0) % slots);
}
export class RedisTrackingLimiter implements TrackingLimiter {
  private connecting?: Promise<unknown>;
  constructor(private readonly client?: Client) {}
  private async run(mode: string, specs: unknown, success = false, successKey = '', token = ''): Promise<unknown[]> {
    try {
      if (!this.client) throw new TrackingLimiterUnavailable();
      // Serverless uses the existing lazy client once, and never connects on unrelated private requests.
      if (this.client.status === 'wait') this.connecting ??= this.client.connect();
      if (this.connecting) await this.connecting;
      if (this.client.status !== 'ready') throw new TrackingLimiterUnavailable();
      const result = await this.client.eval(LIMITER_SCRIPT, 1, 'public-tracking:{lookup}:v1',
        mode, JSON.stringify(specs), success ? '1' : '0', successKey, token);
      if (!Array.isArray(result) || ![0, 1].includes(Number(result[0]))) throw new TrackingLimiterUnavailable();
      if (Number(result[0]) === 0) throw new TrackingThrottle(Math.min(900, Math.max(1, Number(result[1]))));
      return result;
    } catch (error) {
      if (error instanceof TrackingThrottle) throw error;
      throw new TrackingLimiterUnavailable();
    }
  }
  async total(ip: string): Promise<void> { await this.run('total', [slot('t', ip, 4096)]); }
  async admit(ip: string, code?: string): Promise<string> {
    const specs: (string | number)[][] = [[slot('i', ip, 4096), 10, 60000]];
    let successKey = '';
    if (code !== undefined) {
      specs.push([slot('c', code, 4096), 5, 900000], [slot('p', ip + '|' + code, 8192), 5, 900000]);
      successKey = slot('s', ip + '|' + code, 8192);
    }
    const result = await this.run('admit', specs, false, '', randomUUID());
    return JSON.stringify({ reservations: JSON.parse(String(result[1])), successKey });
  }
  async settle(ticket: string, success: boolean): Promise<void> {
    const value = JSON.parse(ticket) as { reservations: unknown; successKey: string };
    await this.run('settle', value.reservations, success, value.successKey);
  }
}
