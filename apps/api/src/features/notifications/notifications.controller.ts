import type { RequestHandler } from 'express';
import { NotificationsService } from './notifications.service';
import { operationalErrorSchema } from './notifications.validation';
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}
  list: RequestHandler = async (req, res) => { res.json(await this.service.list(req.account.id)); };
  recordOperationalError: RequestHandler = async (req, res) => {
    const body = operationalErrorSchema.parse(req.body);
    res.status(201).json(await this.service.recordOperationalError(req.account, body.content));
  };
  readAll: RequestHandler = async (req, res) => { res.json(await this.service.readAll(req.account.id)); };
  read: RequestHandler = async (req, res) => { res.status(201).json(await this.service.read(req.account.id, String(req.params.id))); };
}

