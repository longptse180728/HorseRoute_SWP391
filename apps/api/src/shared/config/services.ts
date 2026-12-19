import { HorsePhotosService } from '../../features/orders/horse-photos';
import { CustomerService } from '../../features/customer/customer.service';
import { SpecialistService } from '../../features/specialist/specialist.service';
import { ClearanceService } from '../../features/clearance/clearance.service';
import { TripsService } from '../../features/trips/trips.service';
import { TripsRepository } from '../../features/trips/trips.repository';
import { DataSource } from 'typeorm';
import { User } from '../../features/users/users.model';
import { UsersRepository } from '../../features/users/users.repository';
import { UsersService } from '../../features/users/users.service';
import { AuthService } from '../../features/auth/auth.service';
import { OrdersService } from '../../features/orders/orders.service';
import { DocumentsService } from '../../features/documents/documents.service';
import { NotificationsRepository } from '../../features/notifications/notifications.repository';
import { NotificationsService } from '../../features/notifications/notifications.service';
import { HealthService } from '../../features/health/health.service';
import { TokenService } from '../utils/jwt.util';
import { VehiclesService } from '../../features/vehicles/vehicles.service';
import { VehiclesRepository } from '../../features/vehicles/vehicles.repository';
import { TrackingService } from '../../features/tracking/tracking.service';
import { TrackingRepository } from '../../features/tracking/tracking.repository';
import { LocationsService } from '../../features/locations/locations.service';
import { LocationsRepository } from '../../features/locations/locations.repository';
import { PricingService } from '../../features/pricing/pricing.service';
import { ManagerService } from '../../features/manager/manager.service';
import { PaymentsService } from '../../features/payments/payments.service';
import { AccountsService } from '../../features/accounts/accounts.service';
import { createMailer, type Mailer } from '../mail/mailer';
import type Redis from 'ioredis';
import { PublicTrackingRepository } from '../../features/public-tracking/public-tracking.repository';
import { PublicTrackingService } from '../../features/public-tracking/public-tracking.service';
import { RedisTrackingLimiter } from '../../features/public-tracking/public-tracking-limiter';

export function createServices(db: DataSource, tokens: TokenService, mailer: Mailer = createMailer(), redis?: Redis) {
  const users = new UsersService(new UsersRepository(db.getRepository(User)));
  return {
    publicTracking: {
      service: new PublicTrackingService(new PublicTrackingRepository(db)),
      limiter: new RedisTrackingLimiter(redis),
    },
    customer: new CustomerService(db),
    trips: new TripsService(new TripsRepository(db)),
    vehicles: new VehiclesService(new VehiclesRepository(db)),
    locations: new LocationsService(new LocationsRepository(db)),
    tracking: new TrackingService(new TrackingRepository(db)),
    users,
    auth: new AuthService(users, tokens, db, mailer),
    orders: new OrdersService(db),
    horsePhotos: new HorsePhotosService(db),
    documents: new DocumentsService(db),
    notifications: new NotificationsService(new NotificationsRepository(db)),
    health: new HealthService(db),
    pricing: new PricingService(db),
    manager: new ManagerService(db),
    specialist: new SpecialistService(db),
    clearance: new ClearanceService(db),
    payments: new PaymentsService(db),
    accounts: new AccountsService(db, mailer),
  };
}

export type Services = ReturnType<typeof createServices>;
