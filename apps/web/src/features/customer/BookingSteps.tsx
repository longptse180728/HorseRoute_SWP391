import './booking-steps.css';

const domestic = ['Chuyến đi', 'Chọn ngựa', 'Dịch vụ & bảo hiểm', 'Xác nhận & gửi'];
/** F-13: chuyến quốc tế thêm bước nộp giấy tờ thông quan sau khi chọn ngựa. */
const international = ['Chuyến đi', 'Chọn ngựa', 'Giấy tờ thông quan', 'Dịch vụ & bảo hiểm', 'Xác nhận & gửi'];

export default function BookingSteps({ current, onBack, withClearance = false }: { current: number; onBack: (step: number) => void; withClearance?: boolean }) {
  const steps = withClearance ? international : domestic;
  return <nav className="booking-progress" aria-label="Các bước đặt chuyến">
    <ol style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>{steps.map((label, index) => <li key={label} className={index === current ? 'is-current' : index < current ? 'is-complete' : ''} aria-current={index === current ? 'step' : undefined}>
      <button type="button" disabled={index >= current} onClick={() => onBack(index)}>
        <span className="booking-progress-number">{index + 1}</span>
        <span>{label}</span>
      </button>
    </li>)}</ol>
  </nav>;
}
