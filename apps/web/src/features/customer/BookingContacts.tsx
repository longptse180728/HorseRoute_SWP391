import { useFeedback } from '../../components/useFeedback';
import { DateInput } from '../../components/DateInput';
import ValidatedField from '../../components/ValidatedField';
import { Button, Select } from '../../components/ui';
import { useState } from 'react';
import { vietnamToday } from '@my-project/shared';
import { PICKUP_TIMEZONE_NOTE } from '../orders/pickup-schedule.ui';
import { api } from '../../lib/axios';
import { SwapIcon, CalendarIcon, EnvironmentIcon, HomeIcon, UserIcon } from '../../components/ui/icons';
import type { ReactNode } from 'react';
import './booking-contacts.css';
import vietnamLocations from '../../../../../packages/shared/src/data/vietnam-locations.json';
import chinaLocations from '../../../../../packages/shared/src/data/china-locations.json';
import cambodiaLocations from '../../../../../packages/shared/src/data/cambodia-locations.json';
import CountryFlag from './CountryFlag';
const locations:Record<string,{name:string;wards:string[]}[]>={VN:vietnamLocations,CN:chinaLocations,KH:cambodiaLocations};

const nativePart=(name:string)=>name.split(' / ').map(part=>part.split(' · ').pop()).join(' / ');
/** Tên khu vực trong danh mục. Đơn cũ chỉ lưu chữ Hán ("鼎湖区") vẫn khớp với "Đỉnh Hồ · 鼎湖区". */
const findWard=(wards:string[]|undefined,saved:string)=>!saved||!wards?'':wards.includes(saved)?saved:wards.find(ward=>nativePart(ward)===nativePart(saved))||'';

export type BookingContact = {name:string;phone:string;address:string;city:string;ward:string;identityNumber:string;country:string};
type Props = {
  date:string;onDate:(date:string)=>void;sender:BookingContact;recipient:BookingContact;
  onContact:(key:'sender'|'recipient',patch:Partial<BookingContact>)=>void;
  account:{fullName:string;phone?:string|null;address?:string|null};
  international:boolean;countries:string[][];onRoute:(from:string,to:string)=>void;
  now?:Date;
};
const Field=({label,children}:{label:string;children:ReactNode})=><ValidatedField className="bc-field" label={label}>{children}</ValidatedField>;
export const contactAddress=(contact:BookingContact)=>[contact.address,contact.ward,contact.city].filter(Boolean).join(', ');

type SenderProfile = {name:string;phone:string;address:string;city:string;ward:string;identityNumber:string;country:string};

