package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * A campaign's picture is kept once a request has read all of it in order, within the cache's bytes: not one too
 * large, not one that broke off, and one request at a time collects a picture.
 */
class WholePicturesTests {

    private static final byte[] PICTURE = {1, 2, 3, 4, 5};

    private final UUID id = UUID.randomUUID();
    private final AtomicLong now = new AtomicLong();
    private final WholePictures pictures = new WholePictures(40, now::get);

    /** Reads the picture in pieces of at most two bytes, as a request does. */
    private static void read(PictureStream.Pieces pieces, byte[] picture) {
        for (int from = 0; from < picture.length; from += 2) {
            pieces.read(from, Math.min(2, picture.length - from));
        }
    }

    private static PictureStream.Pieces of(byte[] picture) {
        return (from, length) -> Arrays.copyOfRange(picture, from, from + length);
    }

    /** The picture as kept; null when it is not. */
    private byte[] kept(UUID imageId) {
        Integer size = pictures.sizeOf(imageId);
        return size == null ? null : pictures.piece(imageId, 0, size);
    }

    @Test
    void aPictureReadToItsEndIsKept_notBefore() {
        PictureStream.Pieces pieces = pictures.keeping(id, PICTURE.length, of(PICTURE));
        assertThat(pieces.read(0, 2)).containsExactly(1, 2);
        assertThat(pieces.read(2, 2)).containsExactly(3, 4);
        assertThat(kept(id)).isNull();

        assertThat(pieces.read(4, 1)).containsExactly(5);

        assertThat(kept(id)).containsExactly(1, 2, 3, 4, 5);
        assertThat(pictures.keptBytes()).isEqualTo(5);
        assertThat(pieces.read(0, 2)).as("read again, it changes nothing").containsExactly(1, 2);
        assertThat(kept(id)).containsExactly(1, 2, 3, 4, 5);
    }

    @Test
    void aPictureLargerThanAQuarterOfTheCacheIsNotKept_norAnEmptyOne() {
        byte[] large = new byte[11];
        PictureStream.Pieces unchanged = of(large);

        assertThat(pictures.keeping(id, large.length, unchanged)).isSameAs(unchanged);
        assertThat(pictures.keeping(id, 0, unchanged)).isSameAs(unchanged);
        assertThat(new WholePictures(0, now::get).keeping(id, 1, unchanged)).isSameAs(unchanged);
    }

    @Test
    void aPictureThatIsGonePartWay_orReadOutOfOrder_orLongerThanItSaid_isNotKept() {
        PictureStream.Pieces gone = pictures.keeping(id, PICTURE.length, (from, length) -> from == 0
                ? new byte[]{1, 2} : null);
        gone.read(0, 2);
        assertThat(gone.read(2, 2)).isNull();
        assertThat(gone.read(4, 1)).isNull();
        assertThat(kept(id)).isNull();

        UUID skipped = UUID.randomUUID();
        PictureStream.Pieces outOfOrder = pictures.keeping(skipped, PICTURE.length, of(PICTURE));
        outOfOrder.read(2, 2);
        outOfOrder.read(4, 1);
        assertThat(kept(skipped)).isNull();

        UUID longer = UUID.randomUUID();
        PictureStream.Pieces tooLong = pictures.keeping(longer, 2, (_, _) -> new byte[]{1, 2, 3});
        tooLong.read(0, 2);
        assertThat(kept(longer)).isNull();

        UUID empty = UUID.randomUUID();
        PictureStream.Pieces nothing = pictures.keeping(empty, 2, (_, _) -> new byte[0]);
        nothing.read(0, 2);
        assertThat(kept(empty)).isNull();

        // Each of them may be collected again at once
        read(pictures.keeping(id, PICTURE.length, of(PICTURE)), PICTURE);
        assertThat(kept(id)).containsExactly(1, 2, 3, 4, 5);
    }

    @Test
    void oneRequestAtATimeCollectsAPicture_untilItsReaderHasBeenAwayForLong() {
        PictureStream.Pieces first = pictures.keeping(id, PICTURE.length, of(PICTURE));
        first.read(0, 2);
        PictureStream.Pieces plain = of(PICTURE);

        assertThat(pictures.keeping(id, PICTURE.length, plain)).as("the first is still reading").isSameAs(plain);

        now.addAndGet(121_000_000_000L);
        PictureStream.Pieces second = pictures.keeping(id, PICTURE.length, plain);
        assertThat(second).as("the first one left").isNotSameAs(plain);
        // The first one ends after all: the picture is the second's to keep
        first.read(2, 2);
        first.read(4, 1);
        assertThat(kept(id)).isNull();
        read(second, PICTURE);
        assertThat(kept(id)).containsExactly(1, 2, 3, 4, 5);
    }

