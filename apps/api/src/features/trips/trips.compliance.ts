import { TripsRepository } from './trips.repository';

export type ComplianceBlocker = { code: 'ASSESSMENT_REQUIRED' | 'CLEARANCE_REQUIRED'; message: string };

/**
 * Điều kiện giấy tờ để chuyển chuyến cho tài xế. Không có lý do ngoại lệ nào bỏ qua được các điều kiện này.
 * F-01: chuyên viên đã kết luận APPROVED và mọi giấy tờ ngựa hợp lệ.
 * F-02: chuyến quốc tế có đủ giấy thông quan nhóm A đã duyệt và số tờ khai hải quan.
 */
export async function complianceBlockers(repo: TripsRepository, orderId: string): Promise<ComplianceBlocker[]> {
  const blockers: ComplianceBlocker[] = [];
  const gate = await repo.assessmentGate(orderId);
  if (gate.status !== 'APPROVED') {
    const state = gate.status === null ? 'chưa được chuyên viên tiếp nhận thẩm định'
      : gate.status === 'NEED_INFO' ? 'đang chờ khách bổ sung giấy tờ'
        : gate.status === 'REJECTED' ? 'đã bị từ chối thẩm định' : 'đang được thẩm định';
    blockers.push({ code: 'ASSESSMENT_REQUIRED', message: `Hồ sơ ngựa ${state}. Chỉ chuyển chuyến khi chuyên viên đã duyệt.` });
  } else if (gate.badDocuments > 0) {
    blockers.push({ code: 'ASSESSMENT_REQUIRED', message: `Còn ${gate.badDocuments} giấy tờ ngựa chưa hợp lệ.` });
  }
  // F-02, F-13: chuyến quốc tế cần đủ giấy thông quan nhóm A đã duyệt và số tờ khai hải quan.
  const customs = await repo.customsStatus(orderId);
  if (customs.international) {
    const problems = await repo.clearanceProblems(orderId);
    if (!customs.customsCode) problems.push('Chưa có số tờ khai hải quan.');
    if (problems.length) blockers.push({ code: 'CLEARANCE_REQUIRED', message: `Giấy tờ thông quan chưa đủ: ${problems.join(' ')}` });
  }
  return blockers;
}
