// The picture files a campaign's campaign.json names, checked before tidy reads or writes them: a campaign.json from
// somewhere else (a stranger's download, tidied by hand) could otherwise make tidy read or write outside the campaign's
// folder with the developer's rights, and a file read would end up in the repository.
import { lstatSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** A picture as a campaign download names it: images/<uuid>.<extension>, nothing else. */
const IMAGE_FILE = new RegExp(`^images/${UUID}\\.(png|jpe?g|gif|webp)$`);

/** The picture's file, images/<uuid>.<extension>, or an error. */
export function imageFileOf(image) {
  if (typeof image?.file !== 'string' || !IMAGE_FILE.test(image.file)) {
    throw new Error(`Not a picture of the campaign: ${JSON.stringify(image?.file)}`);
  }
  return image.file;
}

/**
 * A file in the folder, to read: a plain file there, not a link, and inside the folder however it is reached. The
 * folder itself may not be a link either (a link a stranger's zip holds at its top), though a folder it is in may
 * (on the Mac /tmp is one).
 */
function plainFileIn(folder, name, what) {
  // Resolved first: a trailing separator, or a last "." ("campaign/."), would make lstat follow a link
  if (lstatSync(resolve(folder)).isSymbolicLink()) {
    throw new Error(`Not a file of the campaign: the folder is a link (${folder})`);
  }
  const path = join(folder, name);
  if (lstatSync(path).isSymbolicLink()) {
    throw new Error(`Not a file of the campaign: its ${what} is a link (${name})`);
  }
  if (!lstatSync(path).isFile() || !realpathSync(path).startsWith(realpathSync(folder) + sep)) {
    throw new Error(`Not a file of the campaign: ${name}`);
  }
  return path;
}

/** The folder's campaign.json, to read: a plain file in it, not a link (which unzipping keeps). */
export function campaignJsonIn(folder) {
  return plainFileIn(folder, 'campaign.json', 'campaign.json');
}

/**
 * The picture's file in the folder, to read: a plain file there, neither it nor its images folder a link (which
 * unzipping keeps, and reading would follow anywhere), and inside the folder however it is reached.
 */
export function pictureIn(folder, image) {
  const file = imageFileOf(image);
  if (lstatSync(join(folder, 'images')).isSymbolicLink()) {
    throw new Error(`Not a picture of the campaign: its images folder is a link (${file})`);
  }
  try {
    return plainFileIn(folder, file, 'picture');
  } catch (error) {
    throw new Error(
      error.message.replace('Not a file of the campaign', 'Not a picture of the campaign'),
    );
  }
}

/**
 * The picture's file with the ids it is to keep (from the campaign.json here, which a first tidy filled from a
 * download): checked again, so that an id that is no UUID cannot make it a file outside the campaign's folder.
 */
export function renamedFileOf(image, ids) {
  const file = imageFileOf(image).replace(new RegExp(UUID, 'g'), (id) => ids.get(id) ?? id);
  return imageFileOf({ file });
}
