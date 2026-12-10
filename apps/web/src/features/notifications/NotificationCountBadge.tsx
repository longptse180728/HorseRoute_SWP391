import { forwardRef, type ReactNode } from 'react';
import { Badge, type BadgeProps } from '../../components/ui';
import './notification-count-badge.css';

type Props = Omit<BadgeProps, 'count' | 'children' | 'color' | 'overflowCount' | 'size' | 'offset' | 'className'> & {
  count: number;
  children: ReactNode;
  className?: string;
};

/** Shared red unread counter used by notification buttons across every role. */
const NotificationCountBadge = forwardRef<HTMLSpanElement, Props>(function NotificationCountBadge(
  { count, children, className, ...badgeProps },
  ref,
) {
  return (
    <Badge
      {...badgeProps}
      ref={ref}
      count={count}
      overflowCount={99}
      size="small"
      color="#dc2626"
      offset={[0, 0]}
      className={['notification-count-badge', className].filter(Boolean).join(' ')}
    >
      {children}
    </Badge>
  );
});

export default NotificationCountBadge;
