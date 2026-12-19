import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useConfirmDialog } from '../src/components/ConfirmDialog';
import LogoutDialog from '../src/features/auth/pages/components/LogoutDialog';
import { Button } from '../src/components/ui/Button';
import '../src/styles/index.css';

function Harness() {
  const { ask, dialog } = useConfirmDialog();
  const [result, setResult] = useState('');
  const [logout, setLogout] = useState(false);
  return <main className="workspace">
    <Button onClick={async () => setResult(String(await ask('Bạn có thay đổi chưa lưu.', { confirmLabel: 'Bỏ thay đổi' })))}>Mở xác nhận</Button>
    <Button onClick={async () => setResult(String(await ask('Kiểm tra lại thông tin.', { notice: true })))}>Mở thông báo</Button>
    <Button onClick={() => setLogout(true)}>Mở đăng xuất</Button>
    <p role="status">Kết quả: {result}</p>{dialog}
    {logout && <LogoutDialog hasChanges onCancel={() => setLogout(false)} onConfirm={() => { setResult('logout'); setLogout(false); }} />}
  </main>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Harness /></React.StrictMode>);
