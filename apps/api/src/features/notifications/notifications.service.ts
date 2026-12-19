import { ForbiddenException, NotFoundException } from '../../shared/core/error.response';
import { NotificationsRepository } from './notifications.repository';
import type { User } from '../users/users.model';
export class NotificationsService {
  constructor(private readonly repo: NotificationsRepository) {}
  list(recipient: string) { return this.repo.list(recipient); }
  recordOperationalError(user: User, content: string) {
    const eventType = user.role === 'COORDINATOR' ? 'COORDINATOR_ACTION_ERROR'
      : user.role === 'DRIVER_ESCORT' ? 'DRIVER_ACTION_ERROR' : null;
    if (!eventType) throw new ForbiddenException('Vai trò này không thể ghi nhận lỗi thao tác.');
    return this.repo.recordOperationalError(String(user.id), eventType, content.trim().slice(0, 500));
  }
  async readAll(recipient: string) {
    const result = await this.repo.readAll(recipient);
    return { updated: Number(result.affectedRows ?? 0) };
  }
  async read(recipient: string, id: string) {
    if (!/^[1-9]\d{0,19}$/.test(id)) throw new NotFoundException();
    const result = await this.repo.read(id, recipient);
    if (!result.affectedRows) throw new NotFoundException('Không tìm thấy thông báo.');
    return { id, is_read: true };
  }
}