export default function BookingContacts({date,onDate,sender,recipient,onContact,account,international,countries,onRoute,now}:Props){
  const {message}=useFeedback();
  const [filling,setFilling]=useState(false);
  /** "Tôi là người gửi": điền thông tin người gửi đã lưu (tài khoản + đơn gần nhất khách là người gửi). Tỉnh, phường chỉ điền khi cùng nước với chuyến đang đặt. */
  async function useAsSender(){
    setFilling(true);
    try{
      const {data}=await api.get<SenderProfile>('/orders/sender-profile');
      const province=(locations[sender.country]||[]).find(p=>p.name===data.city);
      const sameCountry=!data.country||data.country===sender.country;
      onContact('sender',{name:data.name||account.fullName,phone:data.phone||account.phone||'',address:data.address||account.address||'',identityNumber:data.identityNumber||'',
        ...(sameCountry&&province?{city:province.name,ward:findWard(province.wards,data.ward)}:{})});
      if(!(sameCountry&&province))void message.info('Đã điền thông tin của bạn. Chọn tỉnh / thành phố và xã / phường của điểm đón.');
    }catch{
      onContact('sender',{name:account.fullName,phone:account.phone||'',address:account.address||''});
    }finally{setFilling(false);}
  }
  const earliest=vietnamToday(now);
  const countryLabel=(code:string)=><span className="bc-country-label"><CountryFlag country={code}/>{countries.find(c=>c[0]===code)?.[1]||code}</span>;
  const countryControl=(key:'sender'|'recipient')=>{
    const contact=key==='sender'?sender:recipient;
    const title=key==='sender'?'Nước khởi hành *':'Nước đến *';
    return <Field label={title}>{contact.country==='VN'?<div className="bc-fixed-country">{countryLabel('VN')}</div>:<Select aria-label={title} value={contact.country} options={['CN','KH'].map(code=>({value:code,label:countryLabel(code)}))} onChange={code=>key==='sender'?onRoute(code,'VN'):onRoute('VN',code)}/>}</Field>;
  };
  return <div className="booking-contacts">
    <section className="bc-section"><header><h3><CalendarIcon/> Hành trình & ngày đi</h3></header>
      {international&&<div className="bc-country-route">{countryControl('sender')}<Button className="bc-swap" aria-label="Đảo chiều hành trình" icon={<SwapIcon/>} onClick={()=>onRoute(recipient.country,sender.country)}/>{countryControl('recipient')}</div>}
      <div className="bc-date"><Field label="Ngày đón mong muốn *"><DateInput type="date" required min={earliest} value={date} onChange={e=>onDate(e.target.value)}/></Field><small>Sớm nhất {earliest.split('-').reverse().join('/')} · {PICKUP_TIMEZONE_NOTE}</small></div>
    </section>
    {(['sender','recipient'] as const).map(key=>{
      const contact=key==='sender'?sender:recipient;
      const provinces=locations[contact.country]||[];
      const province=provinces.find(p=>p.name===contact.city);
      const country=countries.find(([code])=>code===contact.country)?.[1]||contact.country;
      return <section className="bc-section" key={key}>
        <header><h3>{key==='sender'?<HomeIcon/>:<EnvironmentIcon/>} {key==='sender'?'Người gửi & Điểm đón ngựa':'Người nhận & Điểm giao ngựa'} <small className="bc-contact-country"><CountryFlag country={contact.country}/>{country}</small></h3>
          {key==='sender'&&<Button size="small" icon={<UserIcon/>} loading={filling} onClick={()=>void useAsSender()}>Tôi là người gửi</Button>}
        </header>
        <div className="bc-grid">
          <Field label={key==='sender'?'Họ tên người gửi / Tên đơn vị *':'Họ tên người nhận / Tên trại đích *'}><input required maxLength={100} value={contact.name} autoComplete="off" onChange={e=>onContact(key,{name:e.target.value})}/></Field>
          <Field label={key==='sender'?'Số điện thoại người gửi *':'Số điện thoại người nhận *'}><input type="tel" required maxLength={30} value={contact.phone} placeholder="VD: +84 901 234 567" onChange={e=>onContact(key,{phone:e.target.value})}/></Field>
          <Field label="Tỉnh / Thành phố *"><select aria-label="Tỉnh / Thành phố *" required value={province?contact.city:''} onChange={e=>onContact(key,{city:e.target.value,ward:''})}><option value="">Chọn tỉnh / thành phố · {country}</option>{provinces.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select></Field>
          <Field label="Xã / Phường / Khu vực *"><select aria-label="Xã / Phường / Khu vực *" required disabled={!province} value={findWard(province?.wards,contact.ward)} onChange={e=>onContact(key,{ward:e.target.value})}><option value="">{province?(contact.country==='VN'?'Chọn xã / phường / khu vực':'Chọn quận / huyện / khu vực'):'Chọn tỉnh / thành phố trước'}</option>{province?.wards.map(ward=><option key={ward} value={ward}>{ward}</option>)}</select></Field>
          <div className="bc-full"><Field label="Tên trang trại / Địa chỉ cụ thể *"><input required maxLength={120} value={contact.address} placeholder="Số nhà, tên đường hoặc tên trang trại" onChange={e=>onContact(key,{address:e.target.value})}/></Field></div>
          <div className="bc-address bc-full"><EnvironmentIcon/><span><b>Địa chỉ {key==='sender'?'đón':'giao'}:</b> {contactAddress(contact)||'Chưa nhập địa chỉ'}</span></div>
          <Field label="CCCD / MST / Hộ chiếu *"><input required maxLength={30} value={contact.identityNumber} placeholder="Nhập số giấy tờ của người gửi / nhận" onChange={e=>onContact(key,{identityNumber:e.target.value})}/></Field>
        </div>
      </section>;
    })}
  </div>;
}
