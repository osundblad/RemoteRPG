import { Clock } from './models';

/** How a clock reads in a notice: its name and how much of it is filled ("Guards alerted 4/6"). */
export function clockText(clock: Pick<Clock, 'name' | 'segments'>, filled: number): string {
  return `${clock.name} ${filled}/${clock.segments}`;
}

/** What a clock's pie and name say when pointed at: its kind and how much is filled ("Danger · Guards 4/6"). */
export function clockTitle(clock: Pick<Clock, 'kind' | 'name' | 'segments' | 'filled'>): string {
  return `${clock.kind === 'DANGER' ? 'Danger' : 'Progress'} · ${clockText(clock, clock.filled)}`;
}

/** Whether the viewer may fill the clock: the GM any, a player a shown one the GM lets the players fill. */
export function mayFillClock(clock: Pick<Clock, 'shown' | 'playersFill'>, isGm: boolean): boolean {
  return isGm || (clock.shown && clock.playersFill);
}
