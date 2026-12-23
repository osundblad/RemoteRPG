// The picture files a campaign's campaign.json names, checked before tidy reads or writes them.

/** A picture as a campaign download names it: images/<uuid>.<extension>, nothing else. */
const IMAGE_FILE =
  /^images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|gif|webp)$/;

/**
 * The picture's file, inside the campaign's folder: a campaign.json from somewhere else (a stranger's download, tidied
 * by hand) could otherwise name a file outside it, which tidy would read and write with the developer's rights.
 */
export function imageFileOf(image) {
  if (typeof image?.file !== 'string' || !IMAGE_FILE.test(image.file)) {
    throw new Error(`Not a picture of the campaign: ${JSON.stringify(image?.file)}`);
  }
  return image.file;
}
