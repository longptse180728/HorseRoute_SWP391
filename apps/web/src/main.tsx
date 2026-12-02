import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ORDER_STATUS_LABELS } from '@horseroute/shared';

// Khung tối thiểu của T0-03. FE-01 thay bằng Ant Design, theme token, Router.
function App() {
  return (
    <main style={{ fontFamily: 'system-ui', padding: 24 }}>
      <h1>HorseRoute</h1>
      <p>Khung web đã chạy. Trạng thái đơn đầu tiên: {ORDER_STATUS_LABELS.DRAFT}</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
