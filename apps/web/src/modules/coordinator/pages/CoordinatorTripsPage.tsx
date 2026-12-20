import { useEffect } from 'react';
import { Button, Card, Input, Select, Table, Tag } from '../../../components/ui';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTripsQuery } from '../../trips/hooks/use-trips-query';
import { statuses as orderLabels } from '../../../features/orders/types';
import type { TripListItem } from '../../trips/types/trip.types';
import { reportOperationalError } from '../../../features/notifications/reportOperationalError';

export const planLabels: Record<string, string> = { DRAFT: 'Chưa lập kế hoạch', PENDING_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt' };
const statusOptions = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: 'PREPARING', label: 'Đang chuẩn bị' },
  { value: 'READY', label: 'Sẵn sàng' },
  { value: 'IN_TRANSIT', label: 'Đang chạy' },
  { value: 'DELIVERED', label: 'Đã giao' },
  { value: 'REJECTED', label: 'Từ chối' },
];

export default function CoordinatorTripsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedStatus = params.get('status') ?? 'all';
  const status = statusOptions.some(option => option.value === requestedStatus) ? requestedStatus : 'all';
  const search = params.get('search') ?? '';
  const query = useTripsQuery({ page, limit: 20, status, search });
  useEffect(() => {
    if (query.isError) reportOperationalError('Không tải được danh sách chuyến.');
  }, [query.isError]);
  function filter(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) { if (value) next.set(key, value); else next.delete(key); }
    next.delete('page'); setParams(next);
  }
  return <>
    <Card className="table-card" styles={{ body: { padding: 0 } }}>
      <div className="trip-table-toolbar">
        <div className="trip-table-filters">
          <Input.Search key={search} className="trip-code-search" aria-label="Tìm chuyến theo mã, khách hàng hoặc tuyến" placeholder="Tìm theo mã chuyến / khách hàng / tuyến" defaultValue={search} maxLength={150} allowClear onSearch={value => filter({ search: value.trim() })} onChange={e => { if (!e.target.value && search) filter({ search: '' }); }} />
          <Select className="trip-status-select" value={status} options={statusOptions} onChange={value => filter({ status: value })} aria-label="Lọc theo trạng thái chuyến" />
          <Button className="trip-refresh-button" onClick={() => void query.refetch()} loading={query.isFetching}>Làm mới</Button>
        </div>
      </div>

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
