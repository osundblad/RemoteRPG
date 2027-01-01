package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.PictureKind;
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
        when(images.kindOf(picture, campaign)).thenReturn(Optional.of(new PictureKind("image/png", ImageType.TOKEN)));

        for (int i = 0; i < 3; i++) {
            assertThat(known.has(campaign, picture)).isTrue();
            assertThat(known.contentTypeOf(campaign, picture)).contains("image/png");
        }

        verify(images, times(1)).kindOf(picture, campaign);
    }

    @Test
    void aPictureTheCampaignHasNotIsAskedAboutEachTime_soANewOneIsFound() {
        UUID another = UUID.randomUUID();
        when(images.kindOf(picture, campaign)).thenReturn(Optional.empty());
        when(images.kindOf(picture, another)).thenReturn(Optional.of(new PictureKind("image/png", ImageType.TOKEN)));
        assertThat(known.has(another, picture)).isTrue();

        assertThat(known.has(campaign, picture)).as("another campaign's").isFalse();
        when(images.kindOf(picture, campaign)).thenReturn(Optional.of(new PictureKind("image/webp", ImageType.TOKEN)));

        assertThat(known.contentTypeOf(campaign, picture)).contains("image/webp");
    }

    @Test
    void whetherItIsABackgroundIsKnownWithIt() {
        UUID scan = UUID.randomUUID();
        when(images.kindOf(picture, campaign)).thenReturn(Optional.of(new PictureKind("image/png", ImageType.TOKEN)));
        when(images.kindOf(scan, campaign)).thenReturn(Optional.of(new PictureKind("image/png", ImageType.BACKGROUND)));
        assertThat(known.has(campaign, scan)).isTrue();

        assertThat(known.isBackground(campaign, scan)).isTrue();
        assertThat(known.isBackground(campaign, picture)).isFalse();
        assertThat(known.isForTokens(campaign, picture)).isTrue();
        assertThat(known.isForTokens(campaign, scan)).isFalse();
        assertThat(known.isForTokens(campaign, UUID.randomUUID())).as("none there is").isFalse();
        assertThat(known.isBackground(campaign, UUID.randomUUID())).as("none there is").isFalse();
        verify(images, times(1)).kindOf(scan, campaign);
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
        when(images.kindOf(picture, campaign)).thenReturn(Optional.of(new PictureKind("image/png", ImageType.TOKEN)));
        when(images.kindOf(kept, campaign)).thenReturn(Optional.of(new PictureKind("image/png", ImageType.TOKEN)));
        when(images.kindOf(picture, another)).thenReturn(Optional.of(new PictureKind("image/png", ImageType.TOKEN)));
        assertThat(known.has(campaign, picture)).isTrue();
        assertThat(known.has(campaign, kept)).isTrue();
        assertThat(known.has(another, picture)).isTrue();

        when(images.kindOf(picture, campaign)).thenReturn(Optional.empty());
        known.deleted(campaign);

        assertThat(known.has(campaign, picture)).isFalse();
        assertThat(known.has(campaign, kept)).isTrue();
        assertThat(known.has(campaign, kept)).isTrue();
        assertThat(known.has(another, picture)).isTrue();
        verify(images, times(2)).kindOf(kept, campaign);
        verify(images, times(1)).kindOf(picture, another);
    }

    @Test
    void whetherAPictureIsStoredIsAskedOfTheDatabaseEachTime_whateverIsKnown() {
        when(images.kindOf(picture, campaign)).thenReturn(Optional.of(new PictureKind("image/png", ImageType.TOKEN)));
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
        when(images.kindOf(picture, campaign)).thenAnswer(_ -> {
            known.deleted(campaign); // commits while the picture is being read
            return Optional.of(new PictureKind("image/png", ImageType.TOKEN));
        }).thenReturn(Optional.empty());

        assertThat(known.has(campaign, picture)).as("as read").isTrue();

        assertThat(known.has(campaign, picture)).as("asked again").isFalse();
    }

    /** One that ends does not speak for the other. */
    @Test
    void aPicturesTypeIsChangingUntilTheLastThatChangesItHasEnded() {
        assertThat(known.typeChange(picture)).isZero();
        known.changingType(picture, true);
        known.changingType(picture, true);

        known.changingType(picture, false);
        assertThat(known.typeChange(picture)).isEqualTo(-1);

        known.changingType(picture, false);
        long changed = known.typeChange(picture);
        assertThat(changed).isPositive();
        known.changingType(picture, true);
        known.changingType(picture, false);
        assertThat(known.typeChange(picture)).as("changed again").isGreaterThan(changed);
        assertThat(known.typeChange(UUID.randomUUID())).as("another").isZero();
    }

    /** Else each campaign ever opened would keep its pictures' types until the server stops. */
    @Test
    void onlySoManyAreKept_thoseAskedAboutLast() {
        when(images.kindOf(any(), any())).thenReturn(Optional.of(new PictureKind("image/png", ImageType.TOKEN)));
        UUID longAgo = UUID.randomUUID();
        known.has(campaign, longAgo);
        known.has(campaign, picture);
        for (int i = 0; i < KnownPictures.MAX_KEPT - 1; i++) {
            known.has(UUID.randomUUID(), UUID.randomUUID());
            known.has(campaign, picture);
        }

        known.has(campaign, longAgo);

        verify(images, times(1)).kindOf(picture, campaign);
        verify(images, times(2)).kindOf(longAgo, campaign);
    }
}
