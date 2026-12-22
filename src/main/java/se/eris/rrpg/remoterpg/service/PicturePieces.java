package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;

import java.util.UUID;

/**
 * Stored pictures read a piece at a time, for sending them, each piece in a transaction of its own. Who may see a
 * picture is checked by the caller.
 */
@Service
@Transactional(readOnly = true)
public class PicturePieces {

    private final ImageDataRepository imageData;
    private final LibraryImageRepository library;

    public PicturePieces(ImageDataRepository imageData, LibraryImageRepository library) {
        this.imageData = imageData;
        this.library = library;
    }

    /** Where a picture's bytes are: a campaign's (by the id of its bytes) or the library's, and how many. */
    public record Stored(boolean inLibrary, UUID id, int size) {
    }

    /** A campaign's picture; not found when the campaign has no such picture. */
    public @NonNull Stored ofCampaign(UUID sessionId, UUID imageId) {
        return imageData.storedOf(imageId, sessionId)
                .map(data -> new Stored(false, data.getId(), data.getSize()))
                .orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** A library picture, in the library or in the trash; not found when there is none. */
    public @NonNull Stored ofLibrary(UUID imageId) {
        return library.sizeOf(imageId)
                .map(size -> new Stored(true, imageId, size))
                .orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** At most {@code length} of the picture's bytes, those after the first {@code from}; null once it is deleted. */
    public byte @Nullable [] piece(Stored picture, int from, int length) {
        // SQL counts from 1
        return picture.inLibrary() ? library.findPieceOf(picture.id(), from + 1, length)
                : imageData.findPieceOf(picture.id(), from + 1, length);
    }
}
