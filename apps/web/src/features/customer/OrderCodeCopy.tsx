import { CheckIcon, CopyIcon } from '../../components/ui/icons';
import { Button } from '../../components/ui';
import { useEffect, useRef, useState } from 'react';

export const ORDER_CODE_SHARE_HELPER =
  'Chia sẻ mã đơn; người nhận dùng 4 số cuối số điện thoại người nhận để tra cứu.';

/**
 * Inline Order Code copy button for Customer views (BR-PTR-11).
 * Copies only the existing orderCode string; never copies or renders any phone digits.
 */
export default function OrderCodeCopy({ orderCode }: { orderCode: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  async function copy() {
    if (!orderCode) return;
    try {
      await navigator.clipboard?.writeText(orderCode);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Button
      type="text"
      size="small"
      className="order-code-copy-btn"
      icon={copied ? <CheckIcon /> : <CopyIcon />}
      aria-label={copied ? 'Đã sao chép mã đơn' : 'Sao chép mã đơn'}
      title={copied ? 'Đã sao chép mã đơn' : 'Sao chép mã đơn'}
      onClick={() => void copy()}
    >
      {copied ? 'Đã sao chép' : 'Sao chép'}
    </Button>
  );
}
