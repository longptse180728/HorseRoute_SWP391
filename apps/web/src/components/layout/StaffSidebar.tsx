import type { ReactNode } from 'react';
import type { IUser } from '@my-project/shared';
import AccountProfile from '../AccountProfile';
import BrandLogo from '../BrandLogo';
import { LogoutIcon } from '../ui/icons';
import './staff-sidebar.css';

export type StaffSidebarItem = {
  id: string;
  label: ReactNode;
  icon: ReactNode;
  count?: ReactNode;
  ariaLabel?: string;
};

type StaffSidebarProps = {
  account?: IUser | null;
  roleLabel: string;
  activeItem: string;
  items: StaffSidebarItem[];
  onHome: () => void;
  onSelect: (id: string) => void;
  onLogout?: () => void;
  collapsed?: boolean;
  toggle?: ReactNode;
};

export default function StaffSidebar({
  account,
  roleLabel,
  activeItem,
  items,
  onHome,
  onSelect,
  onLogout,
  collapsed = false,
  toggle,
}: StaffSidebarProps) {
  return (
    <div className={`staff-sidebar${collapsed ? ' is-collapsed' : ''}`}>
      <div className="staff-sidebar-top">
        <button className="staff-sidebar-brand" type="button" onClick={onHome} aria-label="HorseRoute">
          <span className="staff-sidebar-mark"><BrandLogo size={32} /></span>
          {!collapsed && <span className="staff-sidebar-wordmark">HorseRoute</span>}
        </button>
        {toggle && <div className="staff-sidebar-toggle">{toggle}</div>}
      </div>

      {!collapsed && <div className="staff-sidebar-role"><span aria-hidden="true" />{roleLabel}</div>}
      {!collapsed && <div className="staff-sidebar-section">ĐIỀU HƯỚNG</div>}

      <nav className="staff-sidebar-nav" aria-label={`Điều hướng ${roleLabel.toLowerCase()}`}>
        {items.map(item => (
          <button
            key={item.id}
            type="button"
            className={activeItem === item.id ? 'is-active' : undefined}
            aria-current={activeItem === item.id ? 'page' : undefined}
            aria-label={collapsed ? item.ariaLabel ?? (typeof item.label === 'string' ? item.label : item.id) : undefined}
            title={collapsed ? item.ariaLabel ?? (typeof item.label === 'string' ? item.label : item.id) : undefined}
            onClick={() => onSelect(item.id)}
          >
            <span className="staff-sidebar-icon" aria-hidden="true">{item.icon}</span>
            {!collapsed && <span className="staff-sidebar-label">{item.label}</span>}
            {!collapsed && item.count != null && <span className="staff-sidebar-count">{item.count}</span>}
          </button>
        ))}
      </nav>

      {account && (
        <div className="staff-sidebar-account">
          <AccountProfile account={account} roleName={roleLabel} compact={collapsed}>
            {onLogout && (
              <button className="staff-sidebar-logout" type="button" aria-label="Đăng xuất" title="Đăng xuất" onClick={onLogout}>
                <LogoutIcon />
              </button>
            )}
          </AccountProfile>
        </div>
      )}
    </div>
  );
}
