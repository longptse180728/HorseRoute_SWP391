// Gara cố định, xe rảnh theo khung giờ, xe về gara gần điểm giao. Chỉ tạo và xóa database wdp_flow3_test_* ngẫu nhiên.
require('reflect-metadata');require('ts-node').register({project:require('path').resolve(__dirname,'../tsconfig.json'),transpileOnly:true});
process.env.MAP_ROUTING_URL=''; // dùng khoảng cách ước tính, không gọi bản đồ thật
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{DataSource}=require('typeorm');
const {User}=require('../src/features/users/users.model'),{TripsService}=require('../src/features/trips/trips.service'),{TripsRepository}=require('../src/features/trips/trips.repository');
const {VehiclesService}=require('../src/features/vehicles/vehicles.service'),{VehiclesRepository}=require('../src/features/vehicles/vehicles.repository'),{syncTripResources}=require('../src/features/trips/trip-resources');
const testDb=require('./mysql-options.cjs');
const options={type:'mysql',host:testDb.host,port:testDb.port,username:testDb.user,password:testDb.password,ssl:testDb.ssl,timezone:'Z',supportBigNumbers:true,bigNumberStrings:true,entities:[User]};
const name='wdp_flow3_test_'+crypto.randomBytes(8).toString('hex');let admin,db;
const HCM={latitude:10.78,longitude:106.70},HN={latitude:21.03,longitude:105.85},TJ={latitude:39.10,longitude:117.20};
(async()=>{try{
 admin=await new DataSource({...options,database:'mysql'}).initialize();await admin.query('CREATE DATABASE '+name+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
 db=await new DataSource({...options,database:name}).initialize();await require('./load-schema.cjs')(db);
 const q=(sql,args)=>db.query(sql,args);
 const garage=Object.fromEntries((await q("SELECT CAST(id AS CHAR) id,name FROM locations WHERE location_type='GARAGE'")).map(g=>[g.name.replace('Gara ',''),g.id]));
 assert.equal(Object.keys(garage).length,7);
 await q("INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES (1,'c@t','x','C','CUSTOMER','ACTIVE'),(3,'co@t','x','Co','COORDINATOR','ACTIVE')");
 for(let id=10;id<20;id++){await q("INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES (?,?,'x',?,'DRIVER_ESCORT','ACTIVE')",[id,id+'@t','P'+id]);await q('INSERT INTO crew_profiles(user_id,crew_type,work_status) VALUES (?,?,\'AVAILABLE\')',[id,id%2?'ESCORT':'DRIVER']);}
 for(const [id,g] of [[20,'TP.HCM'],[21,'Bắc Ninh']])await q("INSERT INTO vehicles(id,vehicle_type,capacity_stalls,license_plate,status,current_garage_id) VALUES (?,'HEAVY',9,?,'AVAILABLE',?)",[id,'V-'+id,garage[g]]);
 // Chuyến có lộ trình và lịch sẵn.
 const trip=async(id,from,to,departure,arrival,country='VN')=>{
  await q("INSERT INTO orders(id,order_code,customer_id,status,origin_country,destination_country) VALUES (?,?,1,'APPROVED','VN',?)",[id,'O-'+id,country]);
  await q("INSERT INTO trips(id,order_id,plan_status,planned_by,route_plan,planned_departure_at,planned_arrival_at) VALUES (?,?,'DRAFT',3,?,?,?)",[id,id,JSON.stringify({version:1,waypoints:[{id:'a',kind:'ORIGIN',label:'A',note:'',...from},{id:'b',kind:'DESTINATION',label:'B',note:'',...to}],selectedRoute:null}),new Date(departure),new Date(arrival)]);
  await q("INSERT INTO horses(order_id,owner_id,name,passport_no) VALUES (?,1,'H',?)",[id,'H'+id]);};
 const svc=new TripsService(new TripsRepository(db)),co={id:'3',role:'COORDINATOR'};
 const team=(v,d,e)=>({vehicles:[{vehicleId:v,horseCount:1,crew:[{userId:d,role:'DRIVER'},{userId:e,role:'ESCORT'}]}]});
 const status=async(v)=>(await q('SELECT status FROM vehicles WHERE id=?',[v]))[0].status;
 await trip(100,HCM,HN,'2031-01-01T01:00:00Z','2031-01-04T01:00:00Z');
 await trip(101,HN,HCM,'2031-01-20T01:00:00Z','2031-01-23T01:00:00Z');
 await trip(102,HCM,HN,'2031-01-03T01:00:00Z','2031-01-06T01:00:00Z');
 await trip(103,HN,HCM,'2031-01-04T02:00:00Z','2031-01-07T01:00:00Z');
 await trip(104,HN,TJ,'2031-02-01T01:00:00Z','2031-02-06T01:00:00Z','CN');
 await trip(105,HN,HCM,'2031-02-20T01:00:00Z','2031-02-23T01:00:00Z');

 let options0=(await svc.planOptions(co,'100')).vehicles;
 assert.equal(options0.find(v=>v.id==='20').departGarage.name,'Gara TP.HCM');assert.ok(options0.find(v=>v.id==='20').approachKm<50&&options0.find(v=>v.id==='21').approachKm>1000);
 assert.equal(options0[0].returnGarage.name,'Gara Bắc Ninh');assert.equal(options0.find(v=>v.id==='20').place.kind,'GARAGE');console.log('PASS xe hiện gara đang đậu, khoảng cách tới điểm lấy và gara sẽ về');
 await svc.saveAssignments(co,'100',team('20','10','11'));
 const [row]=await q('SELECT * FROM trip_vehicles WHERE trip_id=100');assert.equal(row.depart_garage_id,garage['TP.HCM']);assert.equal(row.return_garage_id,garage['Bắc Ninh']);assert.ok(row.return_min>0);
 // Cùng xe, khác ngày: được. Chuyến sau xuất phát từ gara mà chuyến trước về.
 await svc.saveAssignments(co,'101',team('20','10','11'));assert.equal((await q('SELECT depart_garage_id g FROM trip_vehicles WHERE trip_id=101'))[0].g,garage['Bắc Ninh']);assert.equal(await status(20),'RESERVED');console.log('PASS hai chuyến khác ngày dùng chung xe và tổ lái');
 await assert.rejects(()=>svc.saveAssignments(co,'102',team('20','12','13')),e=>e.getStatus()===409);
 {// Giờ đang nhập trên màn hình được xét trước giờ đã lưu.
  const far={departure:new Date('2098-01-01T00:00:00Z'),arrival:new Date('2098-01-02T00:00:00Z')},own=(await db.query('SELECT planned_departure_at departure,planned_arrival_at arrival FROM trips WHERE id=100'))[0];
  assert.equal((await svc.planOptions(co,'102',far)).vehicles.find(v=>v.id==='20').selectable,true);assert.equal((await svc.planOptions(co,'102',own)).vehicles.find(v=>v.id==='20').selectable,false);}
 assert.equal((await svc.planOptions(co,'102')).vehicles.find(v=>v.id==='20').selectable,false);assert.deepEqual((await svc.planOptions(co,'102')).vehicles.find(v=>v.id==='20').conflicts.map(c=>c.orderCode),['O-100']);console.log('PASS trùng khung giờ bị chặn, báo đúng đơn');
 // Chuyến 103 đi sau khi 100 đến nơi 1 giờ: xe chưa kịp về gara rồi quay lại điểm lấy.
 await assert.rejects(()=>svc.saveAssignments(co,'103',team('20','12','13')),e=>e.getStatus()===409);assert.equal((await q('SELECT COUNT(*) n FROM trip_vehicles WHERE trip_id=103'))[0].n,'0');console.log('PASS chưa kịp về gara thì không nhận chuyến sau');
 // Giao ở Thiên Tân thì về gara Thiên Tân, chuyến sau tính từ đó.
 await svc.saveAssignments(co,'104',team('21','14','15'));await svc.saveAssignments(co,'105',team('21','14','15'));
 assert.equal((await q('SELECT return_garage_id g FROM trip_vehicles WHERE trip_id=104'))[0].g,garage['Thiên Tân']);assert.equal((await q('SELECT depart_garage_id g FROM trip_vehicles WHERE trip_id=105'))[0].g,garage['Thiên Tân']);
 assert.equal((await svc.planOptions(co,'105')).vehicles.find(v=>v.id==='21').departGarage.name,'Gara Thiên Tân');console.log('PASS giao ở Thiên Tân thì về gara Thiên Tân, chuyến sau xuất phát từ đó');
 await svc.saveAssignments(co,'104',team('20','16','17'));assert.equal((await q('SELECT depart_garage_id g FROM trip_vehicles WHERE trip_id=105'))[0].g,garage['Bắc Ninh']);console.log('PASS gỡ chuyến trước thì chuyến sau tính lại gara');
 // Chạy và giao: xe đang chạy theo GPS, giao xong trên đường về gara mới.
 const drive=async s=>{await syncTripResources(db.manager,'100',s,'3');await q('UPDATE orders SET status=? WHERE id=100',[s]);};
 await drive('IN_TRANSIT');assert.equal(await status(20),'IN_TRANSIT');
 await q('INSERT INTO trip_positions(trip_id,user_id,latitude,longitude,recorded_at) VALUES (100,10,15.5,108.1,UTC_TIMESTAMP())');
 const vehicles=new VehiclesService(new VehiclesRepository(db));let moving=(await vehicles.list(co,{})).items.find(v=>v.id==='20');assert.equal(moving.place.kind,'MOVING');assert.equal(moving.place.latitude,15.5);
 await drive('DELIVERED');assert.equal(await status(20),'RESERVED','vẫn còn chuyến 101 và 104');moving=(await vehicles.list(co,{})).items.find(v=>v.id==='20');
 assert.equal(moving.place.kind,'RETURNING');assert.equal(moving.garageName,'Gara Bắc Ninh');assert.ok(moving.place.at);console.log('PASS vị trí xe: GPS khi chạy, đang về gara sau khi giao');
 await drive('IN_TRANSIT');assert.equal((await q('SELECT current_garage_id g FROM vehicles WHERE id=20'))[0].g,garage['TP.HCM']);await drive('DELIVERED');
 {// Chuyến chưa lưu giờ: phân công kèm giờ đang nhập, dù xe và tổ lái đã có chuyến khác ngày.
  await trip(106,HN,HCM,0,0);await q("UPDATE trips SET planned_departure_at=NULL,planned_arrival_at=NULL,route_plan_revision=1,route_plan=JSON_SET(route_plan,'$.selectedRoute',CAST(? AS JSON)) WHERE id=106",[JSON.stringify({provider:'osrm',calculatedAt:'2030-12-01T00:00:00.000Z',inputKey:'a'.repeat(64),distanceM:1700000,durationS:90000,geometry:{type:'LineString',coordinates:[[105.85,21.03],[106.7,10.78]]}})]);
  const at=(d,a)=>({plannedDepartureAt:d,plannedArrivalAt:a,routePlanRevision:1}),used=team('20','10','11');
  await assert.rejects(()=>svc.saveAssignments(co,'106',used));
  await assert.rejects(()=>svc.saveAssignments(co,'106',{...used,schedule:at('2031-01-21T01:00:00Z','2031-01-21T12:00:00Z')}),e=>e.getStatus()===409);
  assert.equal((await q('SELECT planned_departure_at d FROM trips WHERE id=106'))[0].d,null,'trùng lịch thì giờ cũng không được ghi');
  await svc.saveAssignments(co,'106',{...used,schedule:at('2031-06-01T01:00:00Z','2031-06-01T12:00:00Z')});
  const [leg]=await q('SELECT planned_arrival_at a FROM legs WHERE trip_id=106');assert.equal(leg.a.toISOString(),'2031-06-01T12:00:00.000Z');
  await svc.saveAssignments(co,'106',{...used,schedule:at('2031-06-01T01:00:00Z','2031-06-01T12:00:00Z')});
  await q('DELETE FROM trip_assignments WHERE trip_id=106');await q('DELETE FROM trip_vehicles WHERE trip_id=106');console.log('PASS chuyến chưa lưu giờ nhận xe và người đã có chuyến khác ngày');}
 const body={plateOrCode:'V-21',vehicleType:'HEAVY',capacityStalls:9,status:await status(21)};
 await vehicles.update(co,'21',{...body,garageId:garage['Nam Ninh']});assert.equal((await q('SELECT depart_garage_id g FROM trip_vehicles WHERE trip_id=105'))[0].g,garage['Nam Ninh']);
 await assert.rejects(()=>vehicles.update(co,'21',{...body,garageId:'1'}),e=>e.getStatus()===400);
 assert.equal((await vehicles.garages(co)).find(g=>g.id===garage['Nam Ninh']).vehicleCount,1);assert.equal((await vehicles.list(co,{garageId:garage['Nam Ninh']})).total,1);console.log('PASS điều xe sang gara khác');
 const {VehicleGarages1800000099000:M}=require('../src/database/migrations/1800000099000-VehicleGarages');const r=db.createQueryRunner();await new M().up(r);await new M().down(r);await new M().up(r);await r.release();console.log('PASS migration chạy lại, lùi và tiến được');
}finally{if(db?.isInitialized)await db.destroy();if(admin?.isInitialized){await admin.query('DROP DATABASE IF EXISTS '+name);await admin.destroy();}}})().catch(e=>{console.error(e);process.exitCode=1;});
