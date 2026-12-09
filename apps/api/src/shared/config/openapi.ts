import { profileSchema } from '../../features/customer/customer.validation';
import { tripPaths, tripSchemas, tripsTag } from './openapi.trips';
import { trackingPaths, trackingSchemas, trackingTag } from './openapi.tracking';
import { vehiclePaths, vehicleSchemas, vehiclesTag } from './openapi.vehicles';
import { locationPaths, locationSchemas, locationsTag } from './openapi.locations';
import { z } from 'zod';
import { CLEARANCE_KINDS } from '@my-project/shared';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { loginSchema, registerSchema } from '../../features/auth/auth.validation';
import { draftOrderSchema, orderSchema, reviewSchema, orderQuerySchema, draftHorseSchema, horseSchema } from '../../features/orders/orders.validation';
import { documentReviewSchema, supplementSchema, dossierUpdateSchema } from '../../features/documents/documents.validation';
import { paginationSchema } from '../utils/pagination.util';
import { draftPricingSchema, updatePricingSchema, publishPricingSchema, estimateSchema } from '../../features/pricing/pricing.validation';
import { quoteSchema,quoteReviewSchema,receiptSchema,reportSchema } from '../../features/manager/manager.validation';

// Runtime schema conversion does not need recursive inference of every DTO union.
const toJsonSchema = zodToJsonSchema as (schema: unknown, options: Record<string, unknown>) => Record<string, any>;

const definitions = {
  CustomerProfile:profileSchema,
  QuoteDto:quoteSchema,QuoteReviewDto:quoteReviewSchema,ReceiptDto:receiptSchema,
  LoginDto: loginSchema, RegisterDto: registerSchema, DraftHorseDto: draftHorseSchema, HorseDto: horseSchema,
  DraftOrderDto: draftOrderSchema, OrderDto: orderSchema, ReviewDto: reviewSchema, OrderQueryDto: orderQuerySchema,
  DocumentReviewDto: documentReviewSchema, SupplementDto: supplementSchema, DossierUpdateDto: dossierUpdateSchema,
  PaginationDto: paginationSchema,
  DraftPricingDto: draftPricingSchema, UpdatePricingDto: updatePricingSchema, PublishPricingDto: publishPricingSchema, EstimateDto: estimateSchema,
};
const schemas: Record<string, any> = {};
for (const [name, schema] of Object.entries(definitions)) {
  const { $schema, ...definition } = toJsonSchema(schema, { target: 'openApi3', $refStrategy: 'none' });
  schemas[name] = definition;
}
schemas.DraftOrderDto.properties.horses.items = { $ref: '#/components/schemas/DraftHorseDto' };
schemas.OrderDto.properties.horses.items = { $ref: '#/components/schemas/HorseDto' };
Object.assign(schemas, tripSchemas, trackingSchemas, vehicleSchemas, locationSchemas);
schemas.Error = { type: 'object', properties: { statusCode: { type: 'integer' }, message: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }, fields: { type: 'object', additionalProperties: { type: 'string' } }, requestId: { type: 'string', format: 'uuid' }, path: { type: 'string' }, timestamp: { type: 'string', format: 'date-time' } } };

