import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Alert } from '../../../components/ui/Alert';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { TextField } from '../../../components/ui/TextField';
import { forgotPassword, resendVerification, resetPassword, verifyEmail, type LoginResponse } from '../../users/api/users.api';

const RESEND_SECONDS = 60;
const message = (error: unknown) => {
  if (!isAxiosError(error)) return 'Chưa thực hiện được. Vui lòng thử lại.';
  if (!error.response) return 'Không kết nối được máy chủ. Vui lòng thử lại.';
  if (error.response.status === 429) return 'Bạn thao tác quá nhanh. Đợi một phút rồi thử lại.';
  const body = error.response.data as { message?: string } | undefined;
  return typeof body?.message === 'string' ? body.message : 'Chưa thực hiện được. Vui lòng thử lại.';
};
const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Mã gồm 6 chữ số.') });
const emailSchema = z.object({ email: z.string().trim().email('Nhập email hợp lệ.').max(100) });
const resetSchema = codeSchema.extend({
  password: z.string().min(8, 'Mật khẩu cần ít nhất 8 ký tự.').max(72, 'Tối đa 72 ký tự.')
    .regex(/\S/, 'Mật khẩu không được chỉ gồm khoảng trắng.')
    .refine(value => new TextEncoder().encode(value).length <= 72, 'Mật khẩu không được vượt quá 72 byte UTF-8.'),
  confirm: z.string().min(1, 'Nhập lại mật khẩu.'),
}).refine(values => values.password === values.confirm, { path: ['confirm'], message: 'Mật khẩu nhập lại chưa khớp.' });

function useCooldown(start: boolean) {
  const [left, setLeft] = useState(start ? RESEND_SECONDS : 0);
  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setTimeout(() => setLeft(value => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);
  return [left, () => setLeft(RESEND_SECONDS)] as const;
}

export function VerifyEmailDialog({ email, sent, onVerified, onClose }: { email: string; sent: boolean; onVerified: (session: LoginResponse) => void; onClose: () => void }) {
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof codeSchema>>({ resolver: zodResolver(codeSchema) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(sent ? `Đã gửi mã gồm 6 số tới ${email}. Mã có hiệu lực trong 15 phút.` : '');
  const [left, restart] = useCooldown(sent);
  async function submit({ code }: { code: string }) {
    if (busy) return;
    setBusy(true); setError('');
    try { onVerified(await verifyEmail(email, code)); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function resend() {
    if (busy || left > 0) return;
    setBusy(true); setError('');
    try { setNotice((await resendVerification(email)).message); restart(); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return <Dialog title="Xác minh email" onClose={onClose} busy={busy}>
    <p>Kiểm tra hộp thư của <strong>{email}</strong> (kể cả mục Thư rác) để lấy mã xác minh tài khoản.</p>
    {notice && <Alert>{notice}</Alert>}
    {error && <Alert variant="error">{error}</Alert>}
    <form className="hr-form-stack" onSubmit={handleSubmit(submit)} noValidate aria-busy={busy}>
      <TextField {...register('code')} label="Mã xác minh" error={errors.code?.message} className="hr-code-input"
        inputMode="numeric" autoComplete="one-time-code" maxLength={6} data-autofocus placeholder="000000" disabled={busy} />
      <div className="hr-dialog__actions hr-action-group">
        <Button variant="secondary" onClick={() => void resend()} disabled={busy || left > 0}>{left > 0 ? `Gửi lại mã (${left}s)` : 'Gửi lại mã'}</Button>
        <Button variant="primary" type="submit" loading={busy}>Xác minh</Button>
      </div>
    </form>
  </Dialog>;
}

export function ForgotPasswordDialog({ initialEmail, onClose }: { initialEmail: string; onClose: (done?: string) => void }) {
  const emailForm = useForm<z.infer<typeof emailSchema>>({ resolver: zodResolver(emailSchema), defaultValues: { email: initialEmail } });
  const resetForm = useForm<z.infer<typeof resetSchema>>({ resolver: zodResolver(resetSchema) });
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [left, restart] = useCooldown(false);
  async function send(target: string) {
    if (busy) return;
    setBusy(true); setError('');
    try { setNotice((await forgotPassword(target)).message); setEmail(target); setStep('code'); restart(); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (step === 'code' && !busy) resetForm.setFocus('code'); }, [step, busy, resetForm.setFocus]);
  async function reset(values: z.infer<typeof resetSchema>) {
    if (busy) return;
    setBusy(true); setError('');
    try { onClose((await resetPassword(email, values.code, values.password)).message); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return <Dialog title={step === 'email' ? 'Quên mật khẩu' : 'Tạo mật khẩu mới'} onClose={() => onClose()} busy={busy}>
    <p>{step === 'email' ? 'Nhập email của tài khoản. Chúng tôi sẽ gửi mã xác nhận để bạn đặt lại mật khẩu.' : <>Nhập mã đã gửi tới <strong>{email}</strong>. Sau khi đặt lại mật khẩu, các phiên đăng nhập hiện tại sẽ kết thúc.</>}</p>
    {notice && <Alert>{notice}</Alert>}
    {error && <Alert variant="error">{error}</Alert>}
    {step === 'email' ? <form className="hr-form-stack" onSubmit={emailForm.handleSubmit(values => send(values.email))} noValidate aria-busy={busy}>
      <TextField {...emailForm.register('email')} label="Email" type="email" autoComplete="email" maxLength={100}
        error={emailForm.formState.errors.email?.message} data-autofocus placeholder="ban@example.com" disabled={busy} />
      <Button variant="primary" type="submit" fullWidth loading={busy}>Gửi mã xác nhận</Button>
    </form> : <form className="hr-form-stack" onSubmit={resetForm.handleSubmit(reset)} noValidate aria-busy={busy}>
      <TextField {...resetForm.register('code')} label="Mã xác nhận" className="hr-code-input" inputMode="numeric" autoComplete="one-time-code"
        maxLength={6} placeholder="000000" error={resetForm.formState.errors.code?.message} disabled={busy} />
      <TextField {...resetForm.register('password')} label="Mật khẩu mới" passwordToggle autoComplete="new-password" maxLength={72}
        hint="Ít nhất 8 ký tự, tối đa 72 byte UTF-8." error={resetForm.formState.errors.password?.message} disabled={busy} />
      <TextField {...resetForm.register('confirm')} label="Nhập lại mật khẩu mới" passwordToggle autoComplete="new-password" maxLength={72}
        error={resetForm.formState.errors.confirm?.message} disabled={busy} />
      <div className="hr-dialog__actions hr-action-group">
        <Button variant="secondary" onClick={() => { if (left === 0) void send(email); }} disabled={busy || left > 0}>{left > 0 ? `Gửi lại mã (${left}s)` : 'Gửi lại mã'}</Button>
        <Button variant="primary" type="submit" loading={busy}>Đặt mật khẩu mới</Button>
      </div>
    </form>}
  </Dialog>;
}
