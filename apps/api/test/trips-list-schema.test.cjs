require('reflect-metadata');
require('ts-node').register({ project: require('path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TripsRepository } = require('../src/features/trips/trips.repository');
test('trip list does not depend on route-plan columns and retains coordinator scope', async () => {
  const calls = [];
  const repo = new TripsRepository({ query: async (sql, args) => {
    calls.push({sql,args});
    assert.doesNotMatch(sql, /route_plan/);
    assert.match(sql, /t\.planned_by = \?/);
    return sql.startsWith('SELECT COUNT') ? [{total: 0}] : [];
  }});
  assert.deepEqual(await repo.list({coordinatorId:'12'},20,0), {rows:[],total:0});
  assert.deepEqual(calls[0].args,['12',20,0]);
  assert.deepEqual(calls[1].args,['12']);
});

test('search and status filter rows and total before pagination without widening coordinator scope', async () => {
  const calls=[];
  const repository=new TripsRepository({query:async(sql,args)=>{
    calls.push({sql,args});
    return sql.startsWith('SELECT COUNT')?[{total:23}]:[{id:'99'}];
  }});
  const result=await repository.list({coordinatorId:'12'},20,20,{search:"a%_!' OR 1=1",status:'READY'});
  assert.equal(result.total,23);
  for(const call of calls){
    assert.match(call.sql,/t\.planned_by = \?/);
    assert.match(call.sql,/AND o\.status=\?/);
    assert.match(call.sql,/customer\.full_name LIKE \?/);
    assert.doesNotMatch(call.sql,/OR 1=1/);
    assert.deepEqual(call.args.slice(0,4),['12','READY',"%a!%!_!!' OR 1=1%","%a!%!_!!' OR 1=1%"]);
  }
  assert.deepEqual(calls[0].args.slice(-2),[20,20]);
  assert.equal(calls[1].args.length,4);
});

test('trip list accepts bounded search and known statuses only',()=>{
  const {tripQuerySchema}=require('../src/features/trips/trips.validation');
  assert.equal(tripQuerySchema.parse({page:'2',search:'  Hà Nội  ',status:'IN_TRANSIT'}).search,'Hà Nội');
  for(const query of [{search:'x'.repeat(151)},{status:'UNKNOWN'},{coordinatorId:'other'},{page:0}])assert.equal(tripQuerySchema.safeParse(query).success,false);
});

test('"Đang chuẩn bị" (PREPARING) also lists freshly approved orders waiting for the coordinator plan', async () => {
  const calls=[];
  const repository=new TripsRepository({query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith('SELECT COUNT')?[{total:1}]:[{id:'1'}];}});
  await repository.list({coordinatorId:'12'},20,0,{status:'PREPARING'});
  for(const call of calls){
    assert.match(call.sql,/AND o\.status IN \('APPROVED','PREPARING'\)/);
    assert.match(call.sql,/t\.planned_by = \?/);
    assert.ok(!call.args.includes('PREPARING'));
  }
});
