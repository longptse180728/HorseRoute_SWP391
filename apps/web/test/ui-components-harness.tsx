import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import dayjs from 'dayjs';
import { Button, Select, Input, InputNumber, Form, DatePicker, Table, Tabs, Drawer, FeedbackProvider, notification, Modal } from '../src/components/ui';
import '../src/components/ui/reset.css';
import '../src/styles/index.css';

function Harness() {
  const [choice, setChoice] = useState<string | undefined>(), [many, setMany] = useState<string[]>([]);
  const [form] = Form.useForm<{ name: string; capacity: number; kind: string }>();
  const [saved, setSaved] = useState(''), [drawer, setDrawer] = useState(false), [dismissed, setDismissed] = useState(0);
  const [api, holder] = notification.useNotification();
  const [date, setDate] = useState<dayjs.Dayjs | null>(dayjs('2026-12-10'));
  const options = [{ value: 'A', label: 'Hà Nội' }, { value: 'B', label: 'Đà Nẵng', disabled: true }, { value: 'C', label: 'Hồ Chí Minh' }];
  return <main style={{ maxWidth: 900, margin: 'auto', padding: 24 }}>
    {holder}<h1>Bộ giao diện HorseRoute</h1>
    <div className="hr-form-stack">
      <label htmlFor="single">Điểm đến</label><Select id="single" showSearch allowClear value={choice} options={options} onChange={setChoice} />
      <Select aria-label="Nhiều điểm" mode="multiple" value={many} options={options} onChange={setMany} allowClear />
      <output aria-label="Lựa chọn">{choice || 'Trống'} / {many.join(',')}</output>
      <Form form={form} onFinish={values => setSaved(JSON.stringify(values))}>
        <Form.Item name="name" label="Tên phương tiện" rules={[{ required: true, whitespace: true, message: 'Nhập tên phương tiện.' }]}><Input /></Form.Item>
        <Form.Item name="kind" label="Hạng xe" rules={[{ required: true }]}><Select options={[{ value: 'LIGHT', label: 'Xe nhẹ' }, { value: 'HEAVY', label: 'Xe nặng' }]} /></Form.Item>
        <Form.Item name="capacity" label="Sức chứa" rules={[{ required: true }, ({ getFieldValue }) => ({ validator: async (_, value) => { if (value !== (getFieldValue('kind') === 'LIGHT' ? 2 : 9)) throw new Error('Sức chứa chưa đúng hạng xe.'); } })]}><InputNumber min={1} max={9} /></Form.Item>
        <Button variant="primary" htmlType="submit">Lưu phương tiện</Button>
      </Form>
      <Button onClick={() => form.resetFields()}>Xóa biểu mẫu</Button><output aria-label="Đã lưu">{saved}</output>
      <DatePicker aria-label="Ngày đón" value={date} minDate={dayjs('2026-12-10')} maxDate={dayjs('2026-12-20')} onChange={setDate} />
      <output aria-label="Ngày đã chọn">{date?.format('YYYY-MM-DD')}</output>
      <Table rowKey="id" dataSource={[{ id: '1', name: 'Xe A' }, { id: '2', name: 'Xe B' }, { id: '3', name: 'Xe C' }]}
        columns={[{ title: 'Tên xe', dataIndex: 'name', sorter: (a, b) => a.name.localeCompare(b.name) }]} pagination={{ pageSize: 2 }} />
      <Tabs items={[{ key: 'first', label: 'Tổng quan', children: 'Nội dung tổng quan' }, { key: 'next', label: 'Chi tiết', children: 'Nội dung chi tiết' }]} />
      <Button onClick={() => setDrawer(true)}>Mở bảng bên</Button>
      <Drawer open={drawer} size={520} title="Chi tiết phương tiện" onClose={() => setDrawer(false)} extra={<Button onClick={() => setSaved('refreshed')}>Làm mới chi tiết</Button>}><Input aria-label="Ghi chú" /><Button onClick={() => setDrawer(false)}>Hoàn tất</Button></Drawer>
      <Button onClick={() => api.open({ key: 'notice', title: 'Cảnh báo thử nghiệm', duration: 0, onClose: () => setDismissed(n => n + 1) })}>Hiện thông báo</Button>
      <Button onClick={() => api.destroy('notice')}>Ẩn tự động</Button><output aria-label="Đóng thủ công">{dismissed}</output>
      <Button onClick={() => Modal.confirm({ title: 'Xác nhận thử lại', content: 'Yêu cầu chưa thể hoàn tất.', onOk: () => { throw new Error('Máy chủ chưa sẵn sàng.'); } })}>Thử xác nhận lỗi</Button>
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><FeedbackProvider><Harness /></FeedbackProvider></React.StrictMode>);
