import { calculateEstimate, type PricingConfig } from '@my-project/shared';
import { Alert, Button } from '../../components/ui';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/axios';
import { useAuth } from '../auth/hooks/useAuth';
import PublicSymbols from './PublicSymbols';
import LandingMarkup from './LandingMarkup';
import { initializeLanding } from './landing-v7.behavior';
import { onPricingPublished } from '../pricing/pricing-sync';
import { setPublicTrackingHandoff } from '../public-tracking/public-tracking-handoff';
import './landing-page.css';
import './customer-landing.css';

export default function LandingPage({embedded=false}:{embedded?:boolean}) {
  const root = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { account } = useAuth();
  const [priceBook,setPriceBook]=useState<{id:string;title:string;config:PricingConfig}|null>(null);
  const [pricingError,setPricingError]=useState('');
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let active=true,request=0;const controller=new AbortController();
    async function load(){const current=++request;try{const {data}=await api.get('/pricing/current',{signal:controller.signal});if(active&&current===request){setPriceBook(previous=>previous?.id===data.id?previous:data);setPricingError('');}}catch{if(active&&current===request)setPricingError('Chưa tải được bảng giá từ máy chủ. Vui lòng thử lại.');}}
    void load();const timer=window.setInterval(()=>void load(),60000);window.addEventListener('focus',load);
    const unsubscribe=onPricingPublished(()=>void load());
    return()=>{active=false;controller.abort();clearInterval(timer);window.removeEventListener('focus',load);unsubscribe();};
  },[reload]);
  useEffect(() => {
    if (!root.current) return;
    return initializeLanding(root.current, path => navigate(account && path === '/login' ? (embedded ? '/dashboard?view=booking' : '/dashboard') : path), async (code, phone) => {
      const pair = setPublicTrackingHandoff(code, phone);
      if (!pair) return { message: 'Vui lòng nhập mã vận đơn hợp lệ và đúng 4 chữ số cuối SĐT người nhận.', step: 0 };
      navigate('/tracking');
      return { message: 'Đang chuyển tới trang tra cứu…', step: 0 };
    },priceBook,input=>calculateEstimate(priceBook!.config,input,priceBook!.id));
  }, [account, navigate,priceBook,embedded]);
  return <div ref={root} className={embedded?'v7-public customer-landing':'v7-public'} data-theme={embedded?'light':undefined}><PublicSymbols />{pricingError&&<Alert type="warning" title={pricingError} action={<Button onClick={()=>setReload(n=>n+1)}>Thử lại</Button>}/>}<LandingMarkup />{!embedded&&<button type="button" className="totop on" aria-label="Lên đầu trang" onClick={() => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth' })}><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>}</div>;
}
