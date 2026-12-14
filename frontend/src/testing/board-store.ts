import { Provider, signal } from '@angular/core';
import { vi } from 'vitest';
import { BoardStore } from '../app/core/board.store';
import { CampaignCommands } from '../app/core/commands/campaign-commands';
import { CampaignImages } from '../app/core/commands/campaign-images';
import { ClockCommands } from '../app/core/commands/clock-commands';
import { CombatCommands } from '../app/core/commands/combat-commands';
import { DrawingCommands } from '../app/core/commands/drawing-commands';
import { FloorCommands } from '../app/core/commands/floor-commands';
import { MapCommands } from '../app/core/commands/map-commands';
import { NoteCommands } from '../app/core/commands/note-commands';
import { ObjectCommands } from '../app/core/commands/object-commands';
import { SheetCommands } from '../app/core/commands/sheet-commands';
import { TableCommands } from '../app/core/commands/table-commands';
import { TimeCommands } from '../app/core/commands/time-commands';
import { TokenCommands } from '../app/core/commands/token-commands';
import { TurnCommands } from '../app/core/commands/turn-commands';
import { WallCommands } from '../app/core/commands/wall-commands';

/** The services that send the board's commands (see core/commands), each standing in with the same object. */
const COMMANDS = [
  CampaignCommands,
  CampaignImages,
  ClockCommands,
  CombatCommands,
  DrawingCommands,
  FloorCommands,
  MapCommands,
  NoteCommands,
  ObjectCommands,
  SheetCommands,
  TableCommands,
  TimeCommands,
  TokenCommands,
  TurnCommands,
  WallCommands,
];

/**
 * Provides one stand-in for the board store and its command services: a spec gives the signals and the commands its
 * component uses, whichever of them it gets them from.
 */
export function provideBoardStore(stub: object): Provider[] {
  return [BoardStore, ...COMMANDS].map((token) => ({ provide: token, useValue: stub }));
}

/** Stands in for the store's errors: {@code showError} keeps the newest in {@code latestError}, for a spec to read. */
export function boardErrors() {
  const latestError = signal<{ readonly text: string } | null>(null);
  return { latestError, showError: vi.fn((text: string) => latestError.set({ text })) };
}
