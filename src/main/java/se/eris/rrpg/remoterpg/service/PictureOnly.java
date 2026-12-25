package se.eris.rrpg.remoterpg.service;

/**
 * Leaves out of a picture's file what does not tell how the picture looks: where and when a photo was taken, texts of
 * the programs it went through, second pictures. Whoever may see a picture can save its file, and read all of that.
 * A change of what is kept comes with a migration that cleans the stored pictures again, as
 * {@code V133__only_the_picture} does, since a campaign finds a picture it has by the hash of its bytes.
 */
public final class PictureOnly {

    private PictureOnly() {
    }

    /**
     * The JPEG, PNG or WebP with its picture as it is, bit by bit, its colors and how it is turned. One with nothing
     * more is returned as it is, and so is any other file, a GIF among them.
     */
    static byte[] of(byte[] data) {
        if (PngParts.isPng(data)) {
            return PngParts.pictureOnly(data);
        }
        return WebpParts.isWebp(data) ? WebpParts.pictureOnly(data) : JpegParts.firstPicture(data);
    }

    /**
     * {@link #of} for a picture stored before all files were cleaned, or read: itself when the size of what is left
     * cannot be read, since a browser may still show such a file.
     */
    public static byte[] ofStored(byte[] data) {
        byte[] picture = of(data);
        return PictureHeader.read(picture) == null ? data : picture;
    }
}
