package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ImageEntry;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.zip.ZipOutputStream;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Writing an archive's pictures, which the export reads one at a time after it has listed them. */
class MapArchiveTests {

    private final ImageDataRepository imageData = mock(ImageDataRepository.class);
    private final MapArchive archive = new MapArchive(mock(GameMapRepository.class), mock(TokenRepository.class),
            mock(WallRepository.class), mock(StrokeRepository.class), mock(NoteRepository.class),
            mock(MapObjectRepository.class), mock(MapFloorRepository.class), mock(StoredImageRepository.class),
            imageData, mock(FogStateRepository.class), mock(TokenCache.class), mock(ImageService.class),
            mock(BackgroundDesignService.class), mock(StairsTags.class), mock(TravelMaps.class), mock(TravelParties.class));

    private static ImageEntry entry(UUID id) {
        return new ImageEntry(id, "Floor", null, ImageType.BACKGROUND, "image/png", "images/" + id + ".png",
                Instant.now(), true, null);
    }

    /**
     * An export takes no turn, so a picture (a floor's texture) can be deleted between listing it and writing its
     * file: the download is refused with a conflict, to be tried again, rather than failing with a server error or
     * making an archive that lists a file it lacks.
     */
    @Test
    void aPictureDeletedDuringTheDownloadRefusesItWithAConflict() {
        UUID kept = UUID.randomUUID();
        UUID gone = UUID.randomUUID();
        when(imageData.bytesOfImage(kept)).thenReturn(Optional.of(new byte[]{1, 2}));
        when(imageData.bytesOfImage(gone)).thenReturn(Optional.empty());
        ZipOutputStream zip = new ZipOutputStream(new ByteArrayOutputStream());

        refused(() -> archive.writeImages(List.of(entry(kept), entry(gone)), zip), HttpStatus.CONFLICT,
                "A picture was deleted while the file was being made; download it again");
    }
}
