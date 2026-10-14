package se.eris.rrpg.remoterpg;

import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ImageService;

import java.util.UUID;

/** Tiny stand-in images for tests that need something stored. */
final class TestImages {

    /** Just the PNG signature and two bytes: enough to pass the upload's content check. */
    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0};

    private TestImages() {
    }

    /** An uploaded PNG file with the given filename. */
    static MockMultipartFile png(String filename) {
        return new MockMultipartFile("file", filename, "image/png", PNG);
    }

    /** Stores a background image for the campaign and returns its id. */
    static UUID storeBackground(ImageService images, ParticipantPrincipal gm, UUID sessionId) {
        return images.store(gm, sessionId, png("m.png"), ImageType.BACKGROUND);
    }
}
