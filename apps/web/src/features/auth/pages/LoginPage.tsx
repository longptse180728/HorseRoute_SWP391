import BrandLogo from '../../../components/BrandLogo';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { isAxiosError } from 'axios';
import { Alert } from '../../../components/ui/Alert';
import { Button } from '../../../components/ui/Button';
import { TextField } from '../../../components/ui/TextField';
import { ArrowLeft, ArrowRight, Check, GlobeHemisphereEast, LockKey, Moon, ShieldCheck, Sun, Truck } from '@phosphor-icons/react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { login, needsVerification, register as registerApi, type LoginResponse } from '../../users/api/users.api';
import { ForgotPasswordDialog, VerifyEmailDialog } from './EmailCodeDialogs';
import './auth-page.css';

type Mode = 'login' | 'register' | 'staff';
const formSchema = (mode: Mode) => z.object({
  email: z.string().trim().email('Nhập email hợp lệ.').max(100),
  password: z.string().min(1, 'Nhập mật khẩu.'),
  fullName: z.string().optional(), phone: z.string().optional(), address: z.string().optional(),
  province: z.string().optional(), customerType: z.enum(['INDIVIDUAL', 'CLUB']), organizationName: z.string().optional(),
  confirmPassword: z.string().optional(), acceptTerms: z.boolean(),
}).superRefine((data, ctx) => {
  if (mode !== 'register') return;
  const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (!data.fullName || data.fullName.trim().length < 2 || data.fullName.trim().length > 100) issue('fullName', 'Nhập họ tên từ 2 đến 100 ký tự.');
  if (!/^\+?[0-9]{9,15}$/.test(data.phone?.trim() || '')) issue('phone', 'Nhập số điện thoại từ 9 đến 15 chữ số.');
  if (!data.address || data.address.trim().length < 5) issue('address', 'Nhập địa chỉ từ 5 ký tự.');

  if ((data.address?.trim() || '').length > 255) issue('address', 'Địa chỉ đầy đủ không được vượt quá 255 ký tự.');
  if (data.customerType === 'CLUB' && !data.organizationName?.trim()) issue('organizationName', 'Nhập tên câu lạc bộ / tổ chức.');
  if (data.password.length < 8 || !data.password.trim() || new TextEncoder().encode(data.password).length > 72) issue('password', 'Ít nhất 8 ký tự, tối đa 72 byte UTF-8.');
  if (data.confirmPassword !== data.password) issue('confirmPassword', 'Mật khẩu nhập lại chưa khớp.');
  if (!data.acceptTerms) issue('acceptTerms', 'Vui lòng xác nhận trước khi tạo tài khoản.');
});
type FormData = z.infer<ReturnType<typeof formSchema>>;

export default function LoginPage() {
  const { pathname } = useLocation();
  const mode: Mode = pathname === '/register' ? 'register' : pathname === '/staff/login' ? 'staff' : 'login';
  return <AuthForm key={mode} mode={mode} />;
}

