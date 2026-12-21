import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { LibraryApiService } from '../library-api.service';
import { CampaignApiService } from '../campaign-api.service';
import { ImageInfo, ImageType, LibraryImage, SamplePicture } from '../models';
import { BoardStore } from '../board.store';

/**
 * The campaign's pictures: uploading them, copying them from the image library or the sample pictures, and listing
 * them by use.
 */
@Injectable({ providedIn: 'root' })
export class CampaignImages {
  private readonly store = inject(BoardStore);
  private readonly libraryApi = inject(LibraryApiService);
  private readonly campaignApi = inject(CampaignApiService);

  /** The campaign's background images, for picking an existing background. */
  listBackgroundImages(): Promise<ImageInfo[]> {
    return firstValueFrom(
      this.campaignApi.sessionImages(this.store.requireSessionId(), 'BACKGROUND'),
    );
  }

  /** The campaign's token images, for picking an existing picture for a token. */
  listTokenImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.campaignApi.sessionImages(this.store.requireSessionId(), 'TOKEN'));
  }

  /** The campaign's object pictures, for picking an existing picture for an object. */
  listObjectImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.campaignApi.sessionImages(this.store.requireSessionId(), 'OBJECT'));
  }

  /** The campaign's handout pictures, for picking an existing picture for a handout. */
  listHandoutImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.campaignApi.sessionImages(this.store.requireSessionId(), 'HANDOUT'));
  }

  /** The campaign's floor textures: those uploaded or from the library, and the app's own that have been made. */
  listFloorImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.campaignApi.sessionImages(this.store.requireSessionId(), 'FLOOR'));
  }

  /** The campaign's picture of a floor texture of the app's own: the one it has, or else {@code file}. */
  async uploadFloorTexture(file: File, builtin: string): Promise<string> {
    const sessionId = this.store.requireSessionId();
    return (await firstValueFrom(this.campaignApi.uploadFloorTexture(sessionId, file, builtin)))
      .imageId;
  }

  /** Deletes one of the campaign's own floor textures; the server refuses while a floor on any map has it. */
  async deleteFloorTexture(imageId: string): Promise<void> {
    await firstValueFrom(
      this.campaignApi.deleteFloorTexture(this.store.requireSessionId(), imageId),
    );
  }

  /**
   * The campaign's copy of a picture from the image library for this use (an object, a token, a background or a floor), made
   * the first time it is used, described as the campaign image it now is.
   */
  async useLibraryImage(image: LibraryImage, type: ImageType): Promise<ImageInfo> {
    const sessionId = this.store.requireSessionId();
    const { imageId } = await firstValueFrom(
      this.libraryApi.useLibraryImage(sessionId, image.id, type),
    );
    return {
      id: imageId,
      name: image.name,
      folder: 'Library',
      type,
      contentType: image.contentType,
      createdAt: new Date().toISOString(),
    };
  }

  /** The campaign's copy of a sample picture for this use, as the campaign picture it is (in the folder Samples). */
  async useSamplePicture(sample: SamplePicture, type: ImageType): Promise<ImageInfo> {
    const sessionId = this.store.requireSessionId();
    const { imageId } = await firstValueFrom(
      this.libraryApi.useSamplePicture(sessionId, sample.key, type),
    );
    return {
      id: imageId,
      name: sample.name,
      folder: 'Samples',
      type,
      contentType: sample.contentType,
      createdAt: new Date().toISOString(),
    };
  }

  async uploadImage(file: File, type: ImageType = 'TOKEN'): Promise<string> {
    const sessionId = this.store.requireSessionId();
    return (await firstValueFrom(this.campaignApi.uploadImage(sessionId, file, type))).imageId;
  }
}