    @Test
    void aKeptPictureIsGivenInPieces_copied() {
        read(pictures.keeping(id, PICTURE.length, of(PICTURE)), PICTURE);

        assertThat(pictures.piece(id, 0, 2)).containsExactly(1, 2);
        assertThat(pictures.piece(id, 4, 2)).containsExactly(5);
        pictures.piece(id, 0, 5)[0] = 9;
        assertThat(kept(id)).containsExactly(1, 2, 3, 4, 5);
        assertThat(pictures.piece(UUID.randomUUID(), 0, 2)).isNull();
    }

    /** Whoever fetches many large pictures slowly does not have the server hold them all. */
    @Test
    void onlySoMuchIsCollectedAtATime() {
        byte[] ten = new byte[10];
        PictureStream.Pieces plain = of(ten);
        PictureStream.Pieces first = pictures.keeping(id, ten.length, plain);
        PictureStream.Pieces second = pictures.keeping(UUID.randomUUID(), ten.length, plain);
        assertThat(second).isNotSameAs(plain);
        UUID third = UUID.randomUUID();

        assertThat(pictures.keeping(third, ten.length, plain)).as("half the cache is taken").isSameAs(plain);
        read(first, ten);
        assertThat(kept(id)).isNotNull();
        read(pictures.keeping(third, ten.length, plain), ten);
        assertThat(kept(third)).as("there is room again").isNotNull();

        UUID left = UUID.randomUUID();
        assertThat(pictures.keeping(left, ten.length, plain)).isNotSameAs(plain);
        now.addAndGet(121_000_000_000L); // the readers of the second and of this one are gone
        read(pictures.keeping(UUID.randomUUID(), ten.length, plain), ten);
        assertThat(pictures.keeping(left, ten.length, plain)).isNotSameAs(plain);
        assertThat(pictures.keeping(UUID.randomUUID(), ten.length, plain)).isNotSameAs(plain);
    }

    /** A client that has gone, or a database that does not answer, leaves the room to the next at once. */
    @Test
    void whatIsClosedOrFailsPartWayLeavesItsRoom() {
        byte[] ten = new byte[10];
        PictureStream.Pieces plain = of(ten);
        PictureStream.Pieces closed = pictures.keeping(id, ten.length, plain);
        PictureStream.Pieces failing = pictures.keeping(UUID.randomUUID(), ten.length, (_, _) -> {
            throw new IllegalStateException("no connection");
        });
        UUID next = UUID.randomUUID();
        assertThat(pictures.keeping(next, ten.length, plain)).as("half the cache is taken").isSameAs(plain);

        closed.read(0, 2);
        closed.close();
        assertThatThrownBy(() -> failing.read(0, 2)).hasMessage("no connection");

        PictureStream.Pieces again = pictures.keeping(id, ten.length, plain);
        read(pictures.keeping(next, ten.length, plain), ten);
        assertThat(kept(next)).isNotNull();
        closed.close(); // it is another's to collect by now
        closed.read(2, 2);
        read(again, ten);
        assertThat(kept(id)).isNotNull();
        again.close();
        assertThat(kept(id)).as("closed once it is kept").isNotNull();
    }

    @Test
    void thePicturesUsedLongestAgoAreLetGoWhenTheCacheIsFull() {
        UUID[] ids = new UUID[5];
        byte[] ten = new byte[10];
        for (int i = 0; i < 4; i++) {
            ids[i] = UUID.randomUUID();
            read(pictures.keeping(ids[i], ten.length, of(ten)), ten);
        }
        assertThat(pictures.keptBytes()).isEqualTo(40);
        assertThat(kept(ids[0])).as("used now").isNotNull();

        ids[4] = UUID.randomUUID();
        read(pictures.keeping(ids[4], ten.length, of(ten)), ten);

        assertThat(pictures.keptBytes()).isEqualTo(40);
        assertThat(kept(ids[1])).as("used longest ago").isNull();
        assertThat(kept(ids[0])).isNotNull();
        assertThat(kept(ids[4])).isNotNull();
        // Kept again, it counts once
        read(pictures.keeping(ids[4], ten.length, of(ten)), ten);
        assertThat(pictures.keptBytes()).isEqualTo(40);
    }
}
