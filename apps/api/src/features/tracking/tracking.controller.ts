import type { RequestHandler } from 'express';
import { TrackingService } from './tracking.service';

const uploads = (files: unknown) => (Array.isArray(files) ? files : []);

export class TrackingController {
  constructor(private readonly service: TrackingService) {}

  driverTrips: RequestHandler = async (req, res) => {
    res.json(await this.service.getDriverTrips(req.account));
  };

  tripDetail: RequestHandler = async (req, res) => {
    res.json(await this.service.getTripDetail(req.account, String(req.params.id)));
  };

  deliveryClearance: RequestHandler = async (req, res) => {
    res.json(await this.service.getDeliveryClearance(req.account, String(req.params.orderId)));
  };

  approveDeliveryException: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.approveDeliveryException(req.account, String(req.params.orderId), req.body));
  };

  openDeliveryException: RequestHandler = async (req, res) => {
    res.json(await this.service.openDeliveryException(req.account, String(req.params.orderId)));
  };

  recordMilestone: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.recordMilestone(req.account, String(req.params.legId), req.body, uploads(req.files)));
  };

  recordWaypointCheckin: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.recordWaypointCheckin(req.account, String(req.params.legId), String(req.params.waypointId), req.body, uploads(req.files)));
  };

  completeLeg: RequestHandler = async (req, res) => {
    res.json(await this.service.completeIntermediateLeg(req.account, String(req.params.legId), req.body));
  };

  correctLeg: RequestHandler = async (req, res) => {
    res.json(await this.service.correctLeg(req.account, String(req.params.legId), req.body));
  };

  createHorseLog: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.createHorseLog(req.account, String(req.params.legId), req.body, uploads(req.files)));
  };

  createCareActivity: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.createCareActivity(req.account, String(req.params.tripId), req.body, uploads(req.files)));
  };

  careActivities: RequestHandler = async (req, res) => {
    res.json(await this.service.getCareActivities(req.account, String(req.params.tripId), req.query));
  };

  updateHorseReport: RequestHandler = async (req, res) => {
    res.json(await this.service.updateHorseReport(req.account, String(req.params.id), req.body, uploads(req.files)));
  };

  deleteHorseReport: RequestHandler = async (req, res) => {
    await this.service.deleteHorseReport(req.account, String(req.params.id));
    res.status(204).end();
  };

  sendHorseReport: RequestHandler = async (req, res) => {
    res.json(await this.service.sendHorseReport(req.account, String(req.params.id), req.body));
  };

  customerOrderMap: RequestHandler = async (req, res) => {
    res.json(await this.service.getCustomerOrderMap(req.account, String(req.params.orderId)));
  };

  customerCareActivities: RequestHandler = async (req, res) => {
    res.json(await this.service.getCustomerCareActivities(req.account, String(req.params.orderId)));
  };

  customerHorseReports: RequestHandler = async (req, res) => {
    res.json(await this.service.getCustomerHorseReports(req.account, String(req.params.orderId)));
  };

  viewHorseReport: RequestHandler = async (req, res) => {
    res.json(await this.service.viewHorseReport(req.account, String(req.params.orderId), String(req.params.id)));
  };

  horseLogs: RequestHandler = async (req, res) => {
    res.json(await this.service.getTripHorseLogs(req.account, String(req.params.tripId)));
  };

  createIncident: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.createIncident(req.account, String(req.params.tripId), req.body, uploads(req.files)));
  };

  incidents: RequestHandler = async (req, res) => {
    res.json(await this.service.getTripIncidents(req.account, String(req.params.tripId)));
  };

  coordinatorIncidents: RequestHandler = async (req, res) => {
    res.json(await this.service.getCoordinatorIncidents(req.account, req.query));
  };

  incident: RequestHandler = async (req, res) => {
    res.json(await this.service.getIncident(req.account, String(req.params.id)));
  };

  updateIncident: RequestHandler = async (req, res) => {
    res.json(await this.service.updateIncident(req.account, String(req.params.id), req.body));
  };

  createAlert: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.createAlert(req.account, String(req.params.tripId), req.body));
  };

  alerts: RequestHandler = async (req, res) => {
    res.json(await this.service.getTripAlerts(req.account, String(req.params.tripId)));
  };

  orderTimeline: RequestHandler = async (req, res) => {
    res.json(await this.service.getOrderTimeline(req.account, String(req.params.orderId)));
  };

  tripTimeline: RequestHandler = async (req, res) => {
    res.json(await this.service.getTripTimeline(req.account, String(req.params.tripId)));
  };

  activeTrips: RequestHandler = async (req, res) => {
    res.json(await this.service.getActiveTrips(req.account));
  };

  attachment: RequestHandler = async (req, res) => {
    const file = await this.service.getAttachmentFile(req.account, String(req.params.id));
    res.setHeader('Content-Type', { PDF: 'application/pdf', PNG: 'image/png', JPG: 'image/jpeg' }[file.fileType]);
    res.setHeader('Content-Disposition', `inline; filename="attachment"; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.buffer);
  };

  tripMap: RequestHandler = async (req, res) => {
    res.json(await this.service.getTripMap(req.account, String(req.params.tripId)));
  };

  recordPositions: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.recordPositions(req.account, String(req.params.tripId), req.body));
  };

  trackPoints: RequestHandler = async (req, res) => {
    res.json(await this.service.getTrackPoints(req.account, String(req.params.tripId), req.query));
  };
}
