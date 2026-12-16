import { Router } from 'express';
import { Role } from '@my-project/shared';
import { authorize } from '../../shared/middlewares/auth.middleware';
import { idSchema, parse } from '../../shared/utils/validation.util';
import { uploadDocument } from '../documents/documents.upload';
import { ClearanceService } from './clearance.service';
import { clearanceKindSchema } from './clearance.validation';

/** F-13: giấy tờ thông quan nhóm A của đơn quốc tế. File tải về qua /documents/orders/:orderId/files/:id. */
export function clearanceRoutes(service: ClearanceService) {
  const router = Router();
  router.get('/orders/:orderId', authorize(Role.CUSTOMER, Role.SPECIALIST, Role.MANAGER, Role.COORDINATOR), async (req, res) => {
    res.json(await service.list(req.account, parse(idSchema, req.params.orderId)));
  });
  router.post('/orders/:orderId/:kind', authorize(Role.CUSTOMER), uploadDocument, async (req, res) => {
    res.status(201).json(await service.upload(req.account, parse(idSchema, req.params.orderId), parse(clearanceKindSchema, req.params.kind), req.file));
  });
  router.post('/orders/:orderId/:kind/review', authorize(Role.SPECIALIST), async (req, res) => {
    res.json(await service.review(req.account, parse(idSchema, req.params.orderId), parse(clearanceKindSchema, req.params.kind), req.body));
  });
  router.post('/orders/:orderId/:kind/company', authorize(Role.SPECIALIST), uploadDocument, async (req, res) => {
    res.status(201).json(await service.companyUpload(req.account, parse(idSchema, req.params.orderId), parse(clearanceKindSchema, req.params.kind), req.file, req.body));
  });
  return router;
}
