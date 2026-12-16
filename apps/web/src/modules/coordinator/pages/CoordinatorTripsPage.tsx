import { Alert, Button, Card, Input, Table, Tag } from '../../../components/ui';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTripsQuery } from '../../trips/hooks/use-trips-query';
import { statuses as orderLabels } from '../../../features/orders/types';
import type { TripListItem } from '../../trips/types/trip.types';

export const planLabels: Record<string, string> = { DRAFT: 'Chưa lập kế hoạch', PENDING_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt' };
const statusTabs = [['PREPARING', 'Đang chuẩn bị'], ['READY', 'Sẵn sàng'], ['IN_TRANSIT', 'Đang chạy'], ['DELIVERED', 'Đã giao'], ['REJECTED', 'Từ chối'], ['all', 'Tất cả']] as const;

export default function CoordinatorTripsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedStatus = params.get('status') ?? 'PREPARING';
  const status = statusTabs.some(([value]) => value === requestedStatus) ? requestedStatus : 'PREPARING';
  const search = params.get('search') ?? '';
  const query = useTripsQuery({ page, limit: 20, status, search });
  function filter(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) { if (value) next.set(key, value); else next.delete(key); }
    next.delete('page'); setParams(next);
  }
  return <>
    {query.isError && <Alert type="error" showIcon title="Không tải được danh sách chuyến" action={<Button onClick={() => void query.refetch()}>Thử lại</Button>} />}
    <Card className="table-card" styles={{ body: { padding: 0 } }}>
      <div className="trip-status-navigation" role="group" aria-label="Lọc trạng thái chuyến">
        {statusTabs.map(([value, label]) => <button key={value} className={`trip-status-option ${status === value ? 'active' : ''}`} aria-pressed={status === value} onClick={() => filter({ status: value })}><span className="trip-status-option-label">{label}</span></button>)}
      </div>
      <div className="trip-table-toolbar"><div className="trip-table-filters">
        <Input.Search key={search} aria-label="Tìm chuyến theo mã, khách hàng hoặc tuyến" placeholder="Mã chuyến, khách hàng hoặc tuyến" defaultValue={search} maxLength={150} allowClear enterButton="Tìm" onSearch={value => filter({ search: value.trim() })} onChange={e => { if (!e.target.value && search) filter({ search: '' }); }}
          extraAction={(search || status !== 'all') ? <Button onClick={() => setParams({ status: 'all' })}>Xóa bộ lọc</Button> : undefined} />
      </div></div>

      <Table<TripListItem> rowKey="id" loading={query.isPending} dataSource={query.data?.items ?? []} scroll={{ x: 1000 }} locale={{ emptyText: query.isError ? 'Chưa tải được dữ liệu.' : 'Không có chuyến phù hợp. Hãy đổi trạng thái hoặc từ khóa.' }}
        columns={[
          { title: 'Chuyến vận chuyển', dataIndex: 'orderCode', width: 170, render: (_, trip) => <><Button type="link" onClick={() => navigate(`/coordinator/trips/${trip.tripId}`)}>{trip.orderCode}</Button><div>{trip.customerName || 'Chưa có tên khách'}</div></> },
          { title: 'Tuyến', key: 'route', width: 240, ellipsis: true, render: (_, trip) => <span className="trip-route-cell" title={`${trip.originAddress ?? ''} → ${trip.destinationAddress ?? ''}`}>{trip.originAddress || 'Chưa có điểm đón'} → {trip.destinationAddress || 'Chưa có điểm giao'}</span> },
          { title: <span className="trip-head-wrap">Ngày đón mong muốn</span>, dataIndex: 'desiredDepartureDate', width: 120, render: (v: string | null) => v ? v.split('-').reverse().join('/') : 'Chưa cung cấp' },
          { title: <span className="trip-head-wrap">Khung giờ đón mong muốn</span>, dataIndex: 'requestedPickupTime', width: 140, render: (v: string | null) => v ? v + ' (UTC+7)' : 'Chưa cung cấp' },
          { title: 'Ngựa', dataIndex: 'horseCount', width: 60 },
          { title: 'Kế hoạch', dataIndex: 'planStatus', width: 130, render: (v: string) => <Tag color={v === 'APPROVED' ? 'green' : v === 'PENDING_APPROVAL' ? 'gold' : 'default'}>{planLabels[v] || v}</Tag> },
          { title: 'Trạng thái đơn', dataIndex: 'orderStatus', width: 140, render: (v: string) => <Tag>{orderLabels[v] || v}</Tag> },

        ]}
        pagination={{ current: page, pageSize: 20, total: query.data?.total ?? 0, showSizeChanger: false, onChange: p => { const next = new URLSearchParams(params); next.set('page', String(p)); setParams(next); }, showTotal: total => `${total} chuyến phù hợp` }}
      />
    </Card>
  </>;
}
