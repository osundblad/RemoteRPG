import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { failure, uploadFailure } from './upload-failure';

describe('uploadFailure', () => {
  it("gives the server's reason when it sent one", () => {
    const rejected = new HttpErrorResponse({
      status: 400,
      error: { message: 'Only PNG, JPEG, GIF and WebP images are supported' },
    });
    expect(uploadFailure('object image', rejected)).toBe(
      'Could not upload the object image: Only PNG, JPEG, GIF and WebP images are supported',
    );
  });

  it('explains a file that is too large, a server that is down and other failures', () => {
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 413 }))).toBe(
      'Could not upload the token image: the file is too large',
    );
    const told = new HttpErrorResponse({
      status: 413,
      error: { message: 'A file can be at most 40 MB' },
    });
    expect(uploadFailure('token image', told)).toBe(
      'Could not upload the token image: A file can be at most 40 MB',
    );
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 0 }))).toBe(
      'Could not upload the token image: the server cannot be reached',
    );
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 500 }))).toBe(
      'Could not upload the token image: the server answered 500',
    );
    expect(uploadFailure('object image', new Error('Not in a session'))).toBe(
      'Could not upload the object image: Not in a session',
    );
    expect(uploadFailure('object image', 'odd')).toBe('Could not upload the object image.');
  });

  it('says what else could not be done', () => {
    expect(failure('export the map', new HttpErrorResponse({ status: 0 }))).toBe(
      'Could not export the map: the server cannot be reached',
    );
    expect(failure('export the map', null)).toBe('Could not export the map.');
  });
});
