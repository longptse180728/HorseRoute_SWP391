import { isAxiosError } from 'axios';

export async function fileErrorMessage(error: unknown): Promise<string> {
  if (!isAxiosError(error)) return 'Không mở được tệp. Vui lòng thử lại.';
  if (!error.response) return 'Mất kết nối khi tải tệp. Kiểm tra mạng rồi thử lại.';
  if (error.response.status === 404) return 'Không tìm thấy tệp đính kèm. Liên hệ người phụ trách để kiểm tra hoặc bổ sung lại tệp.';
  if (error.response.status === 403) return 'Bạn chưa có quyền mở tệp này. Liên hệ người phụ trách hồ sơ.';
  return 'Kho tệp chưa phản hồi. Vui lòng thử tải lại; trạng thái thẩm định chưa thay đổi.';
}
