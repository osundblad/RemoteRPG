import assert from 'node:assert/strict';
import { test } from 'node:test';

import { imageFileOf } from './files.mjs';

test('a picture of the campaign is images/<uuid>.<extension>', () => {
  for (const file of [
    'images/14806e1a-64c2-429d-bc5d-91875ee9358f.webp',
    'images/43062aea-649b-4f47-a49f-ca233f20b7e3.png',
    'images/43062aea-649b-4f47-a49f-ca233f20b7e3.jpg',
  ]) {
    assert.equal(imageFileOf({ file }), file);
  }
});

test('any other file is refused, so tidy reads and writes nothing outside the campaign', () => {
  for (const file of [
    '../../../.ssh/id_ed25519',
    '/etc/passwd',
    'images/../../escape.png',
    'images/43062aea-649b-4f47-a49f-ca233f20b7e3.png/../../x',
    'images/sub/43062aea-649b-4f47-a49f-ca233f20b7e3.png',
    'images/43062aea-649b-4f47-a49f-ca233f20b7e3.svg',
    'images/43062aea-649b-4f47-a49f-ca233f20b7e3.png\n',
    'campaign.json',
    '',
    undefined,
    42,
  ]) {
    assert.throws(() => imageFileOf({ file }), /Not a picture of the campaign/, String(file));
  }
  assert.throws(() => imageFileOf(undefined), /Not a picture of the campaign/);
});
