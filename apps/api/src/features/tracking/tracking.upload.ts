import multer from 'multer';
import { DRIVER_CHECKIN_MAX_PHOTOS } from '@my-project/shared';
import { MAX_FILE_SIZE } from '../documents/file-storage';

export const MAX_PHOTOS = 3;
export const MAX_CHECKIN_PHOTOS = DRIVER_CHECKIN_MAX_PHOTOS;

// Ảnh hiện trường gửi cùng form (multipart, field `photos`); request JSON thuần vẫn đi qua bình thường.
// `fields`: form sự cố có tới 13 trường chữ (kể cả 3 nhãn ảnh `captions`).
export const uploadPhotos = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_PHOTOS, fields: 20, fieldSize: 4096 },
}).array('photos', MAX_PHOTOS);

// Ảnh bằng chứng mốc hành trình của tài xế (Task 09): tối đa 5 ảnh JPG/PNG ≤ 5 MB, tách riêng giới hạn 3 ảnh của Escort.
export const uploadCheckinPhotos = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_CHECKIN_PHOTOS, fields: 20, fieldSize: 4096 },
}).array('photos', MAX_CHECKIN_PHOTOS);
