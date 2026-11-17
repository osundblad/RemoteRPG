package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.ImageImportResult;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** Importing a ZIP file of images, with its folders, into a campaign's image library. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.images.player-campaign-limit=25MB")
class ImageLibraryTests {

    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0};
    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0, 0};

    @Autowired
    SessionService sessions;
    @Autowired
    ImageService images;
    @Autowired
    ArchiveService archives;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Library", "Morgan"));
        gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        sessionId = info.sessionId();
        SessionInfo joined = sessions.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
    }

    @Test
    void playersMayUploadImagesOfUpTo10Mb_theGmLarger() {
        byte[] large = new byte[(int) ImageService.MAX_PLAYER_UPLOAD_BYTES + 1];
        System.arraycopy(PNG, 0, large, 0, PNG.length);
        byte[] limit = Arrays.copyOf(large, (int) ImageService.MAX_PLAYER_UPLOAD_BYTES);

        assertThatThrownBy(() -> images.store(player, sessionId, upload(large), ImageType.TOKEN))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("up to 10 MB");
        assertThat(images.store(player, sessionId, upload(limit), ImageType.TOKEN)).isNotNull();
        assertThat(images.store(gm, sessionId, upload(large), ImageType.BACKGROUND)).isNotNull();
    }

    @Test
    void playersStopUploadingOnceTheCampaignsImagesAreFull_theGmDoesNot() {
        byte[] nineMb = new byte[9 * 1024 * 1024];
        System.arraycopy(PNG, 0, nineMb, 0, PNG.length);

        images.store(player, sessionId, upload(nineMb), ImageType.TOKEN);
        images.store(player, sessionId, upload(nineMb), ImageType.TOKEN); // 18 MB of the 25 MB
        assertThatThrownBy(() -> images.store(player, sessionId, upload(nineMb), ImageType.TOKEN))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("images are full");
        assertThat(images.store(gm, sessionId, upload(nineMb), ImageType.BACKGROUND)).isNotNull();
    }

    private static MockMultipartFile upload(byte[] data) {
        return new MockMultipartFile("file", "big.png", "image/png", data);
    }

    @Test
    void imagesAreNamedAfterTheirFilesAndKeepTheirFolders() throws IOException {
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("Tokens/", new byte[0]);
        files.put("Tokens/Monsters/Undead/Skeleton.png", PNG);
        files.put("Tokens/Monsters/Orc.jpg", JPEG);
        files.put("Hero.png", PNG);

        ImageImportResult result = importLibrary(files);

        assertThat(result.skipped()).isZero();
        assertThat(result.images())
                .extracting(ImageDto::name, ImageDto::folder, ImageDto::type, ImageDto::contentType)
                .containsExactly(
                        tuple("Skeleton", "Tokens/Monsters/Undead", ImageType.TOKEN, "image/png"),
                        tuple("Orc", "Tokens/Monsters", ImageType.TOKEN, "image/jpeg"),
                        tuple("Hero", "", ImageType.TOKEN, "image/png"));
        assertThat(images.listByType(gm, sessionId, ImageType.TOKEN)).hasSize(3);
    }

    @Test
    void filesThatAreNotImagesAreSkippedAndHiddenFilesIgnored() throws IOException {
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("Tokens/Goblin.png", PNG);
        files.put("Tokens/readme.txt", "hello".getBytes());
        files.put("Tokens/.DS_Store", new byte[]{1, 2});
        files.put("__MACOSX/Tokens/._Goblin.png", PNG);

        ImageImportResult result = importLibrary(files);

        assertThat(result.images()).extracting(ImageDto::name).containsExactly("Goblin");
        assertThat(result.skipped()).isEqualTo(1);
    }

    @Test
    void anArchiveWithoutImagesIsRejected() {
        assertThatThrownBy(() -> importLibrary(Map.of("notes.txt", "hello".getBytes())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> images.importLibrary(gm, sessionId, new ByteArrayInputStream(PNG), ImageType.TOKEN))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThat(images.list(gm, sessionId)).isEmpty();
    }

    @Test
    void playersCannotImportAndTheCampaignMustExist() {
        Map<String, byte[]> files = Map.of("Goblin.png", PNG);

        assertThatThrownBy(() -> images.importLibrary(player, sessionId, zip(files), ImageType.TOKEN))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> images.importLibrary(gm, UUID.randomUUID(), zip(files), ImageType.TOKEN))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
    }

    @Test
    void foldersComeAlongWhenACampaignIsExportedAndImported() throws IOException {
        importLibrary(Map.of("Monsters/Orc.png", PNG));
        ByteArrayOutputStream exported = new ByteArrayOutputStream();
        archives.export(gm, sessionId, exported);

        SessionInfo copy = archives.importArchive(gm, new ByteArrayInputStream(exported.toByteArray()));

        assertThat(images.list(gm, copy.sessionId()))
                .extracting(ImageDto::name, ImageDto::folder)
                .containsExactly(tuple("Orc", "Monsters"));
    }

    private ImageImportResult importLibrary(Map<String, byte[]> files) throws IOException {
        return images.importLibrary(gm, sessionId, zip(files), ImageType.TOKEN);
    }

    private static ByteArrayInputStream zip(Map<String, byte[]> files) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            for (Map.Entry<String, byte[]> file : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getKey()));
                zip.write(file.getValue());
                zip.closeEntry();
            }
        }
        return new ByteArrayInputStream(out.toByteArray());
    }
}
