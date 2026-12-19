import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button, Modal, Tooltip, Dropdown } from '../src/components/ui';
import '../src/components/ui/reset.css';
import '../src/styles/index.css';

const modal = new URLSearchParams(location.search).get('modal');
function Harness() {
  return <main style={{ maxWidth: 1000, padding: 24, margin: 'auto', display: 'grid', gap: 24 }}>
    <h1>Nhóm hành động</h1>
    <div className="hr-action-group"><Button>Hủy</Button><Button type="primary" size="large">Tiếp tục: Dịch vụ & bảo hiểm →</Button></div>
    <div className="hr-action-group"><Button danger disabled>Bỏ bản nháp</Button><Button loading>Lưu thông tin</Button><Button type="primary">Gửi đơn chờ duyệt</Button></div>
    <div className="hr-action-group hr-action-group--compact"><Button size="small">Sửa</Button><Tooltip title="Không thể xóa"><Button size="small" disabled danger>Xóa</Button></Tooltip><Dropdown menu={{ items: [] }}><Button size="small">Thao tác khác</Button></Dropdown></div>
    <div className="hr-action-group hr-action-stack"><Button block size="large" type="primary">Thanh toán qua VNPAY</Button><Button block>Thanh toán mô phỏng (thử nghiệm)</Button></div>
    <div className="hr-action-group"><button className="hr-button">Hủy</button><button className="hr-button hr-button--primary">Lưu hiệu chỉnh</button></div>
    <div className="hr-action-group"><Button type="text">Hủy</Button><Button>Lưu chặng và phân công</Button><span className="hr-action-item" title="Hoàn tất điều kiện để gửi duyệt"><Button type="primary" disabled>Gửi duyệt kế hoạch</Button></span></div>
    <div style={{ overflowX: 'auto' }}><table style={{ width: 800, tableLayout: 'fixed' }}><tbody><tr><td style={{ width: 750 }}>Địa điểm</td><td><span className="hr-action-group hr-action-group--compact"><Button size="small">Sửa</Button><Tooltip title="Đang sử dụng"><Button size="small" danger disabled>Xóa</Button></Tooltip></span></td></tr></tbody></table></div>
    {modal && <Modal open title="Xác nhận thao tác" onCancel={() => {}} okText="Bỏ thay đổi và đăng xuất" cancelText="Ở lại"
      footer={modal === 'custom' ? <div className="hr-action-group"><Button>Chọn ảnh khác</Button><Button>Hủy</Button><Button type="primary">Lưu ảnh</Button></div> : undefined}>
      <p>Kiểm tra nhãn dài, trạng thái chờ và nút trong hộp thoại.</p>
    </Modal>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
