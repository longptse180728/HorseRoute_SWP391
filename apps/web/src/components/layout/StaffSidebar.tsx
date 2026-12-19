import { useEffect, useState, type ReactNode } from 'react';
import type { IUser } from '@my-project/shared';
import AccountProfile from '../AccountProfile';
import BrandLogo from '../BrandLogo';
import { Button, Tooltip } from '../ui';
import { LogoutIcon, MenuFoldIcon, MenuUnfoldIcon } from '../ui/icons';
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
  collapsible?: boolean;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
};

export default function StaffSidebar({
  account,
  roleLabel,
  activeItem,
  items,
  onHome,
  onSelect,
  onLogout,
  collapsible = false,
  collapsed,
  onCollapsedChange,
}: StaffSidebarProps) {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const isControlled = collapsed !== undefined;
  const isCollapsed = collapsed ?? internalCollapsed;

  useEffect(() => {
    if (!collapsible || isControlled) return;
    const desktop = window.matchMedia('(min-width: 901px)');
    const resetOnMobile = () => { if (!desktop.matches) setInternalCollapsed(false); };
    resetOnMobile();
    desktop.addEventListener('change', resetOnMobile);
    return () => desktop.removeEventListener('change', resetOnMobile);
  }, [collapsible, isControlled]);

  const toggleCollapsed = () => {
    const next = !isCollapsed;
    if (onCollapsedChange) onCollapsedChange(next);
    else setInternalCollapsed(next);
  };

  return (
    <div className={`staff-sidebar${isCollapsed ? ' is-collapsed' : ''}`}>
      <div className="staff-sidebar-top">
        <button className="staff-sidebar-brand" type="button" onClick={onHome} aria-label="HorseRoute">
          <span className="staff-sidebar-mark"><BrandLogo size={32} /></span>
          {!isCollapsed && <span className="staff-sidebar-wordmark">HorseRoute</span>}
        </button>
        {collapsible && <div className="staff-sidebar-toggle">
          <Tooltip title={isCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'} placement="right">
            <Button
              type="text"
              className={`staff-sidebar-collapse-button${isCollapsed ? ' is-collapsed' : ''}`}
              icon={isCollapsed ? <MenuUnfoldIcon /> : <MenuFoldIcon />}
              onClick={toggleCollapsed}
              aria-label={isCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            />
          </Tooltip>
        </div>}
      </div>

      {!isCollapsed && <div className="staff-sidebar-role"><span aria-hidden="true" />{roleLabel}</div>}
      {!isCollapsed && <div className="staff-sidebar-section">ĐIỀU HƯỚNG</div>}

      <nav className="staff-sidebar-nav" aria-label={`Điều hướng ${roleLabel.toLowerCase()}`}>
        {items.map(item => (
          <button
            key={item.id}
            type="button"
            className={activeItem === item.id ? 'is-active' : undefined}
            aria-current={activeItem === item.id ? 'page' : undefined}
            aria-label={isCollapsed ? item.ariaLabel ?? (typeof item.label === 'string' ? item.label : item.id) : undefined}
            title={isCollapsed ? item.ariaLabel ?? (typeof item.label === 'string' ? item.label : item.id) : undefined}
            onClick={() => onSelect(item.id)}
          >
            <span className="staff-sidebar-icon" aria-hidden="true">{item.icon}</span>
            {!isCollapsed && <span className="staff-sidebar-label">{item.label}</span>}
            {!isCollapsed && item.count != null && <span className="staff-sidebar-count">{item.count}</span>}
          </button>
        ))}
      </nav>

      {account && (
        <div className="staff-sidebar-account">
          <AccountProfile account={account} roleName={roleLabel} compact={isCollapsed}>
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