const paths: Record<string, any> = {};
function route(method: string, path: string, summary: string, tag: string, options: {
  public?: boolean; body?: string; query?: z.AnyZodObject; status?: number; multipart?: any; binary?: boolean;
} = {}) {
  const parameters: any[] = [...path.matchAll(/\{(\w+)\}/g)].map(match => ({ name: match[1], in: 'path', required: true, schema: { type: 'string', pattern: '^[1-9]\\d{0,19}$' } }));
  if (options.query) {
    const schema = toJsonSchema(options.query, { target: 'openApi3', $refStrategy: 'none' });
    for (const [name, value] of Object.entries(schema.properties || {})) parameters.push({ name, in: 'query', required: false, schema: value });
  }
  const responses: Record<string, any> = {
    [options.status || 200]: { description: 'Thành công; giữ nguyên JSON của API hiện tại.', content: options.binary ? { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } : { 'application/json': { schema: {} } } },
  };
  for (const code of [400, 401, 403, 404, 409, 413, 429, 503]) responses[code] = { description: 'Lỗi yêu cầu hoặc dịch vụ', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  const operation: any = { summary, tags: [tag], security: options.public ? [] : [{ bearer: [] }], parameters, responses };
  if (options.body || options.multipart) operation.requestBody = { required: true, content: options.multipart ? { 'multipart/form-data': { schema: options.multipart } } : { 'application/json': { schema: { $ref: '#/components/schemas/' + options.body } } } };
  (paths['/api/v1' + path] ||= {})[method] = operation;
}
route('get','/customer/profiles','Hồ sơ ngựa của Customer','Customer');
route('post','/customer/profiles','Tạo hồ sơ ngựa','Customer',{body:'CustomerProfile',status:201});
route('put','/customer/profiles/{id}','Cập nhật hồ sơ theo revision','Customer',{body:'CustomerProfile'});
route('get','/customer/document-types','Danh mục giấy tờ','Customer');
route('post','/customer/profiles/{id}/files','Nộp ảnh hoặc giấy tờ riêng tư','Customer',{status:201,multipart:{type:'object',required:['file','kind','slot'],properties:{file:{type:'string',format:'binary'},kind:{type:'string',enum:['PHOTO','DOCUMENT']},slot:{type:'string'}}}});
route('get','/customer/files/{id}','Đọc tệp thuộc sở hữu','Customer',{binary:true});
route('post', '/auth/login', 'Đăng nhập bằng email và mật khẩu', 'Authentication', { public: true, body: 'LoginDto' });
route('post', '/auth/register', 'Đăng ký Customer: tên, email, số điện thoại, mật khẩu, địa chỉ', 'Authentication', { public: true, body: 'RegisterDto', status: 201 });
route('get', '/health', 'Kiểm tra kết nối MySQL', 'Health', { public: true });
route('get', '/pricing/current', 'Bảng giá đang hiệu lực, không trả bản nháp hoặc bản tương lai', 'Pricing', { public: true });
route('post', '/pricing/estimate', 'Dự toán đầy đủ, tính trên server từ bảng giá hiện hành', 'Pricing', { public: true, body: 'EstimateDto' });
route('get', '/manager/pricing', 'Manager: lịch sử phiên bản bảng giá', 'Pricing');
route('post', '/manager/pricing', 'Manager: tạo bản nháp', 'Pricing', { body: 'DraftPricingDto', status: 201 });
route('put', '/manager/pricing/{id}', 'Manager: sửa bản nháp với revision, xung đột trả 409', 'Pricing', { body: 'UpdatePricingDto' });
route('post', '/manager/pricing/{id}/publish', 'Manager: áp dụng phiên bản bất biến, có thể hẹn ngày hiệu lực', 'Pricing', { body: 'PublishPricingDto' });
route('get', '/users/me', 'Tài khoản hiện tại', 'Users');
route('get', '/users', 'Admin: danh sách người dùng', 'Users', { query: paginationSchema });
route('get', '/orders', 'Customer xem đơn của mình; Manager xem đơn đã gửi, theo nhóm và thứ tự tạo tăng dần', 'Flow 1 - Orders', { query: orderQuerySchema });
route('get', '/orders/customer-workspace', 'Customer: tổng quan đơn, hồ sơ ngựa và khoản đã thu của tài khoản hiện tại', 'Flow 1 - Orders');
route('post', '/orders', 'Customer: lưu nháp, requestId chống tạo trùng', 'Flow 1 - Orders', { body: 'DraftOrderDto', status: 201 });
route('get', '/orders/sender-profile', 'Customer: thông tin người gửi cho nút "Tôi là người gửi": tên, số điện thoại, địa chỉ của tài khoản; tỉnh/thành, xã/phường, CCCD, địa chỉ cụ thể từ đơn gần nhất khách là người gửi', 'Flow 1 - Orders');
route('get', '/orders/{id}', 'Chi tiết đơn và lịch sử', 'Flow 1 - Orders');
route('delete', '/orders/{id}', 'Customer: xóa đơn DRAFT của chính mình; đơn đã gửi trả 409', 'Flow 1 - Orders');
route('put', '/orders/{id}', 'Customer: sửa đơn DRAFT hoặc NEED_INFO', 'Flow 1 - Orders', { body: 'DraftOrderDto' });
route('put', '/orders/{id}/customs', 'B13, F-14: Specialist được giao nhập số tờ khai hải quan { customsCode }; Coordinator chọn cửa khẩu dự kiến { border }. Body strict, gửi một trong hai trường. Customer, Manager, vai trò khác hoặc sai trường của mình trả 403. Ghi audit UPDATE_CUSTOMS, báo điều phối phụ trách. Đơn nháp 404; đơn trong nước hoặc trạng thái ngoài PENDING..IN_TRANSIT trả 409', 'Flow 1 - Orders');
route('get', '/orders/{id}/review-options', 'Manager: điều phối viên và quy định phù hợp', 'Flow 1 - Orders');
route('post', '/orders/{id}/submit', 'Customer: gửi duyệt đơn hoàn chỉnh', 'Flow 1 - Orders', { status: 201 });
route('post', '/orders/{id}/review', 'Manager: duyệt, yêu cầu bổ sung hoặc từ chối', 'Flow 1 - Orders', { body: 'ReviewDto', status: 201 });
route('get', '/notifications', '100 thông báo mới nhất của mình', 'Notifications');
route('post', '/notifications/read-all', 'Đánh dấu mọi thông báo của mình đã đọc', 'Notifications');
route('post', '/notifications/{id}/read', 'Đánh dấu thông báo của mình đã đọc', 'Notifications', { status: 201 });
route('get', '/documents/orders', 'Danh sách đơn có checklist', 'Flow 2 - Documents', { query: paginationSchema });
route('get', '/documents/orders/{orderId}', 'Checklist, phiên bản và hồ sơ cơ quan', 'Flow 2 - Documents');
route('post', '/documents/orders/{orderId}/items/{id}/upload', 'Customer: PDF/JPG/PNG tối đa 5 MB', 'Flow 2 - Documents', { status: 201, multipart: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } });
route('post', '/documents/orders/{orderId}/items/{id}/review', 'Specialist: thẩm định phiên bản mới nhất', 'Flow 2 - Documents', { body: 'DocumentReviewDto', status: 201 });
route('post', '/documents/orders/{orderId}/items/{id}/request', 'Specialist: yêu cầu bổ sung', 'Flow 2 - Documents', { body: 'SupplementDto', status: 201 });
route('post', '/documents/orders/{orderId}/dossiers/{id}', 'Specialist: cập nhật hồ sơ; APPROVED cần file giấy phép', 'Flow 2 - Documents', { status: 201, multipart: { ...schemas.DossierUpdateDto, properties: { ...schemas.DossierUpdateDto.properties, file: { type: 'string', format: 'binary' } } } });
route('get', '/documents/orders/{orderId}/files/{id}', 'Tải file sau khi kiểm tra quyền', 'Flow 2 - Documents', { binary: true });

