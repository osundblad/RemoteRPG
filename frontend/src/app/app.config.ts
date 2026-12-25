import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  provideRouter,
  RouteReuseStrategy,
  withComponentInputBinding,
  withHashLocation,
  withInMemoryScrolling,
} from '@angular/router';
import { routes } from './app.routes';
import { NewPagePerParams } from './core/new-page-per-params';
import { tabLoginInterceptor } from './core/tab-login';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Hash routing means the Spring Boot server needs no fallback rule for client-side routes.
    provideRouter(
      routes,
      withHashLocation(),
      withComponentInputBinding(),
      // Tells where a page was left, for PageScroll, which does the scrolling.
      withInMemoryScrolling(),
    ),
    // A route can ask for a new page when only its parameters change (as a project's page does).
    { provide: RouteReuseStrategy, useClass: NewPagePerParams },
    // Angular echoes the XSRF-TOKEN cookie in the X-XSRF-TOKEN header, which is what Spring Security expects.
    // Each tab names the campaign login it uses, so tabs can be in different campaigns.
    provideHttpClient(withInterceptors([tabLoginInterceptor])),
  ],
};
