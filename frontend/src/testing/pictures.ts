import { CampaignPicture, PictureUse } from '../app/core/models';

/** For specs: a campaign's picture as the Pictures page gets it, a 100 by 100 token picture nothing shows. */
export function picture(
  id: string,
  name: string,
  extra: Partial<CampaignPicture> = {},
): CampaignPicture {
  return {
    id,
    name,
    folder: '',
    type: 'TOKEN',
    contentType: 'image/png',
    createdAt: '2026-12-01T10:00:00Z',
    size: 1000,
    dataId: `data-${id}`,
    width: 100,
    height: 100,
    uses: [],
    ...extra,
  };
}

/** For specs: something that shows a picture, on the map of the name when one is given. */
export function pictureUse(
  kind: PictureUse['kind'],
  name: string | null,
  map?: string,
  extra: Partial<PictureUse> = {},
): PictureUse {
  return {
    kind,
    id: `${kind}-${name}`,
    name,
    mapId: map ? `map-${map}` : null,
    mapName: map ?? null,
    mapHidden: false,
    ...extra,
  };
}
