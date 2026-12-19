import type { WorkspaceProps } from '../workspace.types';
import AdminWorkspace from '../../../admin/AdminWorkspace';

export default function AdminDashboard(props: WorkspaceProps) {
  return <AdminWorkspace {...props} />;
}
