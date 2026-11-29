import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BackgroundDesign, usableDesign } from '../backgrounds/design';
import { BoardStore } from './board.store';
import { CampaignApiService } from './campaign-api.service';

/** A map's background design as kept, with the picture made from it last (null when that is not known). */
export interface StoredBackgroundDesign {
  imageId: string | null;
  design: BackgroundDesign;
}

/**
 * The background designs of the campaign's maps, for its GM: what the background generator made each map's picture
 * from, loaded from the server as they are asked for and kept here, so the Map panel knows which maps have one.
 */
@Injectable({ providedIn: 'root' })
export class BackgroundDesigns {
  private readonly api = inject(CampaignApiService);
  private readonly store = inject(BoardStore);
  /** The designs loaded, by map id: null for a map that has none. */
  private readonly known = signal<ReadonlyMap<string, StoredBackgroundDesign | null>>(new Map());

  /** Whether the map has a design, as far as is known: not until it is loaded. */
  has(mapId: string): boolean {
    return !!this.known().get(mapId);
  }

  /** Loads the map's design from the server; null when it has none, or none this page can read. */
  async load(mapId: string): Promise<StoredBackgroundDesign | null> {
    const kept = await firstValueFrom(
      this.api.backgroundDesign(this.store.requireSessionId(), mapId),
    );
    const design = kept ? usableDesign(kept.design) : null;
    const stored = design ? { imageId: kept?.imageId ?? null, design } : null;
    this.remember(mapId, stored);
    return stored;
  }

  /** Keeps the design as the map's on the server, with the picture made from it. */
  async save(mapId: string, design: BackgroundDesign, imageId: string | null): Promise<void> {
    await firstValueFrom(
      this.api.saveBackgroundDesign(this.store.requireSessionId(), mapId, imageId, design),
    );
    this.remember(mapId, { imageId, design });
  }

  private remember(mapId: string, stored: StoredBackgroundDesign | null): void {
    this.known.update((all) => new Map(all).set(mapId, stored));
  }
}
