import { Router } from 'express';
import { Role } from '@my-project/shared';
import { authorize } from '../../shared/middlewares/auth.middleware';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { HorsePhotosService } from './horse-photos';
import { idSchema,parse } from '../../shared/utils/validation.util';
export function ordersRoutes(service: OrdersService, horsePhotos: HorsePhotosService) {
  const router = Router(), c = new OrdersController(service);
  router.get('/', authorize(Role.CUSTOMER, Role.MANAGER), c.list);
  router.get('/customer-workspace', authorize(Role.CUSTOMER), async(req,res)=>{res.json(await service.customerWorkspace(req.account));});
  router.get('/sender-profile', authorize(Role.CUSTOMER), async(req,res)=>{res.json(await service.senderProfile(req.account));});
  router.get('/:id/quote',authorize(Role.CUSTOMER,Role.MANAGER),async(req,res)=>{res.json(await service.quote(req.account,parse(idSchema,req.params.id)));});
  const photoReaders = authorize(Role.CUSTOMER, Role.MANAGER, Role.COORDINATOR, Role.DRIVER_ESCORT);
  router.get('/:id/horse-photos', photoReaders, async(req,res)=>{res.json(await horsePhotos.list(req.account,parse(idSchema,req.params.id)));});
  router.get('/:id/horse-photos/:photoId', photoReaders, async(req,res)=>{
    const file=await horsePhotos.file(req.account,parse(idSchema,req.params.id),parse(idSchema,req.params.photoId));
    res.setHeader('Content-Type',file.type);res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.send(file.buffer);
  });
  router.get('/:id/review-options', authorize(Role.MANAGER), c.options);
  router.get('/:id', authorize(Role.CUSTOMER, Role.MANAGER, Role.COORDINATOR), c.detail);
  router.post('/', authorize(Role.CUSTOMER), c.create);
  router.put('/:id', authorize(Role.CUSTOMER), c.edit);
  router.delete('/:id', authorize(Role.CUSTOMER), c.remove);
  router.post('/:id/submit', authorize(Role.CUSTOMER), c.submit);
  router.post('/:id/review', authorize(Role.MANAGER), c.review);
  router.post('/:id/cancel', authorize(Role.CUSTOMER, Role.MANAGER), c.cancel);
  router.put('/:id/customs', authorize(Role.SPECIALIST, Role.COORDINATOR), async(req,res)=>{res.json(await service.updateCustoms(req.account,parse(idSchema,req.params.id),req.body));});
  return router;
}

