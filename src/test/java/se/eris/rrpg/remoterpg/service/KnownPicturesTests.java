package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * That a campaign has a picture, and the picture's content type, are read once and then known; that it has none is
 * asked each time; after a deletion of the campaign's pictures everything of it is read again.
 */
class KnownPicturesTests {

    private final UUID campaign = UUID.randomUUID();
    private final UUID picture = UUID.randomUUID();
    private final StoredImageRepository images = mock(StoredImageRepository.class);
    private final KnownPictures known = new KnownPictures(images);

    @Test
    void aPictureTheCampaignHasIsReadOnce() {
        when(images.contentTypeOf(picture, campaign)).thenReturn(Optional.of("image/png"));

        for (int i = 0; i < 3; i++) {
            assertThat(known.has(campaign, picture)).isTrue();
            assertThat(known.contentTypeOf(campaign, picture)).contains("image/png");
        }

        verify(images, times(1)).contentTypeOf(picture, campaign);
    }

    @Test
    void aPictureTheCampaignHasNotIsAskedAboutEachTime_soANewOneIsFound() {
        UUID another = UUID.randomUUID();
        when(images.contentTypeOf(picture, campaign)).thenReturn(Optional.empty());
        when(images.contentTypeOf(picture, another)).thenReturn(Optional.of("image/png"));
        assertThat(known.has(another, picture)).isTrue();

        assertThat(known.has(campaign, picture)).as("another campaign's").isFalse();
        when(images.contentTypeOf(picture, campaign)).thenReturn(Optional.of("image/webp"));

        assertThat(known.contentTypeOf(campaign, picture)).contains("image/webp");
    }

    @Test
    void noPictureIsNoPictureOfTheCampaign_withoutAsking() {
        assertThat(known.has(campaign, null)).isFalse();

        verifyNoInteractions(images);
    }

    @Test
    void afterADeletionTheCampaignsPicturesAreReadAgain_theOtherCampaignsAreKept() {
        UUID another = UUID.randomUUID();
        UUID kept = UUID.randomUUID();
        when(images.contentTypeOf(picture, campaign)).thenReturn(Optional.of("image/png"));
        when(images.contentTypeOf(kept, campaign)).thenReturn(Optional.of("image/png"));
        when(images.contentTypeOf(picture, another)).thenReturn(Optional.of("image/png"));
        assertThat(known.has(campaign, picture)).isTrue();
        assertThat(known.has(campaign, kept)).isTrue();
        assertThat(known.has(another, picture)).isTrue();

        when(images.contentTypeOf(picture, campaign)).thenReturn(Optional.empty());
        known.deleted(campaign);

        assertThat(known.has(campaign, picture)).isFalse();
        assertThat(known.has(campaign, kept)).isTrue();
        assertThat(known.has(campaign, kept)).isTrue();
        assertThat(known.has(another, picture)).isTrue();
        verify(images, times(2)).contentTypeOf(kept, campaign);
        verify(images, times(1)).contentTypeOf(picture, another);
    }

    @Test
    void whetherAPictureIsStoredIsAskedOfTheDatabaseEachTime_whateverIsKnown() {
        when(images.contentTypeOf(picture, campaign)).thenReturn(Optional.of("image/png"));
        assertThat(known.has(campaign, picture)).isTrue();
        when(images.existsByIdAndSessionId(picture, campaign)).thenReturn(true, false);

        assertThat(known.stored(campaign, picture)).isTrue();
        assertThat(known.stored(campaign, picture)).as("gone, though nobody told").isFalse();
        assertThat(known.stored(campaign, null)).isFalse();
        verify(images, times(2)).existsByIdAndSessionId(picture, campaign);
    }

    /** A read that began before a deletion committed may have seen the picture: it is not kept. */
    @Test
    void whatWasReadWhileADeletionCommittedIsNotKept() {
        when(images.contentTypeOf(picture, campaign)).thenAnswer(_ -> {
            known.deleted(campaign); // commits while the picture is being read
            return Optional.of("image/png");
        }).thenReturn(Optional.empty());

        assertThat(known.has(campaign, picture)).as("as read").isTrue();

        assertThat(known.has(campaign, picture)).as("asked again").isFalse();
    }

    /** Else each campaign ever opened would keep its pictures' types until the server stops. */
    @Test
    void onlySoManyAreKept_thoseAskedAboutLast() {
        when(images.contentTypeOf(any(), any())).thenReturn(Optional.of("image/png"));
        UUID longAgo = UUID.randomUUID();
        known.has(campaign, longAgo);
        known.has(campaign, picture);
        for (int i = 0; i < KnownPictures.MAX_KEPT - 1; i++) {
            known.has(UUID.randomUUID(), UUID.randomUUID());
            known.has(campaign, picture);
        }

        known.has(campaign, longAgo);

        verify(images, times(1)).contentTypeOf(picture, campaign);
        verify(images, times(2)).contentTypeOf(longAgo, campaign);
    }
}
