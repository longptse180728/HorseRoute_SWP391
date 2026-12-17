// Kế hoạch đã duyệt kèm xe, tổ lái và hồ sơ đã thẩm định: điều kiện để lập báo giá. Dùng chung cho các bộ test có báo giá.
module.exports = async (db, orderId, { distanceKm = 50, fleet = ['LIGHT'], plannedBy = 1, status = 'APPROVED', scan = [], days = 1, assessment = 'APPROVED' } = {}) => {
  const id = 9000 + Number(orderId) * 10, plan = { waypoints: [], selectedRoute: { distanceM: distanceKm * 1000, durationS: 3600, geometry: { type: 'LineString', coordinates: [] } } };
  await db.query(`INSERT INTO trips(id,order_id,plan_status,planned_by,route_plan,route_plan_revision,toll_scan,planned_departure_at,planned_arrival_at)
    VALUES (?,?,?,?,?,1,?,UTC_TIMESTAMP()+INTERVAL 5 DAY,UTC_TIMESTAMP()+INTERVAL ? DAY)`, [id, orderId, status, plannedBy, JSON.stringify(plan), JSON.stringify({ revision: 1, passages: scan }), 5 + days]);
  await db.query('INSERT INTO specialist_assessments(order_id,specialist_id,status) VALUES (?,?,?)', [orderId, plannedBy, assessment]);
  for (const [i, type] of fleet.entries()) {
    const key = id + i, people = [key * 10, key * 10 + 1];
    await db.query("INSERT INTO vehicles(id,vehicle_type,capacity_stalls,license_plate,status) VALUES (?,?,9,?,'RESERVED')", [key, type, 'P-' + key]);
    await db.query('INSERT INTO trip_vehicles(id,trip_id,vehicle_id,horse_count) VALUES (?,?,?,1)', [key, id, key]);
    for (const [j, role] of ['DRIVER', 'ESCORT'].entries()) {
      await db.query("INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES (?,?,'!','Tổ lái','DRIVER_ESCORT','ACTIVE')", [people[j], `p${people[j]}@test.local`]);
      await db.query('INSERT INTO trip_assignments(trip_id,trip_vehicle_id,user_id,role,assigned_by,assigned_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())', [id, key, people[j], role, plannedBy]);
    }
  }
  return id;
};
