# HorseRoute — Public Shipment Tracking: Implementation Plan

Ngày cập nhật: **09/12/2026**. **PHASE 6 — VALIDATION COMPLETED (isolated/automated); Release Gates còn lại cần môi trường thực tế trước production.**

Bản này thay thế các phương án xác thực trước. **Authentication DECIDED: Order Code hiện có + đúng 4 số cuối điện thoại Recipient. D-01 DECIDED: Journey Map theo milestone/check-in, HTTP polling 60 giây chỉ khi IN_TRANSIT; giữ hành vi Customer Tracking.** Đây là cơ chế tra cứu có mức bảo đảm thấp: mã VCN dự đoán được và suffix chỉ có tối đa 10.000 khả năng, không phải xác minh danh tính mạnh.

Phase 2 backend đã được phê duyệt và triển khai trong module riêng. Không đổi schema/dependencies, kết nối shared database, đọc .env, sửa RE-001–RE-020 hoặc commit/push. Các ghi chú Phase 1 bên dưới là evidence lịch sử; trạng thái triển khai thực tế nằm ngay dưới đây.

**Phase 6 — Validation Summary (09/12/2026):**

- **Full monorepo build & typecheck**: `pnpm build` (`@my-project/shared` + `apps/api` + `apps/web`) **PASS**; `pnpm lint` (`tsc --noEmit` toàn workspace) **PASS**.
- **Full automated tests**:
  - Backend `pnpm --filter api test`: **245 PASS, 0 FAIL, 1 SKIP** (Redis thật skip vì `redis-server` không có trong PATH).
  - Frontend `pnpm --filter web test`: **PASS** toàn bộ 9 scripts (gồm 12/12 `journey-presentation.test.cjs`, 17/17 `public-tracking.test.cjs`, 5/5 Customer HTML baselines khớp nguyên).
  - Browser E2E `apps/web/test/public-tracking.browser.cjs` (Edge headless + SwiftShader tại `http://127.0.0.1:5189`): **PASS** toàn bộ luồng `/tracking`, Landing `#lf` → `/tracking` consume-once handoff, strict validation, WebGL zoom/pan, mobile 390×844 không overflow, VI/EN, light/dark, 404/429/503, `pagehide`/reload reset, no-WebGL fallback, stale `accessToken` isolation và private `/dashboard` guard.
- **Security & scope audit (`git status`)**: 0 migration/schema change, 0 dependency mới (`package.json`/`pnpm-lock.yaml` không đổi), 0 chỉnh sửa Driver GPS / Socket.IO / Manager approval / RE-001–RE-020 / Customer Tracking behavior; chưa commit/push.
- **Release Gates còn lại trước khi phát hành production** (chưa tuyên bố production-ready):
  1. **Redis thực tế**: `redis-server` chưa có trong PATH; chạy `public-tracking-redis.test.cjs` trên Redis cô lập trước release.
  2. **MySQL 8 runtime**: `mysqld` chưa có trong PATH; xác minh runtime schema/index/audit/phone/welfare queries trên DB test cô lập.
  3. **Proxy topology & APM redaction**: xác minh cấu hình reverse proxy / client IP (hiện dùng socket peer IP) và redaction body/logs ở tầng hạ tầng.
  4. **Full/Domestic geometry privacy coverage**: hiện map ở chế độ `PUBLIC_CHECKPOINTS_ONLY` (đơn nội địa không có checkpoint công khai sẽ fallback `map: null` an toàn).
  5. **Live map tile provider runtime**: browser test dùng local empty style để cô lập WebGL; cần xác minh tile provider thực tế trên môi trường triển khai.

**Phase 5 implementation (09/12/2026) — COMPLETED trong phạm vi Landing & Customer Integration:**

