import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../api.service';
import { ImageInfo, ImageType, LibraryImage } from '../models';
import { BoardStore } from '../board.store';

/**
 * The campaign's pictures: uploading them, copying them from the image library, and listing them by use.
 */
@Injectable({ providedIn: 'root' })
export class CampaignImages {
  private readonly store = inject(BoardStore);
  private readonly api = inject(ApiService);

  /** The campaign's background images, for picking an existing background. */
  listBackgroundImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.api.sessionImages(this.store.requireSessionId(), 'BACKGROUND'));
  }

  /** The campaign's token images, for picking an existing picture for a token. */
  listTokenImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.api.sessionImages(this.store.requireSessionId(), 'TOKEN'));
  }

  /** The campaign's object pictures, for picking an existing picture for an object. */
  listObjectImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.api.sessionImages(this.store.requireSessionId(), 'OBJECT'));
  }

  /**
   * The campaign's copy of a picture from the image library for this use (an object, a token or a background), made
   * the first time it is used, described as the campaign image it now is.
   */
  async useLibraryImage(image: LibraryImage, type: ImageType): Promise<ImageInfo> {
    const sessionId = this.store.requireSessionId();
    const { imageId } = await firstValueFrom(this.api.useLibraryImage(sessionId, image.id, type));
    return {
      id: imageId,
      name: image.name,
      folder: 'Library',
      type,
      contentType: image.contentType,
      createdAt: new Date().toISOString(),
    };
  }

  async uploadImage(file: File, type: ImageType = 'TOKEN'): Promise<string> {
    const sessionId = this.store.requireSessionId();
    return (await firstValueFrom(this.api.uploadImage(sessionId, file, type))).imageId;
  }
}
