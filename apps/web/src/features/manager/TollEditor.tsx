import type { TollLine } from '@my-project/shared';
import { Alert, Button, Input, InputNumber } from '../../components/ui';

const kinds = { EXPRESSWAY: 'Cao tốc', STATION: 'Trạm thu phí', OTHER: 'Khoản khác' };
const countryNames: Record<TollLine['country'], string> = { KH: 'Campuchia', CN: 'Trung Quốc', VN: 'Việt Nam' };
const money = (value: number) => value.toLocaleString('vi-VN') + ' đ';
/** Phí cầu đường của tuyến: hệ thống gợi ý từng đoạn, quản lý sửa số tiền hoặc thêm khoản trước khi gửi khách. */
export default function TollEditor({ lines, vehicles, scanned, manual, busy, onChange, onRescan }: {
  lines: TollLine[]; vehicles: number; scanned: boolean; manual: TollLine['country'][]; busy: boolean; onChange: (lines: TollLine[]) => void; onRescan: () => void;
}) {
  const update = (index: number, change: Partial<TollLine>) => onChange(lines.map((line, i) => i === index ? { ...line, ...change } : line));
  const roads = lines.filter(l => l.kind === 'EXPRESSWAY'), stations = lines.filter(l => l.kind === 'STATION').length;
  const missing = manual.filter(country => !lines.some(line => line.country === country));
  return <section className="mq-toll" aria-label="Phí cầu đường theo tuyến">
    <header><div><h3>Phí cầu đường theo tuyến</h3>
      <small>{roads.length} đoạn cao tốc ({roads.reduce((sum, l) => sum + (l.km ?? 0), 0).toLocaleString('vi-VN')} km), {stations} trạm thu phí. Số tiền tính cho {vehicles} xe.</small></div>
      <b>{money(lines.reduce((sum, l) => sum + l.amount, 0))}</b></header>
    {!scanned && <Alert type="warning" showIcon title="Chưa quét được cầu đường trên tuyến" description="Dịch vụ bản đồ đang lỗi. Bạn có thể quét lại hoặc nhập tay từng khoản." />}
    {missing.map(country => <Alert key={country} type="warning" showIcon title={`Cần nhập tay phí cầu đường ở ${countryNames[country]}`}
      description="Hệ thống chưa có dữ liệu trạm thu phí ở nước này nên số gợi ý chưa tính đoạn đó. Không có phí thì vẫn thêm khoản và để 0 đ."
      action={<Button size="small" onClick={() => onChange([...lines, { kind: 'OTHER', country, name: `Phí đường bộ ${countryNames[country]}`, amount: 0 }])}>Thêm khoản phí</Button>} />)}
    {lines.length > 0 && <div className="mgr-table-wrap"><table><thead><tr><th>Đoạn đường hoặc trạm</th><th>Loại</th><th>Số km</th><th>Số tiền (đ)</th><th aria-label="Thao tác" /></tr></thead>
      <tbody>{lines.map((line, i) => <tr key={i}>
        <td>{line.kind === 'OTHER' ? <Input aria-label={`Tên khoản ${i + 1}`} value={line.name} maxLength={200} placeholder="Ví dụ: Phí qua phà" onChange={e => update(i, { name: e.target.value })} /> : line.name}</td>
        <td>{kinds[line.kind]}{line.country !== 'VN' && ` · ${line.country}`}</td>
        <td>{line.km == null ? '—' : line.km.toLocaleString('vi-VN')}</td>
        <td><InputNumber aria-label={`Phí ${line.name || `khoản ${i + 1}`}`} min={0} max={1000000000} precision={0} value={line.amount} onChange={v => update(i, { amount: v || 0 })} /></td>
        <td><Button type="text" danger size="small" aria-label={`Bỏ ${line.name || `khoản ${i + 1}`}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>Bỏ</Button></td>
      </tr>)}</tbody></table></div>}
    <div className="hr-action-group"><Button size="small" onClick={() => onChange([...lines, { kind: 'OTHER', country: 'VN', name: '', amount: 0 }])}>Thêm khoản</Button>
      <Button size="small" loading={busy} onClick={onRescan}>{scanned ? 'Dùng lại số gợi ý' : 'Quét lại tuyến'}</Button></div>
  </section>;
}
