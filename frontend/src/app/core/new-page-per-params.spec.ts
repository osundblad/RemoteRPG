import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, RouteReuseStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it } from 'vitest';
import { appConfig } from '../app.config';
import { routes } from '../app.routes';
import { NEW_PAGE_PER_PARAMS, NewPagePerParams } from './new-page-per-params';

@Component({ selector: 'app-stand-in-page', template: '' })
class StandInPage {}

describe('NewPagePerParams', () => {
  async function harness() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'fresh/:id', component: StandInPage, data: NEW_PAGE_PER_PARAMS },
          { path: 'kept/:id', component: StandInPage },
        ]),
        { provide: RouteReuseStrategy, useClass: NewPagePerParams },
      ],
    });
    return RouterTestingHarness.create();
  }

  it('makes a new page when the parameters of a route that asks for it change, and keeps it for the same ones', async () => {
    const router = await harness();
    const first = await router.navigateByUrl('/fresh/a', StandInPage);
    const second = await router.navigateByUrl('/fresh/b', StandInPage);
    expect(second).not.toBe(first);
    const again = await router.navigateByUrl('/fresh/b?tab=raw', StandInPage);
    expect(again).toBe(second);
  });

  it('keeps the page of any other route, as Angular does', async () => {
    const router = await harness();
    const first = await router.navigateByUrl('/kept/a', StandInPage);
    expect(await router.navigateByUrl('/kept/b', StandInPage)).toBe(first);
  });

  it("is the app's strategy, asked for by a generator project's page", () => {
    expect(appConfig.providers).toContainEqual({
      provide: RouteReuseStrategy,
      useClass: NewPagePerParams,
    });
    expect(routes.find((r) => r.path === 'generator/:projectId')?.data).toEqual(
      NEW_PAGE_PER_PARAMS,
    );
  });
});
