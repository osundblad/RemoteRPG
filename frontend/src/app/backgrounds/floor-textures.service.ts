import { Injectable } from '@angular/core';
import { loadPicture } from '../board/map-picture';
import { generateFloorTile } from './floor-tile';

/** Makes the floor textures that come with the app, and measures others. */
@Injectable({ providedIn: 'root' })
export class FloorTextures {
  /** The picture of a material's texture. */
  make(material: string): Promise<File> {
    return generateFloorTile(material);
  }

  /** How many pixels wide the picture at the URL is. */
  async widthOf(url: string): Promise<number> {
    return (await loadPicture(url)).width;
  }
}
