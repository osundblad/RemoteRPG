package se.eris.rrpg.remoterpg;

import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ImageService;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.zip.CRC32;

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

    /**
     * The PNG signature and a header declaring the size, without pixels: a picture that claims to be that large, as
     * the server reads it before decoding anything.
     */
    static byte[] pngOfSize(int width, int height) {
        ByteBuffer header = ByteBuffer.allocate(17);
        header.put("IHDR".getBytes(StandardCharsets.US_ASCII)).putInt(width).putInt(height)
                .put((byte) 8).put((byte) 0).put((byte) 0).put((byte) 0).put((byte) 0); // 8-bit grey
        CRC32 crc = new CRC32();
        crc.update(header.array());
        return ByteBuffer.allocate(8 + 4 + 17 + 4)
                .put(new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A})
                .putInt(13).put(header.array()).putInt((int) crc.getValue())
                .array();
    }

    /** Stores a background image for the campaign and returns its id. */
    static UUID storeBackground(ImageService images, ParticipantPrincipal gm, UUID sessionId) {
        return images.store(gm, sessionId, png("m.png"), ImageType.BACKGROUND);
    }
}