- Tạo [public-tracking-handoff.ts](file:///e:/Document/Kỳ%208/swp/HorseRoute_SWP391/apps/web/src/features/public-tracking/public-tracking-handoff.ts) giữ cặp `{orderCode, phoneLast4}` chỉ trong bộ nhớ SPA dạng consume-once (tự xóa khi đọc, khi gọi clear hoặc khi `pagehide`; không lưu URL/query/hash/`history.state`/storage). Cập nhật `usePublicTracking.ts` để tự consume handoff một lần khi mount (an toàn với React StrictMode) và gọi `POST /api/v1/public/tracking/lookup`.
- Tích hợp form `#lf` trong `#tra-cuu` trên Landing (`LandingMarkup.tsx`, `landing-v7.behavior.js`, `LandingPage.tsx`): giữ nguyên layout/responsive/loading; đổi nhãn sang "4 số cuối SĐT người nhận" / "Last 4 digits of recipient phone" và placeholder `VCN-20261209-0001`; bỏ `maxLength={4}` và bỏ `.trim()` trên suffix để không cắt full phone; bỏ kiểm tra account, bỏ redirect `/login?order=...` và bỏ gọi private `/orders`; chuyển cặp đã validate qua memory handoff tới `/tracking` và xóa giá trị input khỏi DOM.
- Tạo `apps/web/src/features/customer/OrderCodeCopy.tsx` và gắn inline cạnh mã đơn trong `CustomerOrderDetail.tsx` và `OrdersWorkspace.tsx` (chỉ hiển thị cho Customer): chỉ sao chép duy nhất `orderCode`, kèm helper text "Chia sẻ mã đơn; người nhận dùng 4 số cuối số điện thoại người nhận để tra cứu.", không sao chép hay hiển thị số điện thoại; không sửa Manager approval hay Customer Tracking.
- Verification: frontend `pnpm --filter web test` PASS (9 scripts; 12/12 `journey-presentation.test.cjs`, 17/17 `public-tracking.test.cjs`, 5/5 Customer HTML baselines khớp nguyên); frontend `tsc --noEmit && vite build` PASS; browser test `public-tracking.browser.cjs` PASS (xác minh đầy đủ luồng Landing `#lf` → `/tracking` consume-once handoff, chặn full phone, không redirect login, không gọi private API, không lưu URL/storage/`history.state`, reload reset). Backend regression đã pass ở Phase 4 và không sửa backend trong Phase 5.
- Database/dependency changes: NO. Release gates còn lại giữ nguyên cho Phase 6 — Validation (Redis/MySQL runtime integration, proxy/APM redaction, full/domestic geometry privacy coverage, live tile provider runtime). Phase 6 chưa bắt đầu; dừng chờ phê duyệt.

**Phase 4 implementation (09/12/2026) — COMPLETED trong phạm vi Public Tracking Frontend:**

- Tạo route công khai `/tracking` trong `apps/web/src/main.tsx` đặt ngoài `AuthProvider` (không kích hoạt account bootstrap hay redirect `/login`, hoạt động kể cả khi trình duyệt không có JWT hoặc đang lưu `accessToken` cũ/hết hạn; private routes giữ nguyên guard).
- Tạo public API client riêng (`public-tracking.api.ts` + `lib/api-base.ts`) dùng `fetch` trực tiếp tới `POST /api/v1/public/tracking/lookup`, không dùng private Axios/JWT interceptor, không gửi `Authorization`/`Cookie`, `cache: 'no-store'`, `referrerPolicy: 'no-referrer'`, hỗ trợ `AbortSignal`, `Retry-After` (seconds/HTTP-date), lỗi generic không echo credentials và không logout phiên tài khoản hiện có.
- Tạo reusable `PublicLookupForm` + `lookup-input.ts`: chuẩn hóa Order Code theo backend contract, `phoneLast4` đúng 4 chữ số ASCII giữ leading zero, không cắt full phone, hỗ trợ Enter/paste/a11y, chặn submit trùng, không lưu vào URL/hash/`history.state`/storage.
- Tạo `PublicTrackingPage`, `PublicTrackingLayout`, `PublicShipmentOverview`, `PublicWelfareSummary`, `public-copy.ts`, `public-preferences.ts`, `public-tracking.css`: tái sử dụng `.v7-public`, Be Vietnam Pro, teal/gold, VI/EN và light/dark (`hr-lang`/`hr-theme`) không sửa Landing markup/behavior hay `initializeLanding`. Tích hợp trực tiếp `PublicJourneyMap` và `PublicJourneyTimeline` của Phase 3; bổ sung fit viewport khi resize riêng cho public trong `JourneyRouteMap`.
- Tạo single-owner polling controller (`public-tracking.controller.ts` + `usePublicTracking.ts`): lưu credential pair trong memory theo generation, poll 60s sau khi request hoàn tất chỉ khi `IN_TRANSIT` & `refresh.enabled`, không `setInterval`/overlap, manual refresh single-flight, `404` clear snapshot+pair và dừng, `429` tôn trọng `Retry-After`, network/5xx giữ snapshot đóng băng với backoff 60s–5 phút (hoặc `Retry-After` dài hơn), pause/resume khi ẩn tab, cleanup khi unmount/đổi đơn/`pagehide`, an toàn với React StrictMode.
- Shared package chỉ thêm `packages/shared/src/types/public-tracking.type.ts` và export barrel; không thêm dependency hay DB migration.
- Verification: `@my-project/shared` build PASS; frontend `npm test` PASS (9 script files; 12/12 `journey-presentation.test.cjs` + 14/14 `public-tracking.test.cjs`, 5/5 Customer HTML baselines khớp nguyên); frontend `tsc --noEmit && vite build` PASS; backend `pnpm --filter api test` PASS (245 PASS, 0 FAIL, 1 Redis SKIP) + `tsc --noEmit` PASS.
- Browser/WebGL verification: `apps/web/test/public-tracking.browser.cjs` PASS trên Edge headless + SwiftShader tại `http://127.0.0.1:5189/tracking` với synthetic fixture cô lập (kiểm tra strict form/Enter, chống duplicate submit, stale `accessToken` isolation, WebGL zoom/pan, resize mobile 390×844 không overflow, VI/EN, light/dark, 404/429/503, `pagehide`/reload reset, no-WebGL fallback, private `/dashboard` guard và Landing `#lf` giữ nguyên behavior trước Phase 5). Screenshots synthetic tại `apps/web/test-results/public-tracking-desktop.png` và `public-tracking-mobile.png`.
- Release gates còn lại: Redis/MySQL runtime integration, proxy topology/APM redaction, full/domestic geometry privacy coverage và live map tile provider/network runtime (browser test dùng local empty style để cô lập WebGL). Phase 5 (Landing & Customer Integration) chưa bắt đầu; dừng chờ phê duyệt.

**Phase 3 implementation (09/12/2026) — COMPLETED trong phạm vi presentation đã phê duyệt:**

- Tạo `trackmap/JourneyRouteMap.tsx` dùng chung và hai pure adapters trong `features/journey/`. CustomerRouteMap trở thành adapter mỏng; giữ source/layer IDs, paint, endpoint/truck icons, controls và viewport refresh policy cũ. CustomerTripMap fetching/60s refresh giữ nguyên, BaseMap/MapView/MapFallback không sửa.
- PublicJourneyMap chỉ nhận typed public map slice, không fetch/auth/store/polling. Support null/empty, single checkpoint, missing position và disconnected segments; planned/confirmed là các GeoJSON features riêng, không nối gap hoặc dựng geometry. Bounds chỉ lấy DTO coordinates; marker công khai không dùng icon xe chạy hoặc animation. PUBLIC_CHECKPOINTS_ONLY luôn có chú thích VI/EN; null/empty không suy ra chưa khởi hành. Provider colors có props override, không đổi Customer/global theme.
- JourneyEventList chia sẻ phần DOM danh sách sự kiện. Customer giữ nguyên helpers/header/progress/ETA semantics; public timeline dùng actual events và planned/actual timestamps riêng, không +1 ngày vào ETA, không staff/notes hoặc domestic customs. Contract chưa có event→waypoint link nên public check-in dùng title generic theo kind, không suy đoán tên mốc bằng timestamp.
- Shared package chỉ thêm `public-journey.type.ts` là map/timeline DTO slice và type export; không import API runtime vào frontend hoặc duplicate full backend schema. Public CSS scoped, dùng inherited/public variables; phần wrapper/theme đầy đủ thuộc Phase 4.
- Files mới:7 files `apps/web/src/features/journey/`, `trackmap/JourneyRouteMap.tsx`, shared DTO type,3 test/baseline files. Files sửa: CustomerRouteMap, CustomerJourneyTimeline, shared barrel, web test runner và plan này. Backend/auth/limiter/privacy/Driver/socket/router/Landing không sửa trong Phase 3.
- Verification: frontend `npm test` PASS (8 script files;12 targeted presentation tests PASS,0 FAIL,0 SKIP); Customer timeline khớp nguyên HTML baseline5 trạng thái trước extraction. Tests chạy renderer thật với provider doubles, single-point viewport, gaps, privacy/escaping, coverage VI/EN, private dependency boundaries và Customer compatibility. Đây là unit/SSR, chưa live browser WebGL/provider validation.
- Frontend `tsc --noEmit` + `npm run build` PASS; shared `npm run build` PASS. Vite có warning chunks>500kB, không phải build failure. Backend selected regression:127 tests,126 PASS,0 FAIL,1 Redis SKIP. Không chạy shared DB hoặc đọc secrets.
- Không blocker trong scope Phase 3; không database/dependency/migration/commit/push. Redis/MySQL integration, proxy/APM và full/domestic geometry privacy coverage vẫn release gates như Phase 2.1; không tuyên bố production-ready. Phase 4 chưa bắt đầu; dừng và chờ phê duyệt public page/API client/polling.

**Cập nhật Phase 2.1 (09/12/2026) — trạng thái hiện hành, thay thế map luôn null của Phase 2:**

- **PARTIAL**. Conditional map đã triển khai và fixture pass; chưa hoàn thành full/domestic map hoặc production verification. Không frontend/DB/dependency/migration/commit/push.
- Thêm `public-tracking-map.ts`; sửa public repository/service/schema/routes, hai test files và plan. Wiring app/index/services của Phase 2 giữ nguyên. Reuse pure routePlanSchema/routeInputKey; không gọi private Customer service, external routing, route cache hoặc trip_positions.
- Map khác null khi Order→Trip đúng scope, approved route/version/audit nhất quán, một representative leg và có BORDER waypoint khớp chính xác `border-gates.ts` về code/chiều/tọa độ công khai. Revision phải khớp SAVE_ROUTE_PLAN count; latest saved canonical snapshot/inputKey/time và REVIEW_PLAN phải khớp approval. Canonical comparison chịu được MySQL JSON key ordering.
- Publish catalog labels/coordinates; origin/destination chỉ country label với tọa độ null. Chỉ copy stored edges có hai vertex công khai và hai waypoint liền nhau, deduplicate; không nối qua điểm ẩn, snap hoặc nội suy. Unknown geometry bị bỏ nhưng vẫn có point-only map. `coverage=PUBLIC_CHECKPOINTS_ONLY` tránh hiểu nhầm toàn tuyến. Confirmed edges cần check-in đúng cả hai đầu; marker là mốc công khai xác nhận gần nhất, đứng yên khi không có evidence mới.
- **Coverage blocker còn thật:** source không có privacy provenance cho domestic/private endpoints/REST_STOP và geometry ngoài catalog anchors. Chúng vẫn bị ẩn/map:null theo từng đơn; không tuyên bố full map hoàn thành. Tối thiểu cần catalog/config public anchors được review và evidence geometry được phép publish trước khi mở rộng, không tự đổi schema.
- Approval review: OrdersService.review chỉ PENDING; cancellation chỉ sửa status, Specialist rejection chỉ sửa status/note; chưa thấy luồng hợp lệ đổi reviewed_at/by hoặc Trip.planned_by sau approval. Giữ predicate, không nới quyền bằng giả định.
- IP giữ socket peer; test production-mode XFF spoofing, mapped IPv4 và IPv6 /56 pass. Proxy/NAT vẫn chia quota theo peer; cần xác nhận topology/feature-local adapter trước release, không sửa global trust proxy.
- Exception/abort HTTP tests chứng minh settlement sau khi work kết thúc; không ghi response vào destroyed socket. Process chết/work treo được bound bằng logical window≤15phút; physical hash TTL30phút khi inactive. Hash đang active có thể giữ expired field nhưng field không còn chiếm quota sau logical expiry. Redis suite bổ sung interruption/expiry/recovery assertions, **chưa chạy trên Redis thật**.
- **Verification:127 tests,126 PASS,0 FAIL,1 SKIP**; riêng public file20 PASS (7 map/repository cases). Auth/tracking/map/lifecycle regression pass; typecheck và API build PASS. Redis/mysqld binary không có trong PATH, Docker daemon chưa chạy; không cài/start infrastructure hoặc dùng shared data/.env. Runtime Redis atomic/TTL và MySQL8 metadata/query/audit/phone/welfare integration giữ release gates.
- **Phase 3 chưa bắt đầu**. Có thể đề nghị frontend làm song song theo partial-map contract, nhưng còn cả runtime gates và quyết định privacy coverage, không chỉ thiếu môi trường Redis/MySQL.

Exact command từ repository root khi đã có redis-server trên PATH:

```powershell
$env:PUBLIC_TRACKING_REDIS_SERVER = (Get-Command redis-server -ErrorAction Stop).Source
node --test apps/api/test/public-tracking-redis.test.cjs
```

Nếu binary ngoài PATH, gán biến trên bằng absolute path của executable có sẵn. Suite tự spawn owned Redis trên random localhost port, persistence off, kiểm process ID, chỉ dùng test namespace `public-tracking:{lookup}:v1`; không FLUSHALL/FLUSHDB hoặc application .env/shared Redis.

**Lịch sử implementation Phase 2, trước Phase 2.1 (09/12/2026):**

- Đã tạo5 file module `apps/api/src/features/public-tracking/` và2 file tests; chỉ wire thêm tại `app.ts`, `index.ts`, `shared/config/services.ts`. DTO/Zod schema nằm local trong feature để không đổi shared package hoặc frontend.
- API thực tế: duy nhất POST `/api/v1/public/tracking/lookup`, strict `{orderCode,phoneLast4}`, normalize mã ASCII, suffix nguyên string4digits; strict outbound schema, lỗi400/404/429/503 chung, privacy headers kể cả parser error. Không JWT/session/private Customer API.
- Mandatory phone review: targeted read xác nhận Orders save ghi JSON, chưa có bằng chứng đổi authority. Giữ column-first; invalid primary từ chối; chỉ fallback khi column NULL/empty. **Nếu cả hai nguồn hợp lệ nhưng normalized digits khác nhau, từ chối toàn bộ**, kể cả suffix trùng. Chỉ bỏ formatting, không tự quy đổi local/international dial prefix; khác canonical digits fail closed. Không reconcile/backfill.
- Approval: audit ORDER/REVIEW PENDING→APPROVED, actor=reviewed_by, coordinator=Trip.planned_by, Order→Trip từ server. reviewed_at phải trước audit tối đa5phút (notify/audit là các query sau recordReview trong cùng transaction); missing/malformed/conflicting/duplicate approval fail closed. Legacy/terminal dùng cùng policy; DRAFT/PENDING/NEED_INFO không được phép.
- Projection: labels chỉ tên quốc gia, milestones/check-ins là tiêu đề template không raw label. Check-ins phải thuộc approved plan/current waypoint và xảy ra sau approved_at. **Map hiện luôn null**: schema không có public-visibility provenance để chứng minh stable endpoints/private stops/geometry an toàn; không đọc geometry hoặc device GPS, không route-cache writes. Đây là fallback an toàn được scope cho phép; planned/confirmed geometry và marker chưa được publish. Thêm `eventsTruncated:boolean` để khai báo giới hạn200 events.
- Welfare: latest eligible published report theo horse, logged_at/sent_at/id, SENT+send_to_customer, cùng Order/Trip/horse, bỏ original khi có correction published cùng scope. Không report→NOT_REPORTED; partial/attention không bị mặc định STABLE. Không report details/notes/vitals/ảnh.
- Limiter: Redis client hiện có được inject, serverless lazy-connect một lần khi public lookup; không memory fallback. Lua atomic admission giữ reservation UUID riêng trước DB; settlement chỉ hoàn reservation của request đó, chống refund nhầm khi retry. Tổng60/min/IP; failed10/min/IP,5/15min/code,5/15min/IP+code; success2/min/IP+code; success không reset failures. Fixed slots tối đa28.672 hash fields, pending entries từng bucket cũng bounded, logical window expiry + Redis TTL30phút. Store hỏng→503.
- Khác proposal cooldown ban đầu: implementation dùng **remaining fixed quota window**, tối đa15phút, làm cooldown/Retry-After; không thêm chuỗi progressive30/60/120s. Denied retries không gia hạn cửa sổ/khóa Order. Counter reservations có thể tạm hạn chế concurrent legitimate requests; success chỉ hoàn phần của chính request đó.
- Public IP hiện dùng socket peer + IPv6 /56; không tin XFF hoặc trust-proxy=1 chưa xác minh. Behind proxy/NAT sẽ chia quota theo peer. Phải xác minh edge topology trước release rồi mới quyết định adapter trusted-client-IP; không sửa global proxy/private limiter.
- Verification: targeted backend/regression run **118 tests:117 PASS,0 FAIL,1 SKIP**. Real-Redis concurrency/replay/window/TTL suite đã viết nhưng skip vì không có isolated redis-server executable; Docker daemon không chạy và distro hiện tại không có binary. Fixture tests có timing sampling, không chứng nhận timing với live DB. Typecheck `tsc --noEmit --incremental false` và API `npm run build` đều PASS. Loopback HTTP chạy ngoài sandbox sau lỗi EACCES; chỉ fixtures/mocks, không shared data.
- **Database changes NO**. Runtime MySQL metadata/queries chưa xác minh vì chưa có môi trường truy cập được chỉ định; tiếp tục dựa SQL snapshot đúng scope. Không migration/config secrets/dependency mới. Build chỉ sinh dist ignored.
- **PARTIAL / release gates:** còn thực thi real Redis atomic/concurrency suite, MySQL8 metadata/query integration và audit/data coverage, proxy topology/APM redaction; map chỉ null cho tới khi có geometry public đủ evidence. Không tuyên bố production-ready. Phase 3 chưa triển khai, chờ phê duyệt riêng.

Quy ước: **[SRC]** đối chiếu source; **[PROPOSED]** chưa triển khai; **[DECIDED]** phạm vi đã chốt; **[UNKNOWN]** chưa có bằng chứng runtime. Line anchors là điểm bắt đầu tham khảo, không chứng nhận database đang chạy khớp SQL snapshot.

## 1. Feature Overview

Recipient nhập **Mã đơn + 4 số cuối điện thoại người nhận** để xem snapshot chỉ đọc: trạng thái, tuyến dự kiến, điểm đã xác nhận/điểm tiếp theo, timeline, ETA có nguồn và welfare tổng hợp được phép chia sẻ. Không tài khoản/login/OTP/email/password, credential mới, JWT hoặc token phiên public. Người gửi tự chia sẻ mã đơn và hướng dẫn dùng điện thoại Recipient.

Chỉ một endpoint `POST /api/v1/public/tracking/lookup`. Cặp thông tin được kiểm tra lại với dữ liệu hiện hành ở mọi request, kể cả polling. Đổi điện thoại Recipient chính thức làm cặp cũ hết hiệu lực ở request tiếp theo. Không nhận ID Order/Trip từ client.

Tên map “Bản đồ hành trình”; marker là mốc/check-in xác nhận gần nhất, đứng yên nếu chưa có mốc mới. Không nội suy chuyển động, badge Live GPS, đọc `trip_positions`, Socket.IO hoặc thay Driver GPS pipeline. Planned route và đoạn đã xác nhận phải được phân biệt; đoạn xác nhận không phải vệt GPS thực tế.

## 2. Confirmed Business Requirements and Business Rules

| ID | Quyết định hiện hành |
|---|---|
| BR-PTR-01 | Không tài khoản/login; Recipient chỉ đọc, không thêm User/role hoặc xác nhận nhận ngựa. |
| BR-PTR-02 | Chỉ Order Code và suffix của **Recipient**; không Customer/Driver phone. |
| BR-PTR-03 | Giữ numbering VCN hiện có, không sinh credential riêng. |
| BR-PTR-04 | Mỗi request kiểm tra cặp thông tin, approval evidence và order scope. |
| BR-PTR-05 | DTO allowlist; không PII, cả full/masked phone, tài chính, pháp lý, ghi chú, ảnh hoặc report chi tiết. |
| BR-PTR-06 | Progress/timeline/completed route chỉ từ milestone/check-in thực và plan đã duyệt. |
| BR-PTR-07 | Welfare chỉ report được công bố; thiếu dữ liệu không mặc định Normal. |
| BR-PTR-08 | Map theo mốc, không actual device coordinates/streaming. |
| BR-PTR-09 | Không Recipient write APIs. |
| BR-PTR-10 | Bắt buộc giới hạn IP, mã đơn, IP+mã đơn và failed attempts. |
| BR-PTR-11 | Customer copy Order Code hiện có; không code card/API mới. |
| BR-PTR-12 | VN→VN, VN↔KH, VN↔CN; không transit; domestic không border events. |
| BR-PTR-13 | Server resolve duy nhất Order→Trip; không hành trình ngoài đơn. |
| BR-PTR-14 | Chia sẻ presentation/model an toàn; giữ adapters authorization riêng. |
| BR-PTR-15 | Network lỗi giữ snapshot đóng băng + thời điểm; không giả vị trí/ETA. |
| BR-PTR-16 | Poll 60s sau request kết thúc khi IN_TRANSIT; stop terminal/404/unmount/đổi đơn. |
| BR-PTR-17 | Không gửi địa chỉ riêng tư/private waypoint tới public hoặc map provider. |
| BR-PTR-18 | Customer Tracking behavior giữ nguyên. |
| BR-PTR-19 | Customer nhập Recipient, Manager review bằng UI hiện có; không approval hook mới. |
| BR-PTR-20 | `.v7-public`, Be Vietnam Pro, teal/gold, VI/EN, light/dark. |
| BR-PTR-21 | Không mock dữ liệu; nguồn thiếu thì hiển thị thiếu hoặc bỏ map. |
| BR-PTR-22 | Legacy được phép nếu code, Recipient phone và approval evidence hợp lệ. |

## 3. Existing Frontend Design System

### 3.1. Hai phạm vi theme phải phân biệt

**[SRC]** `theme-tokens.ts`/`AntDesignProvider` là theme chung workspace: Segoe UI/Arial; brand `#193e32`, hover `#2c5846`, accent `#b09050`, background `#fbfaf6`, surface `#fffefa`, border `#d7dcd1`, success `#275338`, error `#a32d28`, radius4px/control44px. Ant Design locale `vi_VN`, dayjs `vi`, primary button shadow none.

**[SRC] Landing Page dùng theme riêng có sẵn `.v7-public`, không dùng palette workspace làm palette chính:**

| Thuộc tính public | Giá trị source |
|---|---|
| Font | `"Be Vietnam Pro",system-ui,sans-serif`, Google Fonts import400/500/600/700/800; headings inherit |
| Brand | `--navy:#0b3b42`, `--navy2:#14606a` |
| Accent | `--gold:#f4b942`, `--gold-d:#a86a00`; button hover `#ffd27a` |
| Light | bg `#f6faf9`, card `#fff`, ink `#0d2a2e`, muted `#546d71`, line `#d8e6e6`, soft `#e7f1f1` |
| Dark | bg `#061416`, card `#0c2326`, ink `#e8f4f4`, muted `#96b4b7`, line `#1a3a3e`, soft `#08191b` |
| Container/header | `.wrap` max1180px, padding28px; portal hiện max1440px; sticky header72px |
| Button/input | `.btn`: padding13×26px, radius12px, font700/15px; input padding15×18px, radius12px, border1.5px; focus gold |
| Card/portal | Card radius24px/padding32px; portal radius32px, shadow `0 30px 70px -40px #12392c88`; gaps14/22/24px tùy layout |
| Typography | Logo20px/800; public card heading21px; section heading clamp30–44px; form label13.5px/600; mô tả15–17px |
| Responsive | Public960px và520px; wrap mobile16px. Customer embedding có760px; không lấy breakpoint workspace làm quy tắc mới cho toàn site |
| Motion | Có `prefers-reduced-motion`; không chạy animation mô phỏng xe của hero trong tracking thật |

**[SRC]** LandingMarkup chứa header/footer inline; chưa có PublicLayout tái sử dụng độc lập. `PublicSymbols` + `BrandLogo` và inline SVG là icon hệ public; Customer components có Ant Design icons. Không cần icon package mới.

**[SRC]** Landing có VI/EN và light/dark trong `landing-v7.behavior.js`, lưu `hr-lang`/`hr-theme`. Đây là dictionary và DOM text walker cục bộ, không phải React i18n provider chung. Không gọi nguyên `initializeLanding` trên trang Tracking: hàm giả định có `#lf`, pricing và flow DOM, cleanup cũng chạm `#lf`.

### 3.2. Đề xuất áp dụng

**[PROPOSED]** PublicLayout dùng `.v7-public`, CSS variables/font hiện có, tách header/footer nguyên kiểu để dùng cho cả Landing và `/tracking`. Nội dung mới dùng `.btn`, input/card conventions, không dùng `.customer` wrapper chỉ để kéo cả workspace CSS. Status/timeline dùng data model trình bày nhỏ và CSS class shared, public wrapper ánh xạ vào token `.v7-public`; không sửa global `themeTokens`.

Tách riêng logic theme/language cần cho public chrome thành hook nhỏ; giữ dictionary keys/behavior Landing, bổ sung VI/EN cho text Tracking. Không áp text walker lên mã, DTO, tọa độ hoặc nội dung được làm mới. Trang mới dùng React text an toàn. Links section từ Tracking về `/#tra-cuu`/`/#dich-vu`; link page dùng React Router `/tracking`, không nhầm với cơ chế `#/...` giả lập trong markup cũ.

Loading dùng PageLoader/Suspense hiện có cho lazy page, form dùng pending feedback tại chỗ; MapView/MapFallback cho disabled/WebGL/network. Empty/error không kéo chức năng cần đăng nhập: public API client riêng để401 không tự chuyển `/login`. Map loader20 giây và khả năng retry đang có ở BaseMap được giữ.


## 4. Existing Customer Tracking Implementation

[SRC] `CustomerTracking.tsx` kết hợp data/timeline/map; `CustomerTripMap.tsx` và `CustomerRouteMap.tsx` là các điểm reuse presentation. Private Axios có JWT interceptor và redirect login khi 401. Root AuthProvider/App có account bootstrap và private notification chrome. Không đưa public lookup vào client/bootstrap bắt buộc login.

[PROPOSED] Public entry tách khỏi account bootstrap; chỉ thay composition nhỏ cho entry public, không sửa lỗi RE-001 hoặc đổi các private guards. Customer giữ nguyên endpoints, timers, quyền, controls và luồng thao tác. Nếu tách renderer đòi đổi behavior, dừng phần extraction và dùng adapter trình bày tối thiểu cho public.

## 5. Existing Journey Map Data and Refresh Architecture

[SRC] `getTripMapLegs(tripId)` đọc legs/locations và approved route plan; fallback route plan có thể lặp toàn geometry trên nhiều legs. Không copy thẳng output này làm public response. Scope bắt đầu từ Order đã xác thực, chọn Trip qua `trips.order_id` UNIQUE, sau đó giới hạn mọi legs/milestones/check-ins/reports bằng Trip/Order đó. Một Order không được trả các chuyến khác của Customer/vehicle.

[PROPOSED] Chỉ publish route plan có trạng thái duyệt và version tương ứng; map một plan/version một lần, không nhân geometry theo leg. Waypoints và milestone phải map rõ với approved plan. Không suy ra completed chỉ vì thời gian dự kiến trôi qua hoặc leg có cùng geometry. Không map được dữ liệu legacy thì giữ overview/timeline đã chứng minh, trả `map:null` hoặc thiếu segment; không đoán hoặc tự lưu/cập nhật route cache trong read endpoint.

Tọa độ chỉ từ checkpoint/planned route an toàn, không device GPS. Origin/destination là vị trí công khai hoặc locality đã được chuẩn hóa; không publish exact stable/nhà riêng chỉ bằng cách đổi label. Bỏ private stop và phần geometry tiết lộ địa điểm đó; nếu không tách an toàn được thì ẩn map. Map provider chỉ nhận geometry/coordinates đã được duyệt an toàn, không input tra cứu, phone hoặc free-text booking addresses. Zoom/pan/fallback giữ sẵn có.

## 6. Reusable Components

| Thành phần | Cách reuse |
|---|---|
| Landing `#tra-cuu` / public-customer-portal | Giữ form hai input, layout, responsive và Enter/loading; đổi handler và label. |
| PublicSymbols, BrandLogo, header/footer, `.v7-public` | Tách chrome nhỏ nếu cần; giữ theme, VI/EN và light/dark. |
| BaseMap / MapView / MapFallback | Reuse renderer/zoom/pan/WebGL fallback; không truyền private tracking payload. |
| CustomerRouteMap, timeline | Chỉ tách model/renderer thuần nếu regression chứng minh không đổi Customer behavior. |
| BookingContacts / OrderIntakeDetail | Dùng trường Recipient và review hiện tại; không thêm workflow hay issuer. |
| Orders/tracking repositories | Query read-only tối thiểu + projection mới; không gọi nguyên service Customer trả payload rộng. |

## 7. Proposed Landing Page Integration

[SRC] Landing đã có form hai ô. `LandingMarkup.tsx` đang ghi “4 số cuối SĐT người đặt”, placeholder mã BK; `landing-v7.behavior.js` bắt Enter/submit, kiểm bốn số rồi gọi callback. `LandingPage.tsx` hiện yêu cầu account, so suffix `account.phone` rồi gọi private orders API. Đây là behavior phải thay riêng cho lookup public.

[PROPOSED] Giữ section `#tra-cuu`, portal, form layout và loading; đổi label thành “4 số cuối SĐT người nhận” / “Last 4 digits of recipient phone”, ví dụ Order Code theo VCN. Dùng shared `PublicLookupForm` cho Landing và `/tracking`, không dựng block thứ hai trên Landing. Không phụ thuộc account/role, không redirect login, không gọi private orders hoặc so Customer phone. Bỏ trim suffix trong handler hiện tại để chấp nhận chính xác bốn ASCII digits; mã đơn được trim/uppercase có kiểm soát.

Landing chuyển cặp input qua memory consume-once trong cùng SPA, rồi xóa handoff; `/tracking` xác thực bằng POST. Không URL params/hash, router history.state, local/sessionStorage hoặc persistent cache. Reload/direct open `/tracking` yêu cầu nhập lại; không tự lấy mã từ URL cũ. Xóa input memory khi đổi đơn/unmount/pagehide; không analytics form capture. Theme/language preferences có thể giữ storage hiện có, tuyệt đối không thêm cặp tra cứu vào đó.

Customer: nếu thiếu thao tác copy, thêm icon inline cạnh Order Code hiện có, chỉ copy mã; helper “Chia sẻ mã đơn; người nhận dùng 4 số cuối số điện thoại người nhận để tra cứu”. Không copy phone/pair hoặc render phone suffix. Manager review Recipient hiện tại đủ cho phạm vi này, không thay approval transaction.

## 8. Proposed Public Tracking UI Layout and States

`/tracking`: public header/footer → form hai ô → overview → Bản đồ hành trình + legend → timeline → welfare tổng hợp. Responsive desktop/tablet/mobile, keyboard/Enter/paste/focus và accessibility cho label/error. State: idle, validating, initial-loading, unavailable, ready, map-unavailable, stale-network, throttled, terminal. Initial loading không dùng dữ liệu mẫu.

404: xóa snapshot, ngừng polling và hiển thị đúng thông báo chung. Network/5xx: giữ snapshot của đúng cặp đang xem, timestamp lần thành công và nhãn “Chưa thể cập nhật”, backoff hữu hạn; không tự tăng progress/di chuyển marker. 429: giữ snapshot với cảnh báo, ngừng auto refresh tới `Retry-After`; không thử xoay credential/IP. Đổi input chưa submit không gắn snapshot cũ với mã mới; submit cặp mới xóa snapshot cũ ngay. Terminal hiển thị lịch sử an toàn, polling dừng.

## 9. Proposed Shared Map Architecture

Public POST adapter → safe snapshot/model → shared presentation (map/timeline/status) trong public chrome. Private Customer adapter vẫn dùng cơ chế sẵn có. Không chuyển auth, polling, private contacts hay mutation controls vào component thuần.

Chỉ geometry approved, waypoint an toàn và mốc có evidence đi vào public model. Render keys là sequence/type theo snapshot, không DB IDs. Khử trùng geometry, sort event ổn định, tôn trọng coordinate order [lng,lat]; marker lấy checkpoint đã xác nhận gần nhất. Không dùng time-based estimate trong `trackmap.build.ts` làm vị trí public. Planned/upcoming/confirmed có legend riêng; zoom/pan không làm phát sinh private API.

## 10. Existing Backend Services and Repositories — Targeted Verification

| Hạng mục | Evidence / kết luận Phase 1 |
|---|---|
| Order Code | `order-code.ts`: ngày Asia/Ho_Chi_Minh; `VCN-YYYYMMDD-NNNN`, sequence bốn số, tối đa 9999/ngày, dài 17. Không đổi numbering. |
| Type / index | SQL snapshot `orders.order_code VARCHAR(20) NOT NULL`, collation utf8mb4_unicode_ci, UNIQUE `uq_orders_order_code`. Runtime schema chưa truy vấn. |
| Trip scope | UNIQUE `uq_trips_order_id`; repositories truy vấn legs theo trip_id. Không lookup theo Customer/vehicle. |
| Recipient đọc | `tracking.repository.ts:getTripContacts`: `COALESCE(NULLIF(o.recipient_phone,''), NULLIF(JSON_UNQUOTE(JSON_EXTRACT(o.booking_details,'$.recipient.phone')),''))`. |
| Recipient ghi | Orders save lưu `booking_details`; không thấy writer `orders.recipient_phone` trong orders feature. Vì vậy dữ liệu cột cũ có thể khác JSON; không tự reconcile trong feature này. |
| Validation phone | Booking contact schema chỉ trim/max length, không chứng minh phone hợp lệ; chưa thấy shared normalizer phù hợp trong phần source liên quan. |
| Approval | `OrdersService.review` chỉ PENDING; khi APPROVED tạo Trip, recordReview và audit ORDER/REVIEW với new_value.status=APPROVED trong cùng transaction. |
| reviewed_at | recordReview ghi cả APPROVED, NEED_INFO, REJECTED; reviewed_at/by riêng lẻ không chứng minh từng approve. |
| Limiter | Helper hiện dùng express-rate-limit memory store mặc định, các ngưỡng IP1000/user300/auth30; chưa có counters public theo mã/IP+mã/failed attempts. |
| Proxy | `app.ts` hiện trust proxy=1 ở nhánh cấu hình tương ứng; phải kiểm topology khi release, không tin header X-Forwarded-For trực tiếp. |

**Recipient source priority [DECIDED theo reader hiện có]:** (1) `orders.recipient_phone` nếu khác NULL và chuỗi rỗng; (2) chỉ khi cột đó thật sự thiếu (NULL/empty), dùng `booking_details.recipient.phone`. JSON absent/null/empty là thiếu. Non-string, whitespace-only, ký tự lạ hoặc phone invalid ở nguồn đã chọn → từ chối; không thử nguồn tiếp theo đến khi khớp. Không union/OR mọi phone, không fallback Customer/Driver/actual handover phone. Nếu muốn đổi authority sang JSON trước phải là quyết định riêng, không ngầm thay trong Phase 2.

**Normalization [PROPOSED]:** không sửa dữ liệu hoặc validation booking toàn cục. Input `phoneLast4` là string match `^[0-9]{4}$` nguyên vẹn; không coercion, không trim, không full phone, giữ `0012`. Stored phone: chọn đúng một nguồn trước; trim mép, chỉ chấp nhận ASCII digits, một `+` ở đầu tùy chọn, spaces/hyphens và ngoặc cân bằng cho formatting. Reject letters/extensions như `ext`, `x123`, Unicode digits, dấu + giữa chuỗi, ngoặc sai hoặc text khác. Chỉ sau allowlist/grammar mới bỏ formatting và optional leading `+`, kiểm độ dài số 8–15 digits (local/international VN/KH/CN), lấy bốn số cuối dưới dạng string. Ví dụ `+84 (90) 123-0012` → `0012`; `0901230012 ext 9` → unavailable. Đây là kiểm tra định dạng giới hạn, không khẳng định số đang hoạt động. Không blind replace mọi non-digit; format lạ fail closed và cần sửa dữ liệu qua workflow hiện có.

**Approval eligibility [PROPOSED cụ thể]:** cần audit `entity_type='ORDER'`, entity_id đúng Order, action='REVIEW', old_value.status='PENDING', new_value.status='APPROVED', actor/time hợp lệ và liên kết Trip/review nhất quán với luồng transaction đã xác minh. Parse JSON an toàn (malformed → không evidence). Không đòi actor vẫn mang role hiện tại vì vai trò có thể đổi; không tự suy ra quyết định từ reviewed_at, current terminal status hoặc chỉ có Trip. Nếu dữ liệu legacy không có audit rõ quyết định hoặc evidence mâu thuẫn, fail closed; không backfill/giả lập approve.

| Current status | Chính sách |
|---|---|
| APPROVED/PREPARING/READY/IN_TRANSIT/DELIVERED | Cần đúng cặp + bằng chứng từng APPROVED nêu trên. |
| CANCELLED/REJECTED | Chỉ safe history nếu có cùng bằng chứng approval trước đó; chưa từng approve → unavailable. |
| DRAFT/PENDING/NEED_INFO, unknown | Luôn unavailable, kể cả suffix đúng. |

Legacy không bị chặn chỉ vì cũ: code hiện có hợp lệ, official Recipient phone hợp lệ và evidence đủ thì được tra cứu. Không tự cấp/backfill credential. Nếu runtime cho thấy evidence hiện có không đủ cho toàn bộ dữ liệu cần phục vụ, báo blocker, không nới predicate hay tự đổi schema.

## 11. Proposed Public API Contract

### 11.1. Một endpoint, không phiên public

`POST /api/v1/public/tracking/lookup`, JSON Content-Type, body size nhỏ, strict object chỉ gồm:

```json
{"orderCode":"VCN-20261209-0001","phoneLast4":"0012"}
```

`orderCode`: string, trim mép/uppercase ASCII, tối đa20 ký tự, allowlist chữ số/chữ ASCII/dấu gạch ngang; so khớp chính xác qua UNIQUE index với bind parameters, không substring search. Format generator hiện tại là VCN-YYYYMMDD-NNNN; không tự đổi numbering hay chặn mọi legacy code chỉ vì khác mẫu generator nếu vẫn là mã hiện hữu hợp lệ. Format bất thường ngoài grammar/length cần xác minh trước mở rộng, không query wildcard. `phoneLast4`: nguyên string đúng `^[0-9]{4}$`, không trim/coerce. Reject unknown keys (`orderId`, `tripId`, `customerId`, nested filters…), full phone hoặc thiếu trường bằng 400 validation không chứa input. Input schema và output schema độc lập.

404 cho không có Order, sai suffix, thiếu/invalid official phone, không eligible hoặc evidence không đủ, cùng status/body:

```json
{"code":"TRACKING_UNAVAILABLE","message":"Không tìm thấy vận đơn hoặc thông tin tra cứu không chính xác."}
```

Không field errors tiết lộ “đúng mã/sai phone/chưa duyệt”. 429 chỉ thông báo chung và `Retry-After`, không nêu counter nào vượt ngưỡng. Limiter store unavailable → generic503 fail closed, không trả snapshot. Không issue JWT/access/refresh/session token, không thêm GET/owner/revoke/rotate endpoints.

Pipeline: trusted-IP admission + strict schema → normalized-code/IP+code quotas → indexed Order lookup và cùng nhánh projection tối thiểu → chọn một phone source/normalize/constant-time compare bốn bytes (dummy value khi thiếu) → approval/scope → atomic failure accounting hoặc success lane → explicit safe projection + outbound validation. Tránh early return tiết lộ Order tồn tại, dùng bounded query pattern, không trả contacts trước auth. So sánh fixed-length không đảm bảo toàn endpoint constant time; Phase 2 cần kiểm chênh lệch 404 giữa các lý do, không hứa loại bỏ hoàn toàn timing oracle hoặc chỉ thêm random sleep.

### 11.2. Snapshot allowlist

```ts
type PublicTrackingSnapshot = {
  schemaVersion: 1;
  status: 'APPROVED'|'PREPARING'|'READY'|'IN_TRANSIT'|'DELIVERED'|'CANCELLED'|'REJECTED';
  international: boolean;
  origin: {country:'VN'|'KH'|'CN';label:string};
  destination: {country:'VN'|'KH'|'CN';label:string};
  horseCount: number;
  plannedDepartureAt: string|null; actualDepartureAt: string|null;
  plannedArrivalAt: string|null; actualArrivalAt: string|null;
  deliveredAt: string|null; lastTrackingUpdateAt: string|null; fetchedAt: string;
  map: {
    coverage: 'PUBLIC_CHECKPOINTS_ONLY';
    plannedSegments: Array<{key:string;coordinates:[number,number][]}>;
    confirmedSegments: Array<{
      key:string;coordinates:[number,number][];confirmedAt:string;
      evidence:'MILESTONE'|'CHECKIN';
    }>;
    waypoints: Array<{
      key:string;sequence:number;kind:'ORIGIN'|'REST_STOP'|'BORDER'|'DESTINATION';
      label:string;lat:number|null;lng:number|null;
      confirmedAt:string|null;borderStage?:'ARRIVED'|'CLEARED';
    }>;
    position: {lat:number;lng:number;confirmedAt:string;label:string}|null;
  }|null;
  progress: {step:number;label:string};
  events: Array<{
    key:string;at:string;title:string;
    kind:'DEPARTED'|'ARRIVED_AT_STOP'|'CUSTOMS_CLEARED'|'DELIVERED'|'WAYPOINT_CHECKIN';
  }>;
  eventsTruncated: boolean;
  welfare: {
    state:'NOT_REPORTED'|'REPORTED_STABLE'|'ATTENTION'|'PARTIAL';
    reportedCount:number;notReportedCount:number;attentionCount:number;
    lastReportedAt:string|null;
  };
  delay: {kind:'SCHEDULE_OVERDUE';since:string}|null;
  refresh: {enabled:boolean;intervalSeconds:60};
};
```

Không spread private object; outbound schema strict và constructors chọn từng field. Không phone (kể cả masked/suffix), tên người nhận/người gửi/Driver, Customer IDs/Trip IDs/horse IDs, legal/finance/notes/report/ảnh/vitals/attachments/actual device coordinates. Mã hiển thị lấy từ input memory, không lặp cặp input trong response. Keys chỉ theo sequence/kind, labels từ locality/catalog an toàn hoặc template; không free-text route note/booking address. Coordinates chỉ checkpoint/geometry an toàn theo mục5. Plan chưa approved hoặc không kiểm chứng được scope → map null; không phải mặc định publish mọi plan.

`refresh.enabled=true` chỉ khi IN_TRANSIT và cặp còn hợp lệ; các trạng thái khác false. Bound tối đa5000 geometry coordinates,25 waypoints,200 timeline events; nếu vượt trả phần an toàn có giới hạn và nhãn rút gọn được khai báo bằng field schema trước triển khai, không âm thầm giả đầy đủ. Mọi số/thời gian/country phải validate; thiếu nguồn trả null/empty có label thiếu, không tự suy actualArrivalAt=deliveredAt.

### 11.3. Welfare và delay

Chỉ report `status=SENT` và `send_to_customer=1`, thuộc đúng horses/Order/Trip được phép; lấy latest published report mỗi horse hiện hành, loại superseded public correction nếu source biểu diễn được. Coverage tính theo toàn bộ horse set, không LIMIT200 reports rồi suy thiếu. Không đọc/trả attachments/notes/raw vitals/staff trong projection public.

Không report → NOT_REPORTED. OFF_FEED/STRESSED/CLIMATE_CHANGE → ATTENTION; đủ coverage toàn bộ STABLE → REPORTED_STABLE (“Các báo cáo gần nhất ghi nhận ổn định”); có report ổn định nhưng thiếu coverage → PARTIAL. Không khẳng định trạng thái sức khỏe liên tục. Nếu correction/source không phân biệt được đáng tin, giữ dữ liệu thiếu và báo hạn chế, không sửa RE-020. Delay chỉ structured schedule-overdue có timestamp, không raw warning/note.

## 12. Public HTTP Polling Lifecycle

1. Submit: validate, tăng generation, abort request cũ, clear timer/snapshot cũ; giữ một immutable credential pair trong memory cho generation mới.
2. POST ban đầu bằng public client riêng: không JWT interceptor/401 login redirect, không credential headers hoặc private cookies tùy ý. Server không dựa vào account/cookie để cho phép lookup.
3. Sau khi request hoàn tất, nếu generation còn hiện hành, snapshot IN_TRANSIT và refresh enabled, dùng một timeout60s. Không setInterval hoặc overlap; poll gửi lại đúng body pair, backend reverify hoàn toàn.
4. Response cũ/abort không được ghi snapshot hoặc tạo timer; đổi đơn/unmount/pagehide xóa timer, abort và xóa handoff/credentials. Manual refresh hủy timeout trước, chạy cùng single-flight controller; không bypass limiter.
5. Terminal hoặc trạng thái không IN_TRANSIT: không tạo timer. 404 clear snapshot/pair đang xác thực và stop; người dùng nhập lại. 400 không retry tự động. 429 respect Retry-After; không request sớm hơn thời điểm đó. Network/5xx khi snapshot gần nhất là IN_TRANSIT: giữ snapshot đóng băng có timestamp và backoff tối thiểu60s, tăng tối đa5 phút. Initial fetch chưa biết status thất bại thì chỉ hiện retry thủ công; trạng thái khác và terminal không tự restart polling.
6. Không ghi pair vào URL/history.state/storage/analytics hoặc error/telemetry. Không marker mới nếu chưa có mốc. Reload nhập lại. Thay Recipient phone trên server chỉ ảnh hưởng pair tại request kế tiếp; không public push event.

## 13. Lookup Security and Access Policy

### 13.1. Threat model và giới hạn bắt buộc

VCN predictable + suffix tối đa10.000 tổ hợp là bảo vệ yếu. Không gọi là mạnh hoặc tương đương login. Không thể loại bỏ hoàn toàn distributed guessing hay targeted denial-of-service bằng cơ chế này; rate limiting, giảm dữ liệu và scope là điều kiện bắt buộc, không tùy chọn.

| Chiều | Baseline đề xuất |
|---|---|
| Tổng request / trusted IP | 60/phút, áp dụng cả mã không tồn tại, success và malformed requests. |
| Failed lookup / trusted IP | 10/phút; invalid form cũng tiêu tốn budget chống abuse. |
| Failed lookup / normalized Order Code | 5/15 phút, **kể cả mã không tồn tại**, chia sẻ giữa các IP. |
| Failed lookup / IP + normalized Order Code | 5/15 phút. |
| Successful refresh | Lane riêng, tối đa2/phút/IP+code để hỗ trợ một manual refresh; vẫn chịu tổng60/phút/IP, không tăng failed counters. |

Counters atomic, TTL hữu hạn, key cardinality/bộ nhớ giới hạn; normalized code dùng cùng canonicalization cho lookup và limiter, có thể digest key tránh raw code trong store/metrics (không phải credential storage). Không dùng phoneLast4 hoặc pair trong limiter keys/logs. Invalid/overlength code đi vào bounded invalid bucket và IP quota, không tạo vô hạn keys. Successful lookup **không xóa/reset** failed counters; cửa sổ hết hạn tự giải phóng.

Vượt failure threshold: cooldown tạm có `Retry-After`, progressive 30s→60s→120s→… tối đa15 phút, có TTL; không permanent order lock, không cập nhật orders/account status và không kéo dài vô hạn bằng mỗi request bị chặn. Mỗi cooldown chỉ gia hạn theo failed admission hợp lệ; denied retries không reset đồng hồ. Code-level cooldown có thể tạm chặn cả người tra cứu đúng, kể cả polling; UI giữ snapshot và timestamp. Success lane tránh tự gây failed throttling nhưng không được bypass code-level cooldown hoặc tổng IP budget. Đây là đánh đổi chống distributed guessing với targeted DoS, cần test nhiều NAT/IP và legitimate recipient recovery; không hứa loại bỏ DoS. Nếu điều chỉnh vượt baseline cần review, không tự thêm OTP/token để giải quyết.

### 13.2. Store, proxy và vận hành

Existing express-rate-limit memory store không đủ multi-instance/serverless. Reuse Redis infrastructure/dependency hiện có, thêm adapter atomic TTL/counters cho feature; không thêm dependency hoặc schema. Client/store được inject từ composition sẵn có, không mở kết nối tùy tiện mỗi request, không log Redis URL. Nếu shared store hỏng, fail closed503; không fallback sang unbounded in-memory bypass. In-memory chỉ được dùng khi xác nhận **single process/single instance**, có cap/TTL và ghi rõ giới hạn; không dùng giả shared-memory trong triển khai nhiều instance.

Khóa IP từ req.ip sau khi xác minh trust-proxy topology cụ thể (allowlist/hops đúng edge), xử lý IPv6/subnet chống quay địa chỉ theo thư viện hiện có. Không parse raw X-Forwarded-For hoặc tin header do client tự gửi. `trust proxy=1` hiện hữu chưa chứng minh edge đúng; xác minh cấu hình deployment là release gate. Không đổi global proxy/auth/limiter cho private APIs trong feature này.

### 13.3. Logging, browser và data boundary

HTTPS; API response mọi status dùng `Cache-Control: no-store` và Referrer-Policy no-referrer; public page cũng no-store/referrer-policy thích hợp, không service-worker/React-query persist snapshot. Không request/response body logging, debug axios payload, APM replay/form capture, metric labels chứa input, hoặc echo input trong validation errors. Chỉ log route template, outcome tổng quát, latency/requestId an toàn. Infrastructure proxy/APM phải xác minh redaction bằng synthetic data, không đọc secrets.

Không privateJWT bypass: public router chỉ duy nhất endpoint allowlist đặt ngoài authenticate guard; các private routes giữ nguyên. CORS/CSRF không thay cho suffix verification/rate limiting. Map providers, analytics và error trackers không nhận pair/full phone hoặc private geometry. XSS-safe React text, không innerHTML từ server/free-text.

## 14. Database Change Plan

**Database changes required: NO cho thiết kế đã xác minh trên source/SQL snapshot.** Reuse orders/order_code/recipient_phone/booking_details/review metadata, audit_logs, trips/legs/milestones/check-ins/approved route plan và published health reports. Lookup tận dụng UNIQUE order_code; Trip scope tận dụng UNIQUE order_id. Không cần lưu credential/session, không thêm bảng/cột/index/migration, không backfill dữ liệu cũ hoặc thay order numbering.

Rate-limit TTL store là hạ tầng runtime hiện có, không migration relational DB. Chưa kết nối DB nên runtime schema/index và chất lượng legacy data là UNKNOWN. Phase 2 trước khi query phải đối chiếu schema bằng metadata read-only trên môi trường được phép; nếu thiếu index/columns/evidence hoặc cần migration vì hiệu năng/security thì dừng và báo cụ thể, không tự triển khai schema. Thiếu Recipient/approval evidence của một đơn → unavailable, không vá bằng dữ liệu Customer hay cấp quyền hồi tố.

## 15. Files to Create — Proposed, chưa tạo source

Tên file dự kiến theo convention, có thể gộp vào module tương ứng khi Phase 2 được duyệt; không phải yêu cầu tạo tất cả.

| File / nhóm file | Vai trò |
|---|---|
| `apps/api/src/features/public-tracking/public-tracking.routes.ts` | Một POST lookup public, strict schema, headers. |
| `apps/api/src/features/public-tracking/public-tracking.service.ts` | Pair verification, approval policy, DTO allowlist. |
| `apps/api/src/features/public-tracking/public-tracking.repository.ts` | Queries read-only tối thiểu, scope Order→Trip. |
| `apps/api/src/features/public-tracking/public-tracking.validation.ts` | Input/outbound schema và normalizer feature-local. |
| `apps/api/src/features/public-tracking/public-tracking-limiter.ts` | Multi-axis atomic TTL adapter, dependency injection. |
| `packages/shared/src/types/public-tracking.ts` | Safe public DTO, nếu convention shared yêu cầu. |
| `apps/web/src/features/public-tracking/PublicTrackingPage.tsx` | Public screen và states. |
| `apps/web/src/features/public-tracking/PublicLookupForm.tsx` | Hai inputs reuse Landing/tracking. |
| `apps/web/src/features/public-tracking/public-tracking.api.ts` | POST client riêng. |
| `apps/web/src/features/public-tracking/usePublicTracking.ts` | Single-flight polling/generation/cleanup. |
| `apps/web/src/features/public-tracking/lookup-handoff.ts` | Memory consume-once, không history.state. |
| Public layout/hook/CSS nhỏ | Tách chrome/theme/language từ Landing khi thực sự cần. |
| Targeted tests trong feature folders | Policy/limiter/privacy/lifecycle/regression khi phase tương ứng được duyệt. |

Không tạo credential table/migration, code generator, encryption utility/key config hoặc socket handlers.

## 16. Files to Modify — Proposed

| File / nhóm | Phạm vi có thể sửa sau approval |
|---|---|
| `apps/api/src/routes/index.ts` | Mount đúng một public router trước auth guard, giữ private auth. |
| API services/composition root và Redis injection hiện hữu | Wire service/limiter store; không sửa Driver/GPS/global rules. |
| Shared type barrel nếu cần | Export duy nhất DTO public. |
| `apps/web/src/features/home/LandingPage.tsx` | Bỏ private lookup/login/account-phone, dùng public memory handoff. |
| `apps/web/src/features/home/LandingMarkup.tsx` | Giữ form/section; đổi Recipient label, placeholder và copy VI/EN. |
| `apps/web/src/features/home/landing-v7.behavior.js` | Shared submit ownership, strict suffix, dictionary/cleanup; không duplicate listeners. |
| `apps/web/src/features/home/landing-page.css` | Scope public tracking styles, không redesign. |
| `apps/web/src/main.tsx`, router/App composition liên quan | Public route tách account bootstrap/private notification chrome tối thiểu; không RE-001 fix. |
| `CustomerRouteMap` / timeline renderer | Chỉ extraction thuần nếu cần, regression gate giữ Customer behavior. |
| Customer Order detail hiện có | Copy mã inline/helper nếu đang thiếu; xác định component chính xác trước sửa. |

Manager `OrderIntakeDetail.tsx`, OrdersService.review, order-code.ts, booking schema, Driver/Socket.IO/positions không cần thay đổi. Nếu component Customer copy cụ thể hoặc ownership source chưa rõ, targeted read khi triển khai rồi chốt; không đoán path và sửa nhiều màn.

## 17. Implementation Sequence

| Phase | Công việc / điều kiện kết thúc |
|---|---|
| 1 — Targeted verification + plan | **Lượt này: hoàn tất**; cập nhật quyết định và evidence. Không source/test/build/migration. |
| 2 — Backend API | Đã phê duyệt/đã triển khai source; runtime Redis gate còn mở. Thiết kế: schema metadata read-only được phép, public route/service/repo, strict contracts, phone/approval policies, safe DTO và mandatory limiter. Tests isolated, không shared DB mutations. |
| 3 — Shared presentation | **COMPLETED**: shared renderer/adapters/event list;12 targeted tests +5 Customer HTML baselines pass; frontend/shared build pass. |
| 4 — Public frontend | Public entry/client/form/states, memory-only credentials, polling lifecycle. |
| 5 — Landing / Customer | Reuse existing lookup section, đổi label/handler, copy Order Code inline/helper nếu thiếu. Manager giữ review hiện tại. |
| 6 — Validation | Security/functional/lifecycle/UI/regression, kiểm safe routes và rollout gates. Không commit/push hoặc production deployment tự động. |

Không bắt đầu Phase 2 trong lượt Phase 1. Mỗi phase giữ giới hạn được duyệt; conflict member hoặc phát sinh schema/security blocker thì dừng phần liên quan, báo evidence và phương án cụ thể.

## 18. Test Plan and Acceptance Criteria — Chưa chạy

### 18.1. Functional / policy

- Pair đúng/sai mã/sai suffix; suffix `0012`; reject3/5 digits, numeric input, full phone, whitespace, Unicode digits, extras/IDs. Code normalize nhất quán, không wildcard.
- Recipient official source đúng priority: cột có phone invalid không fallback JSON; cột NULL/empty mới fallback; cả hai khác nhau không OR. Whitespace-only/non-string/text/extension invalid; international formatting hợp lệ; Customer/Driver suffix trùng không cấp quyền.
- Eligible approved/current progressing/delivered + audit đủ; legacy đủ được tra cứu. DRAFT/PENDING/NEED_INFO bị từ chối; terminal từng approve có safe history; terminal chưa approve/missing/malformed evidence unavailable. reviewed_at/Trip riêng lẻ không đủ.
- Đổi official Recipient phone làm pair cũ fail lần POST tiếp; JSON change không ghi đè authority khi cột còn có dữ liệu. Không yêu cầu cấp mã mới.
- VN→VN/VN↔KH/VN↔CN: không transit; domestic không border; route chưa approved/mismatched version/private geometry map null. Unknown không tạo giả milestone/ETA.
- Welfare published-only, coverage đầy đủ/partial/no reports/attention/correction; không đọc/trả detail hoặc sửa RE-020.

### 18.2. Security / abuse

- Mọi failure hợp lệ trả cùng404/body/headers, không phân biệt existence/phone/eligibility; timing distribution không có nhánh existence dễ nhận biết. Malformed400 không echo input.
- Strict outbound schema, no full/masked phone/PII/finance/legal/internalIDs/notes/photos/private waypoint coordinates; query bind parameters, không IDOR bằng extra IDs, scope cả reports và route.
- Limits IP/code/IP+code/failed kể cả nonexistent codes; distributed attempts, atomic concurrent requests, bounded key cardinality/TTL/IPv6/NAT, success không reset failures, success polling lane và tổng limits.
- Cooldown bounded/Retry-After/recovery sau hết hạn; targeted attacker có thể gây gián đoạn tạm nhưng không permanent lock hoặc kéo dài chỉ bằng denied retries. Shared store multi-instance atomic; down → fail closed503; memory mode chỉ single-instance được xác nhận.
- Spoof XFF không đổi trusted IP; infrastructure trust-proxy/redaction được xác minh. No request-body/APM/replay logs, URL/history.state/storage/analytics/provider credential leakage. Response no-store/referrer-policy mọi status.
- Public không redirect login; private authentication/mutations không bị bypass. Không token/JWT/issuer/credential storage/device GPS/Socket.IO calls.

### 18.3. Polling / UI

- Initial request,60s sau completion khi IN_TRANSIT; no overlap/duplicate timers, manual single-flight, stop terminal/unmount/pagehide/đổi đơn, ignore stale responses với generation/abort.
- 404 clear+stop; 429 tuân Retry-After; network/5xx frozen snapshot+timestamp+backoff; không dùng snapshot đơn trước cho input mới. Phone đổi invalidate trên request tiếp.
- Marker đứng yên nếu không mốc; no Live GPS. Zoom/pan/mapfallback; loading/empty/partial/terminal. Landing và /tracking cùng form, Enter/paste/focus, VI/EN/lightdark, responsive.

### 18.4. Regression

Customer Tracking, Driver GPS, Manager approval, Customer booking, private auth, Landing hero/pricing/calculator giữ nguyên. Không global country validation change, không sửa RE-001–RE-020. Tests dùng fixtures/mocks hoặc DB test biệt lập được phép, không mutation shared DB. Chỉ chạy targeted test/build khi phase được duyệt, không tuyên bố pass trước khi chạy.

## 19. Dependencies and Potential Conflicts

Không cần dependency mới; map/Redis infrastructure hiện có là điểm reuse, không phải bằng chứng runtime sẵn sàng. Thay đổi public route/bootstrap, Landing behavior, shared renderer và composition có thể chồng việc thành viên khác. Trước mỗi edit phải xem git diff/status và nội dung file, giữ nguyên thay đổi có sẵn; nếu conflict thực tế thì dừng phần liên quan.

Phase 1: git hiện báo `?? docs.zip` và `?? docs/`, tracked diff trống. Đây là docs chưa track, không có bằng chứng conflict source; không suy ra repo không có thành viên khác đang sửa ngoài git. Chỉ file plan được sửa trong lượt này; không đụng zip hoặc các báo cáo trước.

Risks: nguồn cột phone cũ khác JSON đang ghi; thiếu audit legacy; route version/geometry không map rõ; public bootstrap phải tách đúng; shared limiter/proxy/redaction cần release verification. Không tự sửa các vấn đề này bằng migration, đổi authority hoặc mở rộng dữ liệu public. Trường hợp data không đủ trả unavailable/map null; nếu thành blocker triển khai thì báo ngay.

## 20. Blockers and Decisions

| ID | Trạng thái cuối |
|---|---|
| D-01 | **DECIDED**: milestone/check-in map, HTTP60s khi IN_TRANSIT, Customer giữ nguyên. |
| Authentication | **DECIDED**: Order Code + đúng4 ASCII digits cuối official Recipient phone; mức bảo đảm thấp, không login. |
| P-01 | **NOT APPLICABLE**: bỏ toàn bộ lưu credential/encryption/schema dành cho mã riêng. |
| P-02 | **NOT APPLICABLE**: không credential revoke/rotate/owner APIs/UI hoặc issuer approve hook. |
| P-03 | **REVISED**: legacy allowed nếu code/phone/evidence hợp lệ; terminal chỉ khi từng approve. |
| Database changes | **NO** theo source/SQL snapshot; runtime metadata chưa kiểm chứng. |
| Phase 2 / 2.1 | **PARTIAL**: conditional public map implemented;126 tests pass,1 Redis suite skip; typecheck/build pass. Runtime và full/domestic privacy coverage còn gates. |

**Đã loại bỏ khỏi thiết kế:** mã tra cứu riêng/ngẫu nhiên, generator/hash/ciphertext/AES/key configuration, credential table/migration/backfill, card mã bí mật, owner-code/revoke/rotate APIs, approval issuance hook, public access/refresh token và mọi streaming/GPS/subscription design. Không giữ các artifacts này như task tùy chọn hoặc chờ P-01/P-02.

**Blockers hiện tại:** chưa phát hiện schema/source blocker bắt buộc đổi DB từ targeted verification; không thấy tracked source conflict. Chưa có runtime validation; không tuyên bố production-ready. Release gates: runtime schema và audit coverage, mapping approved safe geometry, atomic shared limiter và trusted proxy topology, logging/APM redaction. Nếu không đủ evidence/security thì dừng, không nới auth hoặc tự chuyển phase. Data legacy thiếu evidence là unavailable theo policy, không phải lý do tự backfill quyền. Chưa xác minh thành viên sở hữu từng file; phối hợp khi có conflict thực tế.

**Trạng thái thực hiện:** backend Phase 2 đã triển khai, kiểm tra như implementation note đầu file. Chưa migration/frontend/commit/push. Dừng tại Phase 2; chờ phê duyệt Phase 3 và hoàn tất runtime gates.

### Evidence source / báo cáo

Các targeted reads lượt này tập trung order code/schema snapshot, Recipient source/writes, approval, scope route, limiter/proxy và Landing lookup. Design và các evidence khác kế thừa lượt trước; không thực hiện lại reverse engineering. Tham chiếu [01_SYSTEM_ARCHITECTURE](../reverse-engineering/01_SYSTEM_ARCHITECTURE.md), [02_DATABASE_ANALYSIS](../reverse-engineering/02_DATABASE_ANALYSIS.md), [04_BUSINESS_FLOW_ANALYSIS](../reverse-engineering/04_BUSINESS_FLOW_ANALYSIS.md), [07_STATE_MACHINE_ANALYSIS](../reverse-engineering/07_STATE_MACHINE_ANALYSIS.md).

| Evidence đã xác minh | Vị trí source |
|---|---|
| Design tokens workspace | [apps/web/src/styles/theme-tokens.ts:1](../../apps/web/src/styles/theme-tokens.ts#L1) |
| Ant Design locale/theme | [apps/web/src/app/providers/AntDesignProvider.tsx:17](../../apps/web/src/app/providers/AntDesignProvider.tsx#L17) |
| Public palette/font/CSS | [apps/web/src/features/home/landing-page.css:2](../../apps/web/src/features/home/landing-page.css#L2) |
| Landing current account/phone lookup | [apps/web/src/features/home/LandingPage.tsx:30](../../apps/web/src/features/home/LandingPage.tsx#L30) |
| Public header/nav | [apps/web/src/features/home/LandingMarkup.tsx:8](../../apps/web/src/features/home/LandingMarkup.tsx#L8) |
| Landing lookup block | [apps/web/src/features/home/LandingMarkup.tsx:31](../../apps/web/src/features/home/LandingMarkup.tsx#L31) |
| Public footer | [apps/web/src/features/home/LandingMarkup.tsx:83](../../apps/web/src/features/home/LandingMarkup.tsx#L83) |
| Legacy lookup handler assumptions | [apps/web/src/features/home/landing-v7.behavior.js:12](../../apps/web/src/features/home/landing-v7.behavior.js#L12) |
| Public language/theme preferences | [apps/web/src/features/home/landing-v7.behavior.js:77](../../apps/web/src/features/home/landing-v7.behavior.js#L77) |
| Root account bootstrap | [apps/web/src/main.tsx:15](../../apps/web/src/main.tsx#L15) |
| AuthProvider sync | [apps/web/src/app/providers/AuthProvider.tsx:44](../../apps/web/src/app/providers/AuthProvider.tsx#L44) |
| Private Axios hard login redirect | [apps/web/src/lib/axios.ts:27](../../apps/web/src/lib/axios.ts#L27) |
| Global private notification chrome | [apps/web/src/App.tsx:6](../../apps/web/src/App.tsx#L6) |
| Customer tracking data flow | [apps/web/src/features/tracking/customer/CustomerTracking.tsx:80](../../apps/web/src/features/tracking/customer/CustomerTracking.tsx#L80) |
| Customer map polling | [apps/web/src/features/customer/CustomerTripMap.tsx:8](../../apps/web/src/features/customer/CustomerTripMap.tsx#L8) |
| Customer route renderer | [apps/web/src/features/trackmap/CustomerRouteMap.tsx:16](../../apps/web/src/features/trackmap/CustomerRouteMap.tsx#L16) |
| Timeline event mapping | [apps/web/src/features/tracking/customer/CustomerJourneyTimeline.tsx:25](../../apps/web/src/features/tracking/customer/CustomerJourneyTimeline.tsx#L25) |
| Timeline progress | [apps/web/src/features/tracking/customer/CustomerJourneyTimeline.tsx:55](../../apps/web/src/features/tracking/customer/CustomerJourneyTimeline.tsx#L55) |
| Customer ETA display | [apps/web/src/features/tracking/customer/CustomerJourneyTimeline.tsx:88](../../apps/web/src/features/tracking/customer/CustomerJourneyTimeline.tsx#L88) |
| Map runtime/fallback | [apps/web/src/features/trackmap/MapView.tsx:29](../../apps/web/src/features/trackmap/MapView.tsx#L29) |
| BaseMap controls/style | [apps/web/src/features/trackmap/BaseMap.tsx:14](../../apps/web/src/features/trackmap/BaseMap.tsx#L14) |
| Business order code predictable | [apps/api/src/features/orders/order-code.ts:11](../../apps/api/src/features/orders/order-code.ts#L11) |
| Existing approval transaction / audit evidence (không thêm hook) | [apps/api/src/features/orders/orders.service.ts:262](../../apps/api/src/features/orders/orders.service.ts#L262) |
| Booking Recipient schema | [apps/api/src/features/customer/customer.validation.ts:5](../../apps/api/src/features/customer/customer.validation.ts#L5) |
| Customer Recipient form | [apps/web/src/features/customer/BookingContacts.tsx:26](../../apps/web/src/features/customer/BookingContacts.tsx#L26) |
| Manager Recipient review | [apps/web/src/features/manager/OrderIntakeDetail.tsx:57](../../apps/web/src/features/manager/OrderIntakeDetail.tsx#L57) |
| Legacy Recipient fallback | [apps/api/src/features/tracking/tracking.repository.ts:226](../../apps/api/src/features/tracking/tracking.repository.ts#L226) |
| Customer timeline privacy projection required | [apps/api/src/features/tracking/tracking.service.ts:1607](../../apps/api/src/features/tracking/tracking.service.ts#L1607) |
| Trip route geometry source | [apps/api/src/features/tracking/tracking.repository.ts:1348](../../apps/api/src/features/tracking/tracking.repository.ts#L1348) |
| Published health report filtering | [apps/api/src/features/tracking/tracking.repository.ts:848](../../apps/api/src/features/tracking/tracking.repository.ts#L848) |
| Map time-based estimate to exclude public | [apps/api/src/features/tracking/trackmap.build.ts:185](../../apps/api/src/features/tracking/trackmap.build.ts#L185) |
| Horse condition attention mapping | [packages/shared/src/constants/horse.constants.ts:8](../../packages/shared/src/constants/horse.constants.ts#L8) |
| Authentication boundary | [apps/api/src/routes/index.ts:32](../../apps/api/src/routes/index.ts#L32) |
| Existing IP/user limiter | [apps/api/src/shared/middlewares/rateLimiter.middleware.ts:15](../../apps/api/src/shared/middlewares/rateLimiter.middleware.ts#L15) |
| Route template logging | [apps/api/src/shared/middlewares/request.middleware.ts:8](../../apps/api/src/shared/middlewares/request.middleware.ts#L8) |
| Order code type / UNIQUE và legacy Recipient column | [database/wdp_schema_import.sql:749](../../database/wdp_schema_import.sql#L749) |
| Trip order UNIQUE | [database/wdp_schema_import.sql:987](../../database/wdp_schema_import.sql#L987) |
| Audit ORDER và review metadata persistence | [apps/api/src/features/orders/orders.repository.ts:32](../../apps/api/src/features/orders/orders.repository.ts#L32) |
| Trust-proxy cấu hình hiện có | [apps/api/src/app.ts:19](../../apps/api/src/app.ts#L19) |

### Kiểm tra tài liệu Phase 1

Đủ20 mục, code fences cân bằng, mọi liên kết local có đích tồn tại; rà lại để bỏ toàn bộ phương án cấp/lưu/rotate mã riêng và streaming khỏi phần thiết kế triển khai. Đây là kiểm tra Markdown và source evidence, **không phải** test/build/runtime pass. Tracked git diff vẫn trống; chỉ chỉnh file kế hoạch vốn chưa track trong docs.
