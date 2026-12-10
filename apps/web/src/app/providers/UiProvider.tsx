import type { ReactNode } from 'react';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import { FeedbackProvider } from '../../components/ui';

dayjs.locale('vi');
export default function UiProvider({ children }: { children: ReactNode }) { return <FeedbackProvider>{children}</FeedbackProvider>; }
