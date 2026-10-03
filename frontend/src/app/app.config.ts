import { provideHttpClient } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withHashLocation } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Hash routing means the Spring Boot server needs no fallback rule for client-side routes.
    provideRouter(routes, withHashLocation(), withComponentInputBinding()),
    // Angular echoes the XSRF-TOKEN cookie in the X-XSRF-TOKEN header, which is what Spring Security expects.
    provideHttpClient(),
  ],
};
