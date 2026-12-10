import { Children, createElement, forwardRef, useEffect, useId, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { CaretLeft, CaretRight, CheckCircle, Tray, WarningCircle } from '@phosphor-icons/react';
import { Button } from './Button';
import type { MenuProps } from './overlays';

type BoxProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & { children?: ReactNode; [key: string]: any };
export function Space({ children, direction, wrap, size = 12, align, style, className = '' }: BoxProps) { return <div className={`hr-space ${className}`} style={{ display: 'flex', flexDirection: direction === 'vertical' ? 'column' : 'row', flexWrap: wrap ? 'wrap' : undefined, alignItems: align || 'center', gap: typeof size === 'number' ? size : 12, ...style }}>{children}</div>; }
export function Spin({ spinning = true, children, tip, className = '', style }: BoxProps & { spinning?: boolean }) { return <div className={`hr-spin-container ${className}`} aria-busy={spinning} style={style}>{children}{spinning && <div className={children ? 'hr-spin-overlay' : 'hr-spin'} role="status"><span className="hr-spinner" /><span>{tip || 'Đang tải…'}</span></div>}</div>; }
function EmptyView({ description = 'Chưa có dữ liệu', children, className = '' }: BoxProps & { description?: ReactNode }) { return <div className={`hr-empty ${className}`}><Tray size={32} aria-hidden="true" /><p>{description}</p>{children}</div>; }
export const Empty = Object.assign(EmptyView, { PRESENTED_IMAGE_SIMPLE: 'simple' });
export function Tag({ children, color = 'default', className = '', style, ...rest }: BoxProps & { color?: string }) {
  const tone = ['success', 'green', 'cyan'].includes(color) ? 'success' : ['error', 'red', 'volcano'].includes(color) ? 'error' : ['warning', 'gold', 'orange'].includes(color) ? 'warning' : ['processing', 'blue', 'geekblue', 'purple'].includes(color) ? 'info' : 'default';
  return <span className={`hr-tag hr-tag-${tone} ${className}`} style={style}>{children}</span>;
}
export function Result({ status, title, subTitle, extra, icon, children }: BoxProps) { const Icon = status === 'success' ? CheckCircle : WarningCircle; return <div className={`hr-result hr-result-${status || 'info'}`}>{icon || <Icon size={48} aria-hidden="true" />}<h2>{title}</h2>{subTitle && <p>{subTitle}</p>}{children}<div className="hr-result-extra">{extra}</div></div>; }
function SkeletonView({ active, title = true, paragraph = { rows: 3 }, children, loading = true, style, className = '' }: BoxProps) { if (!loading) return <>{children}</>; return <div className={`hr-skeleton-group ${className}`} role="status" aria-label="Đang tải" style={style}>{title && <span className="hr-skeleton hr-skeleton-title" />}{paragraph && Array.from({ length: typeof paragraph === 'object' ? paragraph.rows || 3 : 3 }, (_, i) => <span className="hr-skeleton" key={i} />)}</div>; }
export const Skeleton = Object.assign(SkeletonView, { Button: SkeletonView, Input: SkeletonView, Avatar: SkeletonView });
export function Progress({ percent = 0, showInfo = true, strokeColor, size, status }: BoxProps) { return <div className="hr-progress"><progress max={100} value={percent} aria-label="Tiến độ" style={{ accentColor: typeof strokeColor === 'string' ? strokeColor : undefined }} />{showInfo && <span>{Math.round(percent)}%</span>}</div>; }
function CardView({ children, title, extra, styles, className = '', style, loading, cover, ...rest }: BoxProps) { return <section className={`hr-card ${className}`} style={style}>{cover}{(title || extra) && <header className="hr-card-head"><h3>{title}</h3>{extra}</header>}<div className="hr-card-body" style={styles?.body}>{loading ? <Skeleton /> : children}</div></section>; }
export const Card = Object.assign(CardView, { Meta: ({ title, description }: BoxProps) => <div><strong>{title}</strong><p>{description}</p></div> });

type TabItem = { key: string; label: ReactNode; children?: ReactNode; disabled?: boolean };
export function Tabs({ items = [], activeKey, defaultActiveKey, onChange, className = '' }: { items?: TabItem[]; activeKey?: string; defaultActiveKey?: string; onChange?: (key: string) => void; className?: string; destroyOnHidden?: boolean; size?: string }) {
  const [local, setLocal] = useState(defaultActiveKey || items[0]?.key);
  const selected = activeKey === undefined ? local : activeKey;
  const id = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  return <div className={`hr-tabs ${className}`}><div className="hr-tabs-nav" role="tablist">{items.map((item, index) => <button key={item.key} ref={node => { tabRefs.current[index] = node; }} id={`${id}-tab-${item.key}`} type="button" role="tab" disabled={item.disabled} aria-selected={selected === item.key} aria-controls={`${id}-panel-${item.key}`} tabIndex={selected === item.key ? 0 : -1} className={`hr-tabs-tab${selected === item.key ? ' hr-tabs-tab-active' : ''}`} onClick={() => { setLocal(item.key); onChange?.(item.key); }} onKeyDown={event => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); const available = items.map((tab, i) => tab.disabled ? -1 : i).filter(i => i >= 0); const current = available.indexOf(index);
    const next = event.key === 'Home' ? available[0] : event.key === 'End' ? available[available.length - 1] : available[(current + (event.key === 'ArrowRight' ? 1 : available.length - 1)) % available.length];
    tabRefs.current[next]?.focus(); setLocal(items[next].key); onChange?.(items[next].key);
  }}>{item.label}</button>)}</div>{items.filter(item => item.key === selected).map(item => <div key={item.key} id={`${id}-panel-${item.key}`} role="tabpanel" aria-labelledby={`${id}-tab-${item.key}`} className="hr-tabs-content">{item.children}</div>)}</div>;
}
export function Segmented<V extends string | number = any>({ options, value, defaultValue, onChange, className = '', block, ...props }: { options: (V | { value: V; label: ReactNode; icon?: ReactNode; disabled?: boolean })[]; value?: V; defaultValue?: V; onChange?: (value: V) => void; className?: string; block?: boolean; size?: string; 'aria-label'?: string }) {
  const list = options.map(o => typeof o === 'object' ? o : { value: o, label: o });
  const [local, setLocal] = useState(defaultValue ?? list[0]?.value);
  const current = value === undefined ? local : value;
  return <div role="group" aria-label={props['aria-label']} className={`hr-segmented ${className}`} style={block ? { display: 'flex' } : undefined}>{list.map(option => <button key={String(option.value)} type="button" aria-pressed={current === option.value} disabled={option.disabled} className={`hr-segmented-item${current === option.value ? ' hr-segmented-item-selected' : ''}`} onClick={() => { setLocal(option.value); onChange?.(option.value); }}>{option.icon}{option.label}</button>)}</div>;
}

