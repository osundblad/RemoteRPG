import { Role } from '../core/models';

/** The GM always pings in gold, so everybody knows at once who is pointing. */
export const GM_PING_COLOR = '#ffc531';

/** Bright colours that stand out on dark and light maps, none of them close to the GM's gold. */
const PLAYER_PING_COLORS = [
  '#4dd2ff',
  '#ff5ca8',
  '#7ee081',
  '#b48cff',
  '#ff8a3d',
  '#3dffd8',
  '#ff4d4d',
  '#9fd1ff',
];

/** A participant's ping colour: the same on every screen and in every session, as it only depends on their id. */
export function pingColor(participantId: string, role: Role | undefined): string {
  if (role === 'GM') {
    return GM_PING_COLOR;
  }
  let hash = 0;
  for (let i = 0; i < participantId.length; i++) {
    hash = (hash * 31 + participantId.charCodeAt(i)) | 0;
  }
  return PLAYER_PING_COLORS[Math.abs(hash) % PLAYER_PING_COLORS.length];
}
