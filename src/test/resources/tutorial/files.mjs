// The picture files a campaign's campaign.json names, checked before tidy reads or writes them: a campaign.json from
// somewhere else (a stranger's download, tidied by hand) could otherwise make tidy read or write outside the campaign's
// folder with the developer's rights, and a file read would end up in the repository.
import { lstatSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';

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
 * The picture's file in the folder, to read: a plain file there, neither it nor its images folder a link (which
 * unzipping keeps, and reading would follow anywhere), and inside the folder however it is reached.
 */
export function pictureIn(folder, image) {
  const path = join(folder, imageFileOf(image));
  for (const [what, link] of [
    ['images folder', join(folder, 'images')],
    ['picture', path],
  ]) {
    if (lstatSync(link).isSymbolicLink()) {
      throw new Error(
        `Not a picture of the campaign: its ${what} is a link (${imageFileOf(image)})`,
      );
    }
  }
  if (!lstatSync(path).isFile() || !realpathSync(path).startsWith(realpathSync(folder) + sep)) {
    throw new Error(`Not a picture of the campaign: ${imageFileOf(image)}`);
  }
  return path;
}

/**
 * The picture's file with the ids it is to keep (from the campaign.json here, which a first tidy filled from a
 * download): checked again, so that an id that is no UUID cannot make it a file outside the campaign's folder.
 */
export function renamedFileOf(image, ids) {
  const file = imageFileOf(image).replace(new RegExp(UUID, 'g'), (id) => ids.get(id) ?? id);
  return imageFileOf({ file });
}