export type PaginationProps = { current?: number; defaultCurrent?: number; pageSize?: number; total?: number; onChange?: (page: number, pageSize: number) => void; hideOnSinglePage?: boolean; showSizeChanger?: boolean; pageSizeOptions?: number[]; locale?: { items_per_page?: string }; showTotal?: (total: number, range: [number, number]) => ReactNode; size?: string; className?: string; style?: CSSProperties; simple?: boolean; disabled?: boolean };
export function Pagination({ current, defaultCurrent = 1, pageSize = 10, total = 0, onChange, hideOnSinglePage, showTotal, className = '', style, disabled, showSizeChanger, pageSizeOptions = [10, 20, 50], locale }: PaginationProps) {
  const [local, setLocal] = useState(defaultCurrent);
  const pages = Math.max(1, Math.ceil(total / pageSize)), page = current ?? local;
  if (hideOnSinglePage && pages <= 1) return null;
  const jump = (next: number) => { if (disabled || next < 1 || next > pages) return; setLocal(next); onChange?.(next, pageSize); };
  const visible = Array.from(new Set([1, page - 1, page, page + 1, pages])).filter(p => p >= 1 && p <= pages).sort((a, b) => a - b);
  return <nav className={`hr-pagination ${className}`} aria-label="Phân trang" style={style}>{showTotal && <span className="hr-pagination-total-text">{showTotal(total, [Math.min(total, (page - 1) * pageSize + 1), Math.min(total, page * pageSize)])}</span>}
    <button type="button" aria-label="Trang trước" disabled={disabled || page <= 1} onClick={() => jump(page - 1)}><CaretLeft size={16} /></button>
    {visible.map((p, i) => <span key={p}>{i > 0 && p - visible[i - 1] > 1 && <span className="hr-pagination-gap">…</span>}<button type="button" className={`hr-pagination-item hr-pagination-item-${p}${page === p ? ' hr-pagination-item-active' : ''}`} aria-label={`Trang ${p}`} aria-current={page === p ? 'page' : undefined} disabled={disabled} onClick={() => jump(p)}>{p}</button></span>)}
    {showSizeChanger && <select className="hr-pagination-size" aria-label="Số dòng mỗi trang" value={pageSize} onChange={e => { setLocal(1); onChange?.(1, Number(e.target.value)); }}>{pageSizeOptions.map(size => <option value={size} key={size}>{size} {locale?.items_per_page || '/ trang'}</option>)}</select>}
    <button type="button" aria-label="Trang sau" disabled={disabled || page >= pages} onClick={() => jump(page + 1)}><CaretRight size={16} /></button>
  </nav>;
}
export type TableColumn<T> = { title?: ReactNode; dataIndex?: keyof T | string | string[]; key?: string; width?: number | string; align?: 'left' | 'right' | 'center'; render?: (value: any, record: T, index: number) => ReactNode; ellipsis?: boolean | { showTitle?: boolean }; className?: string; sorter?: ((a: T, b: T) => number) | boolean; defaultSortOrder?: string };
export type TableColumnsType<T> = TableColumn<T>[];
export function Table<T extends object>({ columns, dataSource = [], rowKey = 'id' as keyof T, loading, pagination = {}, locale, scroll, size, onRow, rowClassName }: {
  columns: TableColumnsType<T>; dataSource?: T[]; rowKey?: keyof T | ((row: T) => string); loading?: boolean; pagination?: false | PaginationProps;
  locale?: { emptyText?: ReactNode }; scroll?: { x?: number | string; y?: number | string }; size?: string; onRow?: (record: T) => HTMLAttributes<HTMLTableRowElement>; rowClassName?: string | ((row: T, index: number) => string);
}) {
  const [page, setPage] = useState(1), [sort, setSort] = useState<{ key: number; direction: number } | null>(null);
  const paging = pagination === false ? null : pagination;
  const pageSize = paging?.pageSize || 10, current = paging?.current || page;
  const sorted = sort && typeof columns[sort.key]?.sorter === 'function' ? [...dataSource].sort((a, b) => (columns[sort.key].sorter as (a: T, b: T) => number)(a, b) * sort.direction) : dataSource;
  const rows = paging && dataSource.length > pageSize ? sorted.slice((current - 1) * pageSize, current * pageSize) : sorted;
  return <div className="hr-table-wrapper"><Spin spinning={!!loading}><div className="hr-table-container" style={{ overflow: 'auto', maxHeight: scroll?.y }}><table className="hr-table" style={{ minWidth: typeof scroll?.x === 'number' ? scroll.x : undefined }}>
    <thead className="hr-table-thead"><tr>{columns.map((column, index) => <th key={column.key || index} scope="col" style={{ width: column.width, textAlign: column.align }} aria-sort={sort?.key === index ? sort.direction === 1 ? 'ascending' : 'descending' : undefined}>{column.sorter ? <button type="button" className="hr-table-sort" onClick={() => setSort({ key: index, direction: sort?.key === index ? -sort.direction : 1 })}>{column.title}<span aria-hidden="true">↕</span></button> : column.title}</th>)}</tr></thead>
    <tbody className="hr-table-tbody">{rows.map((row, index) => <tr {...onRow?.(row)} className={typeof rowClassName === 'function' ? rowClassName(row, index) : rowClassName} key={typeof rowKey === 'function' ? rowKey(row) : String(row[rowKey] ?? index)}>{columns.map((column, col) => {
      const value = Array.isArray(column.dataIndex) ? column.dataIndex.reduce((value: any, key) => value?.[key], row) : column.dataIndex ? (row as any)[column.dataIndex] : undefined;
      return <td key={column.key || col} className={column.className} style={{ textAlign: column.align }}>{column.render ? column.render(value, row, index) : value as ReactNode}</td>;
    })}</tr>)}{!rows.length && <tr><td colSpan={columns.length}><Empty description={locale?.emptyText ?? (loading ? 'Đang tải…' : 'Chưa có dữ liệu')} /></td></tr>}</tbody>
  </table></div></Spin>{paging && <Pagination {...paging} current={current} total={paging.total ?? dataSource.length} onChange={(next, limit) => { setPage(next); paging.onChange?.(next, limit); }} />}</div>;
}

