import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';

/**
 * For the specs of the REST API services: the service, its requests caught by an HttpTestingController that the spec
 * checks (expectOne, match) and verifies after each test.
 */
export function setupHttp<T>(service: Type<T>): { api: T; http: HttpTestingController } {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  return { api: TestBed.inject(service), http: TestBed.inject(HttpTestingController) };
}
