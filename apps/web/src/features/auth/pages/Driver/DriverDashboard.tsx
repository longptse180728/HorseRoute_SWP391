import { useEffect, useState } from 'react';
import PageLoader from '../../../../components/ui/PageLoader';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CrewRole } from '@my-project/shared';
import { Button } from '../../../../components/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../../lib/axios';
import type { WorkspaceProps } from '../workspace.types';
import DriverShell, { DRIVER_NAV } from '../../../tracking/driver/DriverShell';
import DriverWorkspace from '../../../tracking/driver/DriverWorkspace';
import EscortArea from '../../../tracking/escort/EscortArea';
import { useDriverTrips, type DriverTrips } from '../../../tracking/driver/useDriverTrips';
import '../../../tracking/tracking.css';
import { reportOperationalError } from '../../../notifications/reportOperationalError';

const HEADINGS: Record<string, { title: string; description: string }> = {
  trip: { title: 'Chuyến vận chuyển', description: 'Chuyến được điều phối giao cho bạn hôm nay' },
  running: { title: 'Chuyến đang chạy', description: 'Bấm Check-in mỗi khi tới một chặng' },
  history: { title: 'Lịch sử giao hàng', description: 'Các chuyến bạn đã giao' },
  incident: { title: 'Báo cáo sự cố', description: 'Tạo đơn báo cáo gửi điều phối' },
};

/** Khung theo hồ sơ nhân sự; vai trò trong chuyến không thay thế chuyên môn của tài khoản. */
export default function DriverDashboard({ account, logout }: WorkspaceProps) {
  const data = useDriverTrips();
  const profile = useQuery({ queryKey: ['crew-profile', account.id], queryFn: async () => (await api.get<{crewType: 'DRIVER' | 'ESCORT'}>('/users/me/crew')).data });
  const profileInvalid = profile.isError || (!profile.isPending && !['DRIVER', 'ESCORT'].includes(profile.data?.crewType ?? ''));
  useEffect(() => {
    if (profileInvalid) reportOperationalError('Chưa xác định được vai trò tổ lái. Thử lại hoặc liên hệ quản trị viên kiểm tra hồ sơ nhân sự.');
  }, [profileInvalid]);
  // Chưa biết vai trò thì chưa vẽ khung nào, tránh nhấp nháy khung tài xế rồi đổi sang hộ tống.
  if (data.loading || profile.isPending) return <PageLoader variant="content" label="Đang tải công việc" />;
  if (profileInvalid) return <main role="status" className="drv-load-error"><Button onClick={() => void profile.refetch()}>Thử lại</Button></main>;
  return profile.data?.crewType === 'ESCORT' ? <EscortArea account={account} logout={logout} data={data} /> : <DriverArea account={account} logout={logout} data={data} />;
}

/** Driver/Escort dùng khung riêng (DriverShell) với 3 mục; các view cũ (assignments, milestones, horse-logs…) quy về `trip`. */
function DriverArea({ account, logout, data: all }: WorkspaceProps & { data: DriverTrips }) {
  // Lịch sử giao hàng của tài xế chỉ gồm chuyến làm DRIVER; chuyến làm hộ tống nằm ở khung hộ tống.
  const data = { ...all, history: all.historyFor(CrewRole.DRIVER) };
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  const requested = params.get('view');
  const view = DRIVER_NAV.some(item => item.id === requested) ? requested! : 'trip';
  const tripId = view === 'history' ? params.get('trip') : null;

  useEffect(() => {
    if (requested !== view) navigate(`/dashboard?view=${view}`, { replace: true });
  }, [requested, view, navigate]);

  const go = (next: string, trip?: string) => {
    setSearch('');
    navigate(`/dashboard?view=${next}${trip ? `&trip=${encodeURIComponent(trip)}` : ''}`);
  };
  const heading = view === 'incident'
    ? { ...HEADINGS.incident, description: HEADINGS.incident.description + (data.selected ? ` · chuyến ${data.selected.orderCode}` : '') }
    : view === 'history' ? HEADINGS.history
    : data.selected?.orderStatus === 'IN_TRANSIT' ? HEADINGS.running : HEADINGS.trip;

  return (
    <DriverShell
      account={account} logout={logout} view={view} onNavigate={go} crewRole={CrewRole.DRIVER}
      heading={heading} search={search} onSearch={setSearch} activeTripId={data.active?.id ?? null} historyTripIds={data.history.map(trip => String(trip.id))}
      searchPlaceholder={view === 'history' && !tripId ? 'Tìm mã đơn, khách hàng, tuyến…' : undefined}
    >
      <DriverWorkspace data={data} userId={String(account.id)} view={view} historyTripId={tripId} search={search} onNavigate={go} />
    </DriverShell>
  );
}