function AuthForm({ mode }: { mode: Mode }) {
  const { account, loading, syncError, onLoginSuccess } = useAuth();
  const [params] = useSearchParams();
  const isRegister = mode === 'register', staff = mode === 'staff';
  const [error, setError] = useState('');
  const [remember, setRemember] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => { try { return localStorage.getItem('hr-theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } });
  const [language, setLanguage] = useState<'vi' | 'en'>(() => { try { return localStorage.getItem('hr-lang') === 'en' ? 'en' : 'vi'; } catch { return 'vi'; } });
  const t = (vi: string, en: string) => language === 'vi' ? vi : en;
  const [dialog, setDialog] = useState<'password' | null>(null);
  const [verify, setVerify] = useState<{ email: string; sent: boolean } | null>(null);
  const [notice, setNotice] = useState('');
  const { register, handleSubmit, watch, getValues, setError: fieldError, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(formSchema(mode)),
    defaultValues: { email: '', password: '', fullName: '', phone: '', address: '', province: '', customerType: 'INDIVIDUAL', organizationName: '', confirmPassword: '', acceptTerms: false },
  });
  const busy = loading || isSubmitting;
  const customerType = watch('customerType');
  const password = watch('password');
  if (account) {
    const destination = account.role === 'COORDINATOR'
      ? '/coordinator/trips'
      : params.get('order') ? '/dashboard?view=orders' : '/dashboard';
    return <Navigate to={destination} replace />;
  }
  const finish = (result: LoginResponse, keep: boolean) => {
    if (staff && result.user.role === 'CUSTOMER') { setError('Đây là tài khoản khách hàng. Vui lòng chọn Đăng nhập khách hàng bên dưới.'); return; }
    if (!staff && result.user.role !== 'CUSTOMER') { setError('Đây là tài khoản nhân viên. Vui lòng chọn Đăng nhập nhân viên bên dưới.'); return; }
    onLoginSuccess(result.accessToken, result.user, keep);
  };
  const submit = handleSubmit(async data => {
    setError(''); setNotice('');
    try {
      const response = isRegister
        ? await registerApi(data.email, data.password, data.fullName!.trim(), data.phone!.trim(), data.address!.trim(), data.customerType, data.customerType === 'CLUB' ? data.organizationName!.trim() : undefined)
        : await login(data.email, data.password);
      // Có cấu hình email: đăng ký xong phải nhập mã gửi tới email mới vào được.
      if (needsVerification(response)) { setVerify({ email: response.email, sent: true }); return; }
      const result = response;
      if (staff && result.user.role === 'CUSTOMER') { setError('Đây là tài khoản khách hàng. Vui lòng chọn Đăng nhập khách hàng bên dưới.'); return; }
      if (!staff && !isRegister && result.user.role !== 'CUSTOMER') { setError('Đây là tài khoản nhân viên. Vui lòng chọn Đăng nhập nhân viên bên dưới.'); return; }
      onLoginSuccess(result.accessToken, result.user, isRegister || remember);
    } catch (e) {
      if (isAxiosError(e)) {
        const body = e.response?.data;
        if (body?.code === 'EMAIL_NOT_VERIFIED') { setVerify({ email: data.email.trim().toLowerCase(), sent: false }); return; }
        setError(typeof body?.message === 'string' ? body.message : e.response ? 'Chưa thể thực hiện. Vui lòng thử lại.' : 'Không kết nối được máy chủ. Vui lòng thử lại.');
        for (const [key, value] of Object.entries(body?.fields || {})) {
          if (['email', 'password', 'fullName', 'phone', 'address', 'customerType', 'organizationName'].includes(key)) fieldError(key as keyof FormData, { message: String(value) });
        }
      } else setError('Chưa thể kết nối. Vui lòng thử lại.');
    }
  });
  const field = (name: 'email' | 'fullName' | 'phone' | 'address' | 'organizationName', label: string, type = 'text', autoComplete?: string, maxLength = 100) =>
    <TextField {...register(name)} id={name} label={label} type={type} autoComplete={autoComplete} maxLength={maxLength}
      disabled={busy} error={errors[name]?.message} placeholder={name === 'email' ? 'ban@example.com' : undefined} />;
  const passwordField = (confirm = false) => {
    const name = confirm ? 'confirmPassword' : 'password';
    return <TextField {...register(name)} id={name} label={confirm ? t('Nhập lại mật khẩu', 'Confirm password') : t('Mật khẩu', 'Password')}
      passwordToggle visibilityLabels={{ show: t('Hiện mật khẩu', 'Show password'), hide: t('Ẩn mật khẩu', 'Hide password') }}
      autoComplete={isRegister ? 'new-password' : 'current-password'} maxLength={72} disabled={busy} error={errors[name]?.message}
      hint={isRegister && !confirm ? t('Ít nhất 8 ký tự, tối đa 72 byte UTF-8.', 'At least 8 characters, up to 72 UTF-8 bytes.') : undefined} />;
  };
  const strength = password ? Math.max(1, Number(password.length >= 8) + Number(/[a-z]/.test(password) && /[A-Z]/.test(password)) + Number(/\d/.test(password)) + Number(/[^\w\s]/.test(password))) : 0;
  const changeTheme = () => { const next = theme === 'light' ? 'dark' : 'light'; setTheme(next); try { localStorage.setItem('hr-theme', next); } catch {} };
  const changeLanguage = (next: 'vi' | 'en') => { setLanguage(next); try { localStorage.setItem('hr-lang', next); } catch {} };
  const query = params.get('order') ? `?order=${encodeURIComponent(params.get('order')!)}` : '';
  const benefits = staff
    ? [t('Công việc rõ ràng theo từng vai trò', 'A clear workspace for every role'), t('Hồ sơ, lịch trình và đội xe luôn kết nối', 'Connected records, schedules and fleet'), t('Cập nhật xuyên suốt hành trình', 'Stay connected throughout the journey')]
    : [t('Báo giá rõ ràng trước mỗi chuyến đi', 'Clear quotes before every journey'), t('Hồ sơ kiểm dịch trong cùng một nơi', 'Health and customs records in one place'), t('Theo dõi hành trình theo thời gian thực', 'Follow the journey in real time')];
  return <main className={`hr-auth hr-theme${isRegister ? ' hr-auth--register' : ''}`} data-theme={theme} lang={language}>
    <aside className="hr-auth__story" aria-label={t('Về HorseRoute', 'About HorseRoute')}>
      <Link className="hr-auth__brand" to="/"><BrandLogo size={40} /><span>HorseRoute<small>EQUINE TRANSPORT</small></span></Link>
      <div className="hr-auth__story-content">
        <span className="hr-auth__eyebrow"><span />{t('AN TÂM TRÊN MỌI HÀNH TRÌNH', 'CARE IN EVERY JOURNEY')}</span>
        <h2>{staff ? t('Cùng phối hợp.\nVững từng chặng đường.', 'Working together.\nEvery step of the way.') : t('Mỗi hành trình,\nmột lời cam kết.', 'Every journey,\na promise of care.')}</h2>
        <p>{t('Sự chăm sóc tận tâm cho ngựa. Sự an tâm trọn vẹn cho bạn.', 'Thoughtful care for your horses. Peace of mind for you.')}</p>
        <ul>{benefits.map(text => <li key={text}><Check size={17} weight="bold" aria-hidden="true" />{text}</li>)}</ul>
      </div>
      <div className="hr-auth__story-footer"><GlobeHemisphereEast size={19} aria-hidden="true" /><span>{t('Kết nối hành trình trong nước & quốc tế', 'Domestic & cross-border journeys')}</span><span className="hr-auth__story-rule" /></div>
    </aside>
    <section className="hr-auth__panel" aria-label={t('Tài khoản HorseRoute', 'HorseRoute account')}>
      <header className="hr-auth__topbar">
        <Link className="hr-auth__back" to="/"><ArrowLeft size={17} aria-hidden="true" />{t('Trang chủ', 'Home')}</Link>
        <div className="hr-auth__tools">
          <div className="hr-auth__languages" role="group" aria-label={t('Ngôn ngữ', 'Language')}>
            <button type="button" aria-pressed={language === 'vi'} onClick={() => changeLanguage('vi')}>VI</button>
            <button type="button" aria-pressed={language === 'en'} onClick={() => changeLanguage('en')}>EN</button>
          </div>
          <button type="button" className="hr-icon-button" aria-label={t('Đổi giao diện sáng tối', 'Toggle light and dark theme')} aria-pressed={theme === 'dark'} onClick={changeTheme}>
            {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
          </button>
        </div>
      </header>
      <div className="hr-auth__form-wrap">
        <Link className="hr-auth__mobile-brand" to="/"><BrandLogo size={36} />HorseRoute</Link>
        <div className="hr-auth__intro">
          <span className="hr-auth__section-label">{staff ? t('KHÔNG GIAN NHÂN VIÊN', 'STAFF WORKSPACE') : isRegister ? t('BẮT ĐẦU CÙNG HORSEROUTE', 'JOIN HORSEROUTE') : t('CHÀO MỪNG ĐẾN HORSEROUTE', 'WELCOME TO HORSEROUTE')}</span>
          <h1>{isRegister ? t('Một khởi đầu an tâm.', 'A reassuring start.') : staff ? t('Sẵn sàng cho ngày mới.', 'Ready for a new day.') : t('Chào mừng trở lại.', 'Welcome back.')}</h1>
          <p>{isRegister ? t('Tạo tài khoản để đặt chuyến và chăm lo cho từng hành trình của ngựa.', 'Create an account to book and follow every journey.') : t('Đăng nhập để tiếp tục hành trình của bạn.', 'Log in to continue your journey.')}</p>
        </div>
        {!staff && <nav className="hr-auth__tabs" aria-label={t('Tài khoản khách hàng', 'Customer account')}>
          <Link aria-current={!isRegister ? 'page' : undefined} to={`/login${query}`}>{t('Đăng nhập', 'Log in')}</Link>
          <Link aria-current={isRegister ? 'page' : undefined} to={`/register${query}`}>{t('Tạo tài khoản', 'Create account')}</Link>
        </nav>}
        <form className="hr-auth__form" onSubmit={submit} noValidate aria-busy={busy}>
          {(error || syncError) && <Alert variant="error">{error || syncError}</Alert>}
          {notice && !error && <Alert variant="success">{notice}</Alert>}
          {isRegister && field('fullName', t('Họ và tên', 'Full name'), 'text', 'name')}
          {isRegister ? <div className="hr-auth__columns">{field('email', 'Email', 'email', 'email')}{field('phone', t('Số điện thoại', 'Phone number'), 'tel', 'tel', 16)}</div> : field('email', 'Email', 'email', 'email')}
          {isRegister && <>
            <div className="hr-field"><label className="hr-field__label" htmlFor="customerType">{t('Loại tài khoản', 'Account type')}</label>
              <select className="hr-input" id="customerType" {...register('customerType')} disabled={busy}>
                <option value="INDIVIDUAL">{t('Cá nhân', 'Individual')}</option><option value="CLUB">{t('Câu lạc bộ, trại ngựa', 'Club or stud farm')}</option>
              </select>
            </div>
            {customerType === 'CLUB' && field('organizationName', t('Tên câu lạc bộ / tổ chức', 'Club / organization name'), 'text', 'organization', 150)}
            {field('address', t('Địa chỉ', 'Address'), 'text', 'street-address', 255)}
          </>}
          {passwordField()}
          {isRegister && <>
            <div className="hr-auth__strength" data-strength={strength} aria-label={t('Độ mạnh mật khẩu', 'Password strength')}>
              <span aria-hidden="true">{[0, 1, 2, 3].map(i => <i key={i} data-filled={i < strength} />)}</span>
              <small>{[t('Chưa nhập', 'Not entered'), t('Yếu', 'Weak'), t('Trung bình', 'Fair'), t('Khá', 'Good'), t('Mạnh', 'Strong')][strength]}</small>
            </div>
            {passwordField(true)}
            <div><label className="hr-auth__checkbox"><input type="checkbox" {...register('acceptTerms')} disabled={busy} aria-invalid={!!errors.acceptTerms} aria-describedby={errors.acceptTerms ? 'terms-error' : undefined} />{t('Tôi đồng ý với điều khoản sử dụng', 'I agree to the terms of use')}</label>
              {errors.acceptTerms && <p className="hr-field__error" id="terms-error" role="alert">{errors.acceptTerms.message}</p>}
            </div>
          </>}
          {!isRegister && <div className="hr-auth__options">
            <label className="hr-auth__checkbox"><input type="checkbox" checked={remember} disabled={busy} onChange={e => setRemember(e.target.checked)} />{t('Ghi nhớ đăng nhập', 'Remember me')}</label>
            <button className="hr-auth__text-button" type="button" disabled={busy} onClick={() => setDialog('password')}>{t('Quên mật khẩu?', 'Forgot password?')}</button>
          </div>}
          <Button variant="primary" className="hr-auth__submit" type="submit" fullWidth loading={busy}>{busy ? t('Đang xử lý…', 'Please wait…') : isRegister ? t('Tạo tài khoản', 'Create account') : t('Đăng nhập', 'Log in')}{!busy && <ArrowRight size={18} aria-hidden="true" />}</Button>
        </form>
        <p className="hr-auth__switch">{isRegister ? <>{t('Đã có tài khoản?', 'Already have an account?')} <Link to={`/login${query}`}>{t('Đăng nhập', 'Log in')}</Link></> : staff ? <Link to="/login">{t('Đăng nhập khách hàng', 'Customer login')}</Link> : <>{t('Chưa có tài khoản?', 'No account yet?')} <Link to={`/register${query}`}>{t('Đăng ký ngay', 'Sign up now')}</Link></>}</p>
        <div className="hr-auth__assurance"><ShieldCheck size={22} aria-hidden="true" /><p><strong>{t('Đồng hành bằng sự tận tâm', 'Care you can count on')}</strong><span>{t('Thông tin và hành trình được quản lý trong cùng một tài khoản.', 'Your details and journeys, together in one account.')}</span></p></div>
      </div>
      <footer className="hr-auth__footer"><span><LockKey size={14} aria-hidden="true" />HorseRoute</span>{!staff && <Link to="/staff/login"><Truck size={16} aria-hidden="true" />{t('Dành cho nhân viên', 'Staff workspace')}<ArrowRight size={14} aria-hidden="true" /></Link>}</footer>
    </section>
    {dialog === 'password' && <ForgotPasswordDialog initialEmail={getValues('email')} onClose={done => { setDialog(null); if (done) { setError(''); setNotice(done); } }} />}
    {verify && <VerifyEmailDialog email={verify.email} sent={verify.sent} onClose={() => setVerify(null)} onVerified={session => { setVerify(null); finish(session, true); }} />}
  </main>;
}
