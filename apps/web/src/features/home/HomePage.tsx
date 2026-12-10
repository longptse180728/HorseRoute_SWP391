import { Navigate, useSearchParams } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import PageLoader from '../../components/ui/PageLoader';
import { useAuth } from '../auth/hooks/useAuth';
const AdminDashboard = lazy(() => import('../auth/pages/Admin/AdminDashboard'));
const CustomerDashboard = lazy(() => import('../auth/pages/Customer/CustomerDashboard'));
const DriverDashboard = lazy(() => import('../auth/pages/Driver/DriverDashboard'));
const ManagerDashboard = lazy(() => import('../auth/pages/Manager/ManagerDashboard'));
const SpecialistDashboard = lazy(() => import('../auth/pages/Specialist/SpecialistDashboard'));

function HomeWorkspace() {
  const { account, logout } = useAuth();
  const [params] = useSearchParams();

  if (!account) {
    return <PageLoader label="Đang tải thông tin tài khoản" />;
  }

  if (account.role === 'COORDINATOR') {
    return <Navigate to="/coordinator/trips" replace />;
  }

  if (params.get('view') === 'trips' && ['MANAGER', 'COORDINATOR'].includes(account.role)) {
    return <Navigate to="/dashboard/trips" replace />;
  }

  switch (account.role) {
    case 'ADMIN':
      return <AdminDashboard account={account} logout={logout} />;
    case 'CUSTOMER':
      return <CustomerDashboard account={account} logout={logout} />;
    case 'DRIVER_ESCORT':
      return <DriverDashboard account={account} logout={logout} />;
    case 'MANAGER':
      return <ManagerDashboard account={account} logout={logout} />;
    case 'SPECIALIST':
      return <SpecialistDashboard account={account} logout={logout} />;
    default:
      return (
        <div className="container">
          <div className="header" style={{ display: 'flex', justifyContent: 'space-between', padding: '20px' }}>
            <h2>Trang chủ (Không xác định role)</h2>
            <button className="button" onClick={logout} style={{ padding: '8px 16px' }}>Đăng xuất</button>
          </div>
          <div className="card" style={{ padding: '20px', margin: '20px', border: '1px solid #ccc' }}>
            <p>{account.fullName} · {account.email}</p>
          </div>
        </div>
      );
  }
}

export default function HomePage() {
  return <Suspense fallback={<PageLoader label="Đang tải không gian làm việc" />}><HomeWorkspace /></Suspense>;
}
