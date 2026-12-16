import { DataSource } from 'typeorm';
import { Role } from '@my-project/shared';
import { User } from '../users/users.model';
import { NotFoundException } from '../../shared/core/error.response';
import { loadFile } from '../documents/file-storage';

/** Ảnh ngựa nằm trong hồ sơ của khách; đơn tìm ảnh theo chủ ngựa và số hộ chiếu, mỗi góc chỉ lấy ảnh mới nhất. */
const PHOTOS = `FROM horses h
  JOIN customer_horse_profiles p ON p.owner_id=h.owner_id AND p.passport_no=h.passport_no
  JOIN customer_profile_files f ON f.profile_id=p.id AND f.kind='PHOTO'
  WHERE h.order_id=? AND h.order_status<>'REMOVED'
    AND f.id=(SELECT MAX(f2.id) FROM customer_profile_files f2 WHERE f2.profile_id=f.profile_id AND f2.kind='PHOTO' AND f2.slot=f.slot)`;

export interface HorsePhotos { horseId: string; horseName: string; photos: { id: string; slot: string; name: string }[] }

export class HorsePhotosService {
  constructor(private readonly db: DataSource) {}

  /** Không thuộc đơn thì trả 404 như các API đơn khác, để không lộ mã đơn nào tồn tại. */
  private async allow(user: User, orderId: string) {
    const rule = ({
      [Role.MANAGER]: ['1=1', []],
      [Role.CUSTOMER]: ['o.customer_id=?', [user.id]],
      [Role.COORDINATOR]: ['EXISTS(SELECT 1 FROM trips t WHERE t.order_id=o.id AND t.planned_by=?)', [user.id]],
      [Role.DRIVER_ESCORT]: ['EXISTS(SELECT 1 FROM trips t JOIN trip_assignments a ON a.trip_id=t.id WHERE t.order_id=o.id AND a.user_id=?)', [user.id]],
    } as Record<string, [string, string[]] | undefined>)[user.role];
    const [order] = rule ? await this.db.query(`SELECT o.id FROM orders o WHERE o.id=? AND ${rule[0]}`, [orderId, ...rule[1]]) : [];
    if (!order) throw new NotFoundException('Không tìm thấy đơn.');
  }

  async list(user: User, orderId: string): Promise<HorsePhotos[]> {
    await this.allow(user, orderId);
    const rows: { horseId: string; horseName: string; id: string; slot: string; name: string }[] = await this.db.query(
      `SELECT CAST(h.id AS CHAR) horseId,h.name horseName,CAST(f.id AS CHAR) id,f.slot,f.original_name name ${PHOTOS}
       ORDER BY h.id,FIELD(f.slot,'left','right','front','other'),f.id`, [orderId]);
    const horses = new Map<string, HorsePhotos>();
    for (const { horseId, horseName, ...photo } of rows) {
      if (!horses.has(horseId)) horses.set(horseId, { horseId, horseName, photos: [] });
      horses.get(horseId)!.photos.push(photo);
    }
    return [...horses.values()];
  }

  async file(user: User, orderId: string, photoId: string): Promise<{ type: string; buffer: Buffer }> {
    await this.allow(user, orderId);
    const [file] = await this.db.query(`SELECT f.file_type,f.storage_path ${PHOTOS} AND f.id=? LIMIT 1`, [orderId, photoId]);
    if (!file) throw new NotFoundException('Không tìm thấy ảnh ngựa.');
    return { type: file.file_type === 'PNG' ? 'image/png' : 'image/jpeg', buffer: await loadFile(file.storage_path) };
  }
}
