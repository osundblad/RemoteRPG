package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The width and height of pictures are read from the start of their bytes once, and kept: asked again, the database is
 * not asked again. All of the bytes are read only when the start does not hold the header.
 */
class ImageDimensionsTests {

    private final ImageDataRepository imageData = mock(ImageDataRepository.class);
    private final ImageDimensions dimensions = new ImageDimensions(imageData);

    @Test
    void aPictureIsMeasuredFromTheStartOfItsBytes_once() {
        UUID id = UUID.randomUUID();
        byte[] png = png(300, 200);
        startsAre(Map.of(id, png));

        assertThat(dimensions.of(List.of(id))).containsEntry(id, new ImageDimensions.Dimensions(300, 200));
        assertThat(dimensions.of(List.of(id, id))).containsOnlyKeys(id);

        verify(imageData, times(1)).startsOf(anyCollection(), anyInt());
        verify(imageData, never()).bytesById(any());
    }

    @Test
    void aPictureWhoseHeaderIsNotInItsStart_isMeasuredFromAllOfIt() {
        UUID id = UUID.randomUUID();
        byte[] whole = png(64, 48);
        byte[] start = Arrays.copyOf(whole, 8); // the signature, without the header that follows it
        when(imageData.startsOf(anyCollection(), anyInt()))
                .thenReturn(List.<Object[]>of(new Object[]{id, whole.length, start}));
        when(imageData.bytesById(id)).thenReturn(Optional.of(whole));

        assertThat(dimensions.of(List.of(id))).containsEntry(id, new ImageDimensions.Dimensions(64, 48));
        assertThat(dimensions.of(List.of(id))).containsOnlyKeys(id);

        verify(imageData, times(1)).bytesById(id);
    }

    @Test
    void bytesThatAreNoPicture_areLeftOut_andNotReadAgain() {
        UUID id = UUID.randomUUID();
        byte[] notPicture = {1, 2, 3};
        startsAre(Map.of(id, notPicture));

        assertThat(dimensions.of(List.of(id))).isEmpty();
        assertThat(dimensions.of(List.of(id))).isEmpty();

        verify(imageData, times(1)).startsOf(anyCollection(), anyInt());
        verify(imageData, never()).bytesById(any()); // the start was all there is
    }

    @Test
    void bytesGoneMeanwhile_areLeftOut() {
        UUID gone = UUID.randomUUID();
        when(imageData.startsOf(anyCollection(), anyInt())).thenReturn(List.of());

        assertThat(dimensions.of(Arrays.asList(gone, null))).isEmpty();
    }

    @Test
    void manyPictures_areReadInBatches_ofOnlyThoseNotKnownYet() {
        List<UUID> ids = IntStream.range(0, 450).mapToObj(i -> UUID.randomUUID()).toList();
        List<Collection<UUID>> asked = new ArrayList<>();
        byte[] png = png(2, 2);
        when(imageData.startsOf(anyCollection(), anyInt())).thenAnswer(call -> {
            Collection<UUID> batch = call.getArgument(0);
            asked.add(List.copyOf(batch));
            return batch.stream().map(id -> new Object[]{id, png.length, png}).toList();
        });

        assertThat(dimensions.of(ids.subList(0, 10))).hasSize(10);
        assertThat(dimensions.of(ids)).hasSize(450);

        assertThat(asked).extracting(Collection::size).containsExactly(10, 200, 200, 40);
        verify(imageData, times(4)).startsOf(anyCollection(), eq(ImageDimensions.START_LENGTH));
    }

    private void startsAre(Map<UUID, byte[]> starts) {
        when(imageData.startsOf(anyCollection(), anyInt())).thenReturn(starts.entrySet().stream()
                .map(e -> new Object[]{e.getKey(), e.getValue().length, e.getValue()}).toList());
    }

    private static byte[] png(int width, int height) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), "png", out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
