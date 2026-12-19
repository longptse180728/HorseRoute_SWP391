import { Router } from 'express';
import { Role } from '@my-project/shared';
import { authorize } from '../../shared/middlewares/auth.middleware';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
export function notificationsRoutes(service: NotificationsService) {
  const router = Router(), controller = new NotificationsController(service);
  router.get('/', controller.list); router.post('/read-all', controller.readAll);
  router.post('/operational-error', authorize(Role.COORDINATOR, Role.DRIVER_ESCORT), controller.recordOperationalError);
  router.post('/:id/read', controller.read);
  return router;
}