// F-13: giấy tờ thông quan nhóm A của đơn quốc tế (VN↔CN, VN↔KH).
route('get', '/clearance/orders/{orderId}', 'F-13: danh sách giấy thông quan cần nộp theo chiều đi và trạng thái từng giấy (MISSING, SUBMITTED, VALID, INVALID), kèm arrival: ngày nhận ngựa dự kiến (kế hoạch chuyến, hoặc ngày đi + quãng đường / 500 km mỗi ngày) và minExpiryDate = ngày nhận + 10 ngày. Customer chủ đơn, Specialist, Manager, Coordinator', 'Flow 2 - Documents');
route('post', '/clearance/orders/{orderId}/{kind}', 'F-13: Customer chủ đơn nộp hoặc nộp lại một giấy (PDF/JPG/PNG ≤ 5 MB) khi đơn ở DRAFT, NEED_INFO, PENDING, APPROVED, PREPARING. Đơn trong nước hoặc loại giấy không cần cho chiều đi trả 400; giấy đã VALID trả 409. Ghi audit UPLOAD_CLEARANCE', 'Flow 2 - Documents', { multipart: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } }, status: 201 });
route('post', '/clearance/orders/{orderId}/{kind}/review', 'F-13: Specialist được giao duyệt giấy nhóm A đang SUBMITTED: { decision: VALID, expiryDate? } (bắt buộc với giấy có hạn; trước minExpiryDate trả 400 CLEARANCE_EXPIRES_TOO_SOON) hoặc { decision: INVALID, reason 5–255 ký tự }. Giấy đã VALID trả 409 (đã còn hạn quá ngày nhận ngựa dự kiến + 10 ngày). Ghi audit REVIEW_CLEARANCE và báo khách', 'Flow 2 - Documents');
route('post', '/clearance/orders/{orderId}/{kind}/company', 'F-15 nhóm B: Specialist được giao tải giấy công ty làm (EXPORT_HEALTH_CERT, CERT_OF_ORIGIN, IMPORT_QUARANTINE_CERT, CUSTOMS_DECLARATION theo chiều đi) khi đơn APPROVED/PREPARING; có hiệu lực ngay (VALID), tải lại để thay bản sai. Giấy có hạn cần expiryDate ≥ minExpiryDate (400 CLEARANCE_EXPIRES_TOO_SOON). Chuyển chuyến bị chặn CLEARANCE_REQUIRED khi thiếu. Ghi audit UPLOAD_COMPANY_CLEARANCE', 'Flow 2 - Documents', { multipart: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' }, expiryDate: { type: 'string', format: 'date' } } }, status: 201 });
for (const path of ['/api/v1/clearance/orders/{orderId}/{kind}', '/api/v1/clearance/orders/{orderId}/{kind}/review', '/api/v1/clearance/orders/{orderId}/{kind}/company'])
  for (const operation of Object.values(paths[path]) as any[]) operation.parameters = operation.parameters.map((p: any) => p.name === 'kind' ? { ...p, schema: { type: 'string', enum: [...CLEARANCE_KINDS] } } : p);
Object.assign(paths, tripPaths, trackingPaths, vehiclePaths, locationPaths);
route('get','/manager/overview','Manager: thống kê tiếp nhận đơn','Manager');
route('get','/manager/quote-orders','Manager: đơn đã duyệt để lập giá','Manager');
route('get','/manager/orders/{id}/quotes','Manager: lịch sử dự toán và khoản thu','Manager');
route('post','/manager/orders/{id}/quotes','Manager: lập dự toán theo bảng giá hiện hành','Manager',{body:'QuoteDto',status:201});
route('post','/manager/quotes/{id}/review','Manager: duyệt giá hoặc yêu cầu điều chỉnh','Manager',{body:'QuoteReviewDto'});
route('post','/manager/quotes/{id}/receipts','Manager: ghi sổ khoản tiền thực tế đã nhận','Manager',{body:'ReceiptDto',status:201});
route('get','/manager/revenue','Manager: đơn đã giao và thu đủ tiền, theo kỳ Việt Nam','Manager',{query:reportSchema});
route('get','/orders/{id}/quote','Customer: báo giá chính thức và số tiền đã thanh toán của đơn mình','Manager');

export const openApiDocument = {
  tags: [tripsTag, vehiclesTag, locationsTag, trackingTag],
  openapi: '3.0.3', info: { title: 'WDP Equine Transport API', version: '1.0', description: 'JWT/MySQL. Đăng nhập để lấy accessToken, sau đó dùng Authorize. Flow 1–2 đã có API. Flow 3 - Vehicles: CRUD phương tiện (Coordinator ghi, Manager đọc). Flow 3 - Locations: CRUD địa điểm kèm tọa độ (Specialist ghi; Coordinator, Manager đọc). Flow 3 - Trips: ba API GET, PUT lưu kế hoạch nháp và POST submit-plan/review-plan và ba API phân công đã triển khai. Flow 4 - Tracking: chặng/mốc, nhật ký ngựa, sự cố, cảnh báo và tệp đính kèm đã triển khai (timeline Customer chưa có). Xem trạng thái từng operation trước khi dùng Execute.' },
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } }, schemas }, paths,
};
