import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { campaignJsonIn, imageFileOf, pictureIn, renamedFileOf } from './files.mjs';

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

const ID = '43062aea-649b-4f47-a49f-ca233f20b7e3';
const FILE = `images/${ID}.png`;

/** A campaign folder with images/, and a file outside it, in a temporary folder of their own. */
function campaignFolder() {
  const root = mkdtempSync(join(tmpdir(), 'tidy-'));
  const folder = join(root, 'download');
  mkdirSync(join(folder, 'images'), { recursive: true });
  writeFileSync(join(root, 'secret'), 'not a picture');
  return { root, folder };
}

test('a picture is read where it is, a plain file inside the folder', () => {
  const { root, folder } = campaignFolder();
  try {
    writeFileSync(join(folder, FILE), 'png');
    assert.equal(pictureIn(folder, { file: FILE }), join(folder, FILE));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a picture that is a link, or in an images folder that is one, is not read', () => {
  const { root, folder } = campaignFolder();
  try {
    symlinkSync(join(root, 'secret'), join(folder, FILE));
    assert.throws(() => pictureIn(folder, { file: FILE }), /is a link/);

    rmSync(join(folder, 'images'), { recursive: true });
    mkdirSync(join(root, 'elsewhere'));
    writeFileSync(join(root, 'elsewhere', `${ID}.png`), 'not a picture');
    symlinkSync(join(root, 'elsewhere'), join(folder, 'images'));
    assert.throws(() => pictureIn(folder, { file: FILE }), /images folder is a link/);

    rmSync(join(folder, 'images'));
    mkdirSync(join(folder, FILE), { recursive: true });
    assert.throws(() => pictureIn(folder, { file: FILE }), /Not a picture of the campaign/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a picture keeps the ids it had, and an id that is no UUID cannot take it out of the folder', () => {
  const other = '14806e1a-64c2-429d-bc5d-91875ee9358f';
  assert.equal(renamedFileOf({ file: FILE }, new Map()), FILE);
  assert.equal(renamedFileOf({ file: FILE }, new Map([[ID, other]])), `images/${other}.png`);
  for (const planted of ['../../../../tmp/planted', `${other}/../../x`, '']) {
    assert.throws(
      () => renamedFileOf({ file: FILE }, new Map([[ID, planted]])),
      /Not a picture of the campaign/,
    );
  }
});

test("the campaign.json read is the folder's own plain file, not a link", () => {
  const { root, folder } = campaignFolder();
  try {
    writeFileSync(join(folder, 'campaign.json'), '{}');
    assert.equal(campaignJsonIn(folder), join(folder, 'campaign.json'));

    rmSync(join(folder, 'campaign.json'));
    writeFileSync(join(root, 'elsewhere.json'), '{"images":[],"maps":[]}');
    symlinkSync(join(root, 'elsewhere.json'), join(folder, 'campaign.json'));
    assert.throws(() => campaignJsonIn(folder), /campaign.json is a link/);

    rmSync(join(folder, 'campaign.json'));
    mkdirSync(join(folder, 'campaign.json'));
    assert.throws(() => campaignJsonIn(folder), /Not a file of the campaign/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a folder that is a link is not read, though a folder it is in may be one', () => {
  const root = mkdtempSync(join(tmpdir(), 'tidy-'));
  try {
    const real = join(root, 'real');
    mkdirSync(join(real, 'images'), { recursive: true });
    writeFileSync(join(real, 'campaign.json'), '{}');
    const file = 'images/14806e1a-64c2-429d-bc5d-91875ee9358f.webp';
    writeFileSync(join(real, file), 'picture');
    symlinkSync(real, join(root, 'campaign'));
    assert.throws(() => campaignJsonIn(join(root, 'campaign')), /the folder is a link/);
    assert.throws(() => pictureIn(join(root, 'campaign'), { file }), /the folder is a link/);
    assert.throws(() => campaignJsonIn(join(root, 'campaign') + '/'), /the folder is a link/);
    assert.throws(() => campaignJsonIn(join(root, 'campaign') + '//'), /the folder is a link/);
    for (const end of ['/.', '/./', '/.//', '/./.']) {
      assert.throws(() => campaignJsonIn(join(root, 'campaign') + end), /the folder is a link/);
    }
    assert.throws(
      () => campaignJsonIn(join(root, 'real', '..', 'campaign', '.')),
      /the folder is a link/,
    );

    symlinkSync(root, join(root, 'above'));
    assert.equal(
      campaignJsonIn(join(root, 'above', 'real')),
      join(root, 'above', 'real', 'campaign.json'),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
