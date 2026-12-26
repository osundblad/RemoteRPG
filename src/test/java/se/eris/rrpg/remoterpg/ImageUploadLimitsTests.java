package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;


/** What the campaign's pictures and the image library refuse, and why. */
@ApplicationTest
class ImageUploadLimitsTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;
    @Autowired
    ImageService images;
    @Autowired
    LibraryService library;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Pictures", "GM"), null);
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null), null).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
    }

    private static MockMultipartFile file(String name, String content) {
        return new MockMultipartFile("file", name, "image/png", content.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void aCampaignPictureMustBeAPicture() {
        refused(() -> images.store(gm, sessionId, file("empty.png", ""), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "Empty file");
        refused(() -> images.store(player, sessionId, file("orc.png", "<svg/>"), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "Only PNG, JPEG, GIF and WebP images are supported");
    }

    @Test
    void aCampaignPictureIsRenamedToOneOf1To100Characters() {
        UUID orc = images.store(gm, sessionId, TestImages.png("Orc.png"), ImageType.TOKEN);

        refused(() -> images.rename(sessionId, orc, "   "), HttpStatus.BAD_REQUEST, "The image name cannot be empty");
        refused(() -> images.rename(sessionId, orc, "x".repeat(101)), HttpStatus.BAD_REQUEST, "The image name is too long");
        assertThat(images.rename(sessionId, orc, "  Big orc ").name()).isEqualTo("Big orc");
        assertThat(images.rename(sessionId, orc, "\u2003Big orc\u0001").name()).isEqualTo("Big orc");
        refused(() -> images.rename(sessionId, orc, "\u0001\u00A0"), HttpStatus.BAD_REQUEST,
                "The image name cannot be empty");
    }

    @Test
    void aPictureIsNamedWithoutNul_whichTheDatabaseCannotStore() {
        UUID orc = images.store(gm, sessionId, TestImages.png("Or\u0000c.png"), ImageType.TOKEN);
        assertThat(images.list(sessionId)).extracting(ImageDto::name).containsExactly("Orc");

        assertThat(images.rename(sessionId, orc, "Big\u0000 orc").name()).isEqualTo("Big orc");
        assertThat(images.list(sessionId)).extracting(ImageDto::name).containsExactly("Big orc");

        UUID lion = library.upload(TestImages.png("lion.png"), "Li\u0000on", List.of(), null).image().id();
        assertThat(library.rename(lion, "Big\u0000 lion").name()).isEqualTo("Big lion");
        assertThat(library.rename(lion, "a".repeat(99) + "\uD83D\uDE00b").name()).isEqualTo("a".repeat(99));
    }

    @Test
    void aPicturesKindIsToldToWhoeverMaySeeIt_andToTheAdminPage() {
        UUID orc = images.store(gm, sessionId, TestImages.png("Orc.png"), ImageType.TOKEN);

        assertThat(images.contentType(player, sessionId, orc)).isEqualTo("image/png");
        assertThat(images.contentTypeForAdmin(sessionId, orc)).isEqualTo("image/png");
        refused(() -> images.contentTypeForAdmin(sessionId, UUID.randomUUID()), HttpStatus.NOT_FOUND, "Image not found");
    }

    @Test
    void aLibraryPictureMustBeThere_andHaveAName() {
        refused(() -> library.upload(file("empty.png", ""), null, List.of(), null), HttpStatus.BAD_REQUEST, "Empty file");
        refused(() -> library.contentType(UUID.randomUUID(), true), HttpStatus.NOT_FOUND, "Image not found");
        UUID lion = library.upload(TestImages.png("lion.png"), null, List.of(), null).image().id();
        assertThat(library.upload(TestImages.png("tiger.png"), " \u00A0\u0001\u0085", List.of(), null).image()
                .name()).isEqualTo("tiger");

        refused(() -> library.rename(lion, "  "), HttpStatus.BAD_REQUEST, "A name is needed");
        assertThat(library.rename(lion, "x".repeat(150)).name()).hasSize(100);
    }

    @Test
    void twoLibraryLabelsNeverShareAName_whateverTheirCase() {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        library.createLabel("Beasts " + tag);
        LibraryLabelDto people = library.createLabel("People " + tag);

        refused(() -> library.createLabel("BEASTS " + tag), HttpStatus.CONFLICT, "There is already a label called");
        refused(() -> library.renameLabel(people.id(), "beasts " + tag), HttpStatus.CONFLICT,
                "There is already a label called");
        assertThat(library.renameLabel(people.id(), "PEOPLE " + tag).name()).isEqualTo("PEOPLE " + tag);
    }
}
