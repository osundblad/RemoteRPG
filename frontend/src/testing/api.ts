import { Provider } from '@angular/core';
import { AdminApiService } from '../app/core/admin-api.service';
import { AuthApiService } from '../app/core/auth-api.service';
import { CampaignApiService } from '../app/core/campaign-api.service';
import { LibraryApiService } from '../app/core/library-api.service';
import { ScheduleApiService } from '../app/core/schedule-api.service';
import { SheetApiService } from '../app/core/sheet-api.service';

/**
 * For specs: one stand-in for every REST API service (auth, admin, library, campaign, sheets, schedules), so a spec gives the
 * calls it needs in one object whichever service has them.
 */
export function provideApi(api: object): Provider[] {
  return [
    AuthApiService,
    AdminApiService,
    LibraryApiService,
    CampaignApiService,
    SheetApiService,
    ScheduleApiService,
  ].map((service) => ({ provide: service, useValue: api }));
}
