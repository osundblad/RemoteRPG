import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { apiError, errorText } from './api-error';

describe('apiError', () => {
  it("gives the status and the server's reason for refusing a call", () => {
    const refused = new HttpErrorResponse({ status: 400, error: { message: 'No such skill.' } });

    expect(apiError(refused)).toEqual({
      status: 400,
      message: 'No such skill.',
      field: null,
      unreachable: false,
      tooLarge: false,
    });
  });

  it('has no message when the server gave none, an empty one or something else', () => {
    expect(apiError(new HttpErrorResponse({ status: 500 }))?.message).toBeNull();
    expect(
      apiError(new HttpErrorResponse({ status: 400, error: { message: '' } }))?.message,
    ).toBeNull();
    expect(
      apiError(new HttpErrorResponse({ status: 400, error: { message: 42 } }))?.message,
    ).toBeNull();
    expect(
      apiError(new HttpErrorResponse({ status: 502, error: 'Bad gateway' }))?.message,
    ).toBeNull();
  });

  it("does not take the browser's words for a broken connection for the server's", () => {
    const broken = new HttpErrorResponse({ status: 0, error: new TypeError('Failed to fetch') });

    expect(apiError(broken)).toMatchObject({ message: null, unreachable: true });
    expect(errorText(broken, 'Could not save.')).toBe('Could not save.');
  });

  it('names the field of the request at fault, when the server does', () => {
    const at = (field: unknown) =>
      apiError(new HttpErrorResponse({ status: 400, error: { message: 'no', field } }))?.field;
    expect(at('variables')).toBe('variables');
    expect(at('')).toBeNull();
    expect(at(3)).toBeNull();
    expect(apiError(new HttpErrorResponse({ status: 0 }))?.field).toBeNull();
  });

  it('tells an unreachable server and a too large upload', () => {
    expect(apiError(new HttpErrorResponse({ status: 0 }))?.unreachable).toBe(true);
    expect(apiError(new HttpErrorResponse({ status: 413 }))?.tooLarge).toBe(true);
    expect(apiError(new HttpErrorResponse({ status: 404 }))).toMatchObject({
      unreachable: false,
      tooLarge: false,
    });
  });

  it('is null for a failure that is not a call to the server', () => {
    expect(apiError(new Error('offline'))).toBeNull();
    expect(apiError(undefined)).toBeNull();
  });
});

describe('errorText', () => {
  it("gives the server's reason for refusing a call", () => {
    const refused = new HttpErrorResponse({ status: 400, error: { message: 'No such skill.' } });
    expect(errorText(refused, 'Could not save.')).toBe('No such skill.');
  });

  it('falls back when the server gives no reason, an empty one, or the call never reached it', () => {
    expect(errorText(new HttpErrorResponse({ status: 500 }), 'Could not save.')).toBe(
      'Could not save.',
    );
    expect(
      errorText(new HttpErrorResponse({ status: 400, error: { message: '' } }), 'Could not save.'),
    ).toBe('Could not save.');
    expect(errorText(new HttpErrorResponse({ status: 0 }), 'Could not save.')).toBe(
      'Could not save.',
    );
    expect(errorText(new Error('offline'), 'Could not save.')).toBe('Could not save.');
  });
});