export type BadgeProps = { count?: ReactNode; children?: ReactNode; overflowCount?: number; showZero?: boolean; dot?: boolean; color?: string; size?: string; offset?: number[]; className?: string; style?: CSSProperties; title?: string; status?: string };
export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge({ count, children, overflowCount = 99, showZero, dot, color, className = '', style, title }, ref) { const visible = dot || showZero || !!count; return <span ref={ref} className={`hr-badge ${className}`} style={style}>{children}{visible && <sup className={dot ? 'hr-badge-dot' : 'hr-badge-count'} style={{ background: color }} title={title || String(count)}>{dot ? null : typeof count === 'number' && count > overflowCount ? `${overflowCount}+` : count}</sup>}</span>; });
export function Avatar({ size = 40, children, src, icon, style, className = '' }: BoxProps) { return <span className={`hr-avatar ${className}`} style={{ width: size, height: size, ...style }}>{src ? <img src={src} alt="Ảnh đại diện" /> : children || icon}</span>; }

const Title = ({ level = 2, children, className = '', style }: BoxProps & { level?: 1 | 2 | 3 | 4 | 5 }) => createElement(`h${level}`, { className: `hr-typography ${className}`, style }, children);
const Text = ({ children, type, strong, className = '', style }: BoxProps) => <span className={`hr-typography${type === 'secondary' ? ' is-secondary' : ''} ${className}`} style={{ fontWeight: strong ? 600 : undefined, ...style }}>{children}</span>;
const Paragraph = ({ children, className = '', style }: BoxProps) => <p className={`hr-typography ${className}`} style={style}>{children}</p>;
export const Typography = { Title, Text, Paragraph };
const DescriptionItem = ({ children }: BoxProps) => <>{children}</>;
function DescriptionList({ children, styles }: BoxProps) { return <dl className="hr-descriptions">{Children.map(children, child => child && typeof child === 'object' && 'props' in child ? <div className="hr-descriptions-row"><dt style={styles?.label}>{(child.props as any).label}</dt><dd>{(child.props as any).children}</dd></div> : null)}</dl>; }
export const Descriptions = Object.assign(DescriptionList, { Item: DescriptionItem });
export function Row({ children, gutter, style }: BoxProps) { return <div className="hr-row" style={{ gap: Array.isArray(gutter) ? gutter[0] : gutter || 18, ...style }}>{children}</div>; }
export function Col({ children, xs = 24, lg, style }: BoxProps) { return <div className="hr-col" style={{ '--hr-col': lg || xs, ...style } as CSSProperties}>{children}</div>; }
const LayoutRoot = ({ children, className = '', style }: BoxProps) => <div className={`hr-layout ${className}`} style={style}>{children}</div>;
const Sider = ({ children, width = 260, collapsedWidth = 80, collapsed, className = '', style }: BoxProps) => <aside className={`hr-layout-sider${collapsed ? ' hr-layout-sider-collapsed' : ''} ${className}`} style={{ width: collapsed ? collapsedWidth : width, flex: '0 0 auto', ...style }}>{children}</aside>;
export const Layout = Object.assign(LayoutRoot, { Sider, Header: ({ children, className = '', style }: BoxProps) => <header className={`hr-layout-header ${className}`} style={style}>{children}</header>, Content: ({ children, className = '', style }: BoxProps) => <main className={`hr-layout-content ${className}`} style={style}>{children}</main> });
export function Menu({ items, selectedKeys = [], onClick, inlineCollapsed, className = '' }: MenuProps) { return <nav className={`hr-menu ${className}`} aria-label="Điều hướng">{items?.map(item => item && <button key={item.key} type="button" className={`hr-menu-item${selectedKeys.includes(item.key) ? ' hr-menu-item-selected' : ''}`} aria-current={selectedKeys.includes(item.key) ? 'page' : undefined} aria-label={inlineCollapsed && typeof item.label === 'string' ? item.label : undefined} disabled={item.disabled} onClick={() => onClick?.({ key: item.key })}>{item.icon}{!inlineCollapsed && <span className="hr-menu-title-content">{item.label}</span>}</button>)}</nav>; }
function useBreakpoint() {
  const queries = { xs: '(max-width: 575px)', sm: '(min-width: 576px)', md: '(min-width: 768px)', lg: '(min-width: 992px)', xl: '(min-width: 1200px)', xxl: '(min-width: 1600px)' };
  const read = () => Object.fromEntries(Object.entries(queries).map(([key, query]) => [key, typeof window !== 'undefined' && window.matchMedia(query).matches]));
  const [value, setValue] = useState(read);
  useEffect(() => { const matches = Object.values(queries).map(query => window.matchMedia(query)), update = () => setValue(read()); matches.forEach(match => match.addEventListener('change', update)); return () => matches.forEach(match => match.removeEventListener('change', update)); }, []);
  return value;
}
export const Grid = { useBreakpoint };
function ListRoot<T>({ children, dataSource = [], renderItem, loading, locale, className = '' }: { children?: ReactNode; dataSource?: T[]; renderItem?: (item: T, index: number) => ReactNode; loading?: boolean; locale?: { emptyText?: ReactNode }; className?: string }) { return <Spin spinning={!!loading}><ul className={`hr-list ${className}`}>{children || (dataSource.length ? dataSource.map((item, index) => <li className="hr-list-entry" key={index}>{renderItem?.(item, index)}</li>) : <li>{locale?.emptyText ?? <Empty />}</li>)}</ul></Spin>; }
export const List = Object.assign(ListRoot, { Item: ({ children, ...props }: HTMLAttributes<HTMLDivElement>) => <div {...props} className={`hr-list-item ${props.className || ''}`}>{children}</div> });
