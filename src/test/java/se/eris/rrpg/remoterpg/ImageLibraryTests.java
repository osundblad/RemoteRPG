package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.LibraryImage;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.ImageImportResult;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Importing a ZIP file of images, with its folders, into a campaign's image library. */
@ApplicationTest
class ImageLibraryTests {

    private static final byte[] PNG = TestImages.pngOfSize(1, 1);
    private static final byte[] JPEG = TestImages.unmeasured();

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;
    @Autowired
    ImageService images;
    @Autowired
    ArchiveService archives;
    @Autowired
    LibraryImageRepository libraryImages;
    @Autowired
    LibraryService library;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Library", "Morgan"), null);
        gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        sessionId = info.sessionId();
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null), null).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
    }

    @Test
    void playersMayUploadImagesOfUpTo10Mb_theGmLarger() {
        byte[] large = TestImages.pngOfLength((int) ImageService.MAX_PLAYER_UPLOAD_BYTES + 1, 1);
        byte[] limit = TestImages.pngOfLength((int) ImageService.MAX_PLAYER_UPLOAD_BYTES, 1);

        refused(() -> images.store(player, sessionId, upload(large), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "A picture can be at most 10 MB");
        assertThat(images.store(player, sessionId, upload(limit), ImageType.TOKEN)).isNotNull();
        assertThat(images.store(gm, sessionId, upload(large), ImageType.BACKGROUND)).isNotNull();
    }

    /** Two pictures uploaded at once are counted one after the other, so only one of them fits in the last room. */
    @Test
    void picturesUploadedAtOnceDoNotBothFitInTheLastRoom() throws Exception {
        images.store(player, sessionId, upload(picture(9, 1)), ImageType.TOKEN);
        images.store(player, sessionId, upload(picture(9, 2)), ImageType.TOKEN); // 18 MB of the 25 MB: 7 MB left

        java.util.concurrent.CountDownLatch start = new java.util.concurrent.CountDownLatch(1);
        java.util.function.Function<byte[], java.util.concurrent.Callable<Boolean>> uploading = data -> () -> {
            start.await();
            try {
                images.store(player, sessionId, upload(data), ImageType.TOKEN);
                return true;
            } catch (ResponseStatusException e) {
                return false;
            }
        };
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var first = pool.submit(uploading.apply(picture(5, 3)));
            var second = pool.submit(uploading.apply(picture(5, 4)));
            start.countDown();
            assertThat(java.util.List.of(first.get(), second.get())).containsExactlyInAnyOrder(true, false);
        }
    }

    @Test
    void playersStopUploadingOnceTheCampaignsImagesAreFull_theGmDoesNot() {
        images.store(player, sessionId, upload(picture(9, 1)), ImageType.TOKEN);
        images.store(player, sessionId, upload(picture(9, 2)), ImageType.TOKEN); // 18 MB of the 25 MB
        refused(() -> images.store(player, sessionId, upload(picture(9, 3)), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "images are full");
        assertThat(images.store(gm, sessionId, upload(picture(9, 3)), ImageType.BACKGROUND)).isNotNull();
    }

    /** What a player uploads counts whole, as every picture does for the room players have. */
    @ParameterizedTest
    @ValueSource(ints = {1, 2})
    void aPlayersPictureTakesItsRoom_whetherTheCampaignHasTheFileOrNot(int which) {
        images.store(gm, sessionId, new MockMultipartFile("file", "secret.png", "image/png", picture(9, 1)),
                ImageType.BACKGROUND);
        images.store(player, sessionId, upload(picture(9, which)), ImageType.TOKEN); // 18 MB of the 25 MB

        refused(() -> images.store(player, sessionId, upload(picture(8, 3)), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "images are full");
        images.store(player, sessionId, upload(picture(6, 4)), ImageType.TOKEN);
    }

    /** Also of a picture of the GM's for tokens, under the same name: the player gets one of their own. */
    @ParameterizedTest
    @ValueSource(ints = {1, 2})
    void aPlayersPictureTakesItsRoom_whetherAGmHasItForATokenOrNot(int which) {
        UUID gms = images.store(gm, sessionId, upload(picture(9, 1)), ImageType.TOKEN);
        assertThat(images.store(player, sessionId, upload(picture(9, which)), ImageType.TOKEN)).isNotEqualTo(gms);

        refused(() -> images.store(player, sessionId, upload(picture(8, 3)), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "images are full");
        images.store(player, sessionId, upload(picture(6, 4)), ImageType.TOKEN);
    }

    /** A full campaign refuses a player's picture whether it has the same or not. */
    @Test
    void whenFull_aPictureTheCampaignHasIsRefusedAPlayerToo() {
        byte[] first = picture(9, 1);
        images.store(player, sessionId, upload(first), ImageType.TOKEN);
        images.store(player, sessionId, upload(picture(9, 2)), ImageType.TOKEN);
        images.store(player, sessionId, upload(picture(6, 3)), ImageType.TOKEN); // 24 MB of the 25 MB

        refused(() -> images.store(player, sessionId, upload(picture(2, 4)), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "images are full");
        refused(() -> images.store(player, sessionId, upload(first), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "images are full");
    }

    /** As an upload is. */
    @Test
    void whenFull_aLibraryPictureIsRefusedAPlayerWhetherTheCampaignHasACopyOrNot() {
        UUID copied = libraryImages.save(new LibraryImage("Lion", "image/png", picture(9, 1), 1, 1, null)).getId();
        UUID other = libraryImages.save(new LibraryImage("Bear", "image/png", picture(9, 2), 1, 1, null)).getId();
        UUID copy = library.copyToCampaign(gm, sessionId, copied, ImageType.TOKEN);
        images.store(gm, sessionId, upload(picture(9, 3)), ImageType.TOKEN); // 18 MB of the 25 MB

        for (UUID picture : List.of(copied, other)) {
            refused(() -> library.copyToCampaign(player, sessionId, picture, ImageType.TOKEN),
                    HttpStatus.BAD_REQUEST, "images are full");
        }
        assertThat(library.copyToCampaign(gm, sessionId, copied, ImageType.TOKEN)).isEqualTo(copy);
    }

    private static MockMultipartFile upload(byte[] data) {
        return new MockMultipartFile("file", "big.png", "image/png", data);
    }

    /** A PNG of {@code megabytes}, its bytes told apart from those of another {@code which}. */
    private static byte[] picture(int megabytes, int which) {
        return TestImages.pngOfLength(megabytes * 1024 * 1024, which);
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

    /** Folders are stored as the database can keep them: without NUL, and cut to its length between characters. */
    @Test
    void foldersAreStoredWithoutNulAndWithWholeCharacters() throws IOException {
        String emoji = "\uD83D\uDE00";
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("Mon\u0000sters/Orc.png", PNG);
        files.put("a".repeat(254) + emoji + "b/Goblin.png", JPEG);

        importLibrary(files);

        assertThat(images.list(sessionId))
                .extracting(ImageDto::name, ImageDto::folder)
                .containsExactlyInAnyOrder(tuple("Orc", "Monsters"), tuple("Goblin", "a".repeat(254)));
    }

    /** Names are stored as the database can keep them: without NUL, and cut to its length between characters. */
    @Test
    void namesAreStoredWithoutNulAndWithWholeCharacters() throws IOException {
        String emoji = "\uD83D\uDE00";
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("Monsters/Or\u0000c.png", PNG);
        files.put("a".repeat(99) + emoji + "b.png", JPEG);

        importLibrary(files);

        assertThat(images.list(sessionId))
                .extracting(ImageDto::name)
                .containsExactlyInAnyOrder("Orc", "a".repeat(99));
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

    /** Wider or higher than ImageService.MAX_SIDE: refused on upload, skipped in an archive. */
    @Test
    void picturesLargerThanTheServerDecodesAreRefused() throws IOException {
        byte[] vast = TestImages.pngOfSize(ImageService.MAX_SIDE + 1, 100);
        byte[] fits = TestImages.pngOfSize(ImageService.MAX_SIDE, ImageService.MAX_SIDE);

        refused(() -> images.store(gm, sessionId, new MockMultipartFile("file", "vast.png", "image/png",
                vast), ImageType.BACKGROUND), HttpStatus.BAD_REQUEST, "at most " + ImageService.MAX_SIDE);
        assertThat(images.store(gm, sessionId, new MockMultipartFile("file", "fits.png", "image/png", fits),
                ImageType.BACKGROUND)).isNotNull();

        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("Vast.png", vast);
        files.put("Goblin.png", PNG);
        ImageImportResult result = importLibrary(files);
        assertThat(result.images()).extracting(ImageDto::name).containsExactly("Goblin");
        assertThat(result.skipped()).isEqualTo(1);
    }

    /** A GIF is as large as its screen, however small its frame; browsers draw all of it. */
    @Test
    void gifsLargerThanABrowserDrawsInTimeAreRefused() throws IOException {
        byte[] vast = TestImages.gifOfSize(ImageService.MAX_ANIMATED_SIDE + 1, 100);
        byte[] fits = TestImages.gifOfSize(ImageService.MAX_ANIMATED_SIDE, ImageService.MAX_ANIMATED_SIDE);

        for (ParticipantPrincipal actor : List.of(player, gm)) {
            refused(() -> images.store(actor, sessionId, upload(vast), ImageType.TOKEN), HttpStatus.BAD_REQUEST,
                    "at most " + ImageService.MAX_ANIMATED_SIDE);
        }
        assertThat(images.store(player, sessionId, upload(fits), ImageType.TOKEN)).isNotNull();

        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("Vast.gif", vast);
        files.put("Goblin.png", PNG);
        ImageImportResult result = importLibrary(files);
        assertThat(result.images()).extracting(ImageDto::name).containsExactly("Goblin");
        assertThat(result.skipped()).isEqualTo(1);
    }

    /** A phone's photo may hold a second picture: only the first is stored, uploaded or in an archive. */
    @Test
    void ofAJpegOnlyItsFirstPictureIsStored() throws IOException {
        byte[] first = TestImages.jpeg();
        UUID stored = images.store(player, sessionId, upload(TestImages.jpegWithASecond()), ImageType.TOKEN);

        assertThat(images.list(sessionId)).extracting(ImageDto::size).containsExactly((long) first.length);
        assertThat(images.store(player, sessionId, upload(first), ImageType.TOKEN)).isEqualTo(stored);

        ImageImportResult result = importLibrary(Map.of("Photo.jpg", TestImages.jpegWithASecond()));
        assertThat(result.images()).extracting(ImageDto::size).containsExactly((long) first.length);
    }

    /** Whoever sees a picture can save its file, so a text in it, such as where a photo was taken, is not stored. */
    @Test
    void whatAPicturesFileSaysBesidesThePictureIsNotStored() throws IOException {
        byte[] picture = TestImages.pngBytes("Harbor");
        byte[] text = TestImages.pngPart("tEXt", "Comment\0Where we live".getBytes(StandardCharsets.US_ASCII));
        byte[] file = ByteBuffer.allocate(picture.length + text.length).put(picture).put(text).array();

        UUID stored = images.store(player, sessionId, upload(file), ImageType.TOKEN);

        assertThat(images.list(sessionId)).extracting(ImageDto::size).containsExactly((long) picture.length);
        assertThat(images.store(player, sessionId, upload(picture), ImageType.TOKEN)).isEqualTo(stored);
        assertThat(importLibrary(Map.of("Harbor.png", file)).images())
                .extracting(ImageDto::size).containsExactly((long) picture.length);
    }

    @Test
    void anArchiveWithoutImagesIsRejected() {
        refused(() -> importLibrary(Map.of("notes.txt", "hello".getBytes())),
                HttpStatus.BAD_REQUEST, "holds no PNG, JPEG, GIF or WebP images");
        refused(() -> images.importLibrary(sessionId, new ByteArrayInputStream(PNG), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "The file is not a valid ZIP archive");
        assertThat(images.list(sessionId)).isEmpty();
    }

    @Test
    void aFileThatIsNoZipIsSaidToBeNone_ratherThanAnArchiveWithoutImages() {
        refused(() -> images.importLibrary(sessionId, new ByteArrayInputStream(PNG), ImageType.TOKEN),
                HttpStatus.BAD_REQUEST, "The file is not a valid ZIP archive");
    }

    @Test
    void theCampaignMustExist() {
        Map<String, byte[]> files = Map.of("Goblin.png", PNG);

        refused(() -> images.importLibrary(UUID.randomUUID(), zip(files), ImageType.TOKEN),
                HttpStatus.NOT_FOUND, "Session not found");
    }

    @Test
    void foldersComeAlongWhenACampaignIsExportedAndImported() throws IOException {
        importLibrary(Map.of("Monsters/Orc.png", PNG));
        ByteArrayOutputStream exported = new ByteArrayOutputStream();
        archives.export(sessionId, exported);

        SessionInfo copy = importArchive(new ByteArrayInputStream(exported.toByteArray()));

        assertThat(images.list(copy.sessionId()))
                .extracting(ImageDto::name, ImageDto::folder)
                .containsExactly(tuple("Orc", "Monsters"));
    }

    private ImageImportResult importLibrary(Map<String, byte[]> files) throws IOException {
        return images.importLibrary(sessionId, zip(files), ImageType.TOKEN);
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

    /** Imports the archive as the admin page does, with a game master called Morgan. */
    private SessionInfo importArchive(java.io.InputStream in) {
        return archives.importArchive(in, "Morgan", null);
    }
}
