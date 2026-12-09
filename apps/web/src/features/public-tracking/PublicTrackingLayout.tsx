import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from '../../components/BrandLogo';
import PublicSymbols from '../home/PublicSymbols';
import type { JourneyLanguage } from '../journey/journey.types';
import { text } from './public-copy';
import '../home/landing-page.css';
import './public-tracking.css';

/** Reuses Landing chrome classes/artwork without changing Landing markup or its legacy behavior. */
export default function PublicTrackingLayout({ language, theme, setLanguage, toggleTheme, children }: {
  language: JourneyLanguage; theme: 'light' | 'dark'; setLanguage: (value: JourneyLanguage) => void;
  toggleTheme: () => void; children: ReactNode;
}) {
  const t = (vi: string, en: string) => text(language, vi, en);
  return <div className={'v7-public tracking-page' + (theme === 'dark' ? ' dk' : '')} data-theme={theme} lang={language}>
    <PublicSymbols />
    <header><div className="wrap hb"><Link className="logo" to="/"><BrandLogo />HorseRoute</Link>
      <nav className="pt-nav" aria-label={t('Điều hướng', 'Navigation')}>
        <a href="/#mang-luoi">{t('Mạng lưới', 'Network')}</a><a href="/#dich-vu">{t('Dịch vụ', 'Services')}</a>
        <div className="tools"><div className="ctl"><div className="lg2" role="radiogroup" aria-label={t('Ngôn ngữ', 'Language')}>
          {(['vi', 'en'] as const).map(value => <button type="button" role="radio" aria-checked={language === value} key={value} onClick={() => setLanguage(value)}>{value.toUpperCase()}</button>)}
        </div><span className="dv" /><button type="button" className="tg" onClick={toggleTheme} aria-label={t('Đổi giao diện sáng tối', 'Toggle light or dark theme')}>
          <span className="tk"><svg className="i-s"><use href="#i-sun" /></svg><svg className="i-m"><use href="#i-moon" /></svg></span>
        </button></div></div>
        <Link className="btn line sm" to="/login">{t('Đăng nhập', 'Sign in')}</Link>
      </nav></div></header>
    {children}
    <footer><div className="wrap"><div className="fg"><div><Link className="logo" to="/" style={{ color: '#fff' }}><BrandLogo />HorseRoute</Link>
      <p>{t('Vận chuyển ngựa đua đường bộ trong Việt Nam và giữa Việt Nam với Trung Quốc, Campuchia.', 'Horse transport within Vietnam and between Vietnam, China and Cambodia.')}</p></div>
      <div><h4>{t('Tra cứu', 'Tracking')}</h4><Link to="/tracking">{t('Tra cứu vận đơn', 'Track a shipment')}</Link><a href="/#tra-cuu">{t('Bảng giá', 'Pricing')}</a></div>
      <div><h4>{t('Khách hàng', 'Customers')}</h4><Link to="/login">{t('Đăng nhập', 'Sign in')}</Link><Link to="/register">{t('Đăng ký', 'Register')}</Link></div>
    </div><div className="cp">© 2026 HorseRoute</div></div></footer>
  </div>;
}
