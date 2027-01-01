package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.LibraryImage;
import se.eris.rrpg.remoterpg.domain.LibraryLabel;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.LibraryImageDto;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;
import se.eris.rrpg.remoterpg.dto.LibraryLabeledDto;
import se.eris.rrpg.remoterpg.dto.LibraryPage;
import se.eris.rrpg.remoterpg.dto.LibraryPartDto;
import se.eris.rrpg.remoterpg.dto.LibraryUploadedDto;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;
import se.eris.rrpg.remoterpg.repository.LibraryLabelRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LibraryPartPlan;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.LibraryTurns;
import se.eris.rrpg.remoterpg.service.LibraryTurnsProbe;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SamplePictures;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TrashTimes;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.locks.LockSupport;
import java.util.stream.IntStream;
import java.util.stream.LongStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.InstanceOfAssertFactories.LIST;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * The image library (see AccessControl.md): uploading and labeling (who may is the web layer's check, see
 * AuthorizationTests), browsing by name and labels, and using an image in a campaign, which copies it there.
 */
@ApplicationTest
class LibraryTests {

    @Autowired
    TokenCommands tokens;
    @Autowired
    LibraryService library;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;
    @Autowired
    StoredImageRepository images;
    @Autowired
    ImageDataRepository imageData;
    @Autowired
    LibraryImageRepository libraryImages;
    @Autowired
    LibraryLabelRepository libraryLabels;
    @Autowired
    SamplePictures samplePictures;

    /** A unique word, so each test finds only what it uploaded among everything else in the shared database. */
    private final String tag = "t" + UUID.randomUUID().toString().substring(0, 8);

    /** A picture unlike every other: one the library has already would not be added. */
    private static MockMultipartFile png(String filename, int width, int height) {
        try {
            BufferedImage picture = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < width; x++) {
                picture.setRGB(x, 0, ThreadLocalRandom.current().nextInt(0x1000000));
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(picture, "png", out);
            return new MockMultipartFile("file", filename, "image/png", out.toByteArray());
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private LibraryImageDto upload(String name, UUID... labels) {
        return library.upload(png(name + ".png", 4, 3), null, List.of(labels), null).image();
    }

    private LibraryLabelDto label(String name) {
        return library.createLabel(tag + " " + name);
    }

    private byte[] downloaded(List<UUID> ids, List<String> sampleKeys, boolean trashToo) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        LibraryService.write(library.download(ids, sampleKeys, trashToo),
                entry -> library.downloadData(entry, trashToo), out);
        return out.toByteArray();
    }

    /** The pictures in the archive, which begins with the file of their names and labels. */
    private static List<String> entries(byte[] zip) throws IOException {
        List<String> names = new ArrayList<>(files(zip).keySet());
        assertThat(names.removeFirst()).isEqualTo("library-labels.json");
        return names;
    }

    /** The files in the archive, in its order. */
    private static Map<String, byte[]> files(byte[] zip) throws IOException {
        Map<String, byte[]> files = new LinkedHashMap<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) {
                files.put(entry.getName(), in.readAllBytes());
                assertThat(files.get(entry.getName())).isNotEmpty();
            }
        }
        return files;
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    @Nested
    class Uploading {

        @Test
        void namesThePictureAfterItsFile_unlessNamed_andMeasuresIt() {
            LibraryImageDto lion = library.upload(png(tag + " lion.png", 40, 30), null, List.of(), null).image();
            LibraryImageDto named = library.upload(png("x.png", 4, 3), "  Stone lion  ", List.of(), null).image();

            assertThat(lion.name()).isEqualTo(tag + " lion");
            assertThat(lion.contentType()).isEqualTo("image/png");
            assertThat(lion.width()).isEqualTo(40);
            assertThat(lion.height()).isEqualTo(30);
            assertThat(named.name()).isEqualTo("Stone lion");
        }

        @Test
        void takesOnlyPictures_ofUpToTheSizeLimit() {
            MockMultipartFile text = new MockMultipartFile("file", "a.png", "image/png", "not a picture".getBytes());
            // Over the 1 MB the tests configure (see ApplicationTest); the size is checked before the contents.
            MockMultipartFile big = new MockMultipartFile("file", "big.png", "image/png", new byte[1024 * 1024 + 1]);

            refused(() -> library.upload(text, null, List.of(), null), HttpStatus.BAD_REQUEST, "Only PNG, JPEG");
            refused(() -> library.upload(big, null, List.of(), null), HttpStatus.BAD_REQUEST,
                    "A picture can be at most 1 MB");
        }

        @Test
        void keepsOnlyTheFirstPictureOfAJpeg() {
            LibraryImageDto photo = library.upload(new MockMultipartFile("file", tag + ".jpg", "image/jpeg",
                    TestImages.jpegWithASecond()), null, List.of(), null).image();

            assertThat(libraryImages.findById(photo.id()).orElseThrow().getData()).isEqualTo(TestImages.jpeg());
        }

        @Test
        void refusesAPictureLargerThanTheServerDecodes() {
            MockMultipartFile vast = new MockMultipartFile("file", "vast.png", "image/png",
                    TestImages.pngOfSize(ImageService.MAX_SIDE + 1, ImageService.MAX_SIDE + 1));

            assertThatThrownBy(() -> library.upload(vast, null, List.of(), null))
                    .hasMessageContaining("at most " + ImageService.MAX_SIDE);
        }

        @Test
        void carriesTheLabelsGiven_andRejectsAnUnknownOne() {
            LibraryLabelDto statue = label("statue");

            assertThat(upload(tag + " lion", statue.id()).labels())
                    .extracting(LibraryImageDto.Label::name).containsExactly(statue.name());
            assertThatThrownBy(() -> upload(tag + " x", UUID.randomUUID()))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }

        @Test
        void renamesAndDeletes_intoTheTrash() {
            LibraryLabelDto statue = label("statue");
            LibraryImageDto lion = upload(tag + " lion", statue.id());

            assertThat(library.rename(lion.id(), tag + " big lion")).satisfies(renamed -> {
                assertThat(renamed.name()).isEqualTo(tag + " big lion");
                assertThat(renamed.labels()).extracting(LibraryImageDto.Label::id).containsExactly(statue.id());
            });
            refused(() -> library.rename(lion.id(), " "), HttpStatus.BAD_REQUEST, "A name is needed");
            library.delete(lion.id());
            refused(() -> library.rename(lion.id(), tag), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> library.rename(UUID.randomUUID(), tag), HttpStatus.NOT_FOUND, "Image not found");
            assertThat(library.search(tag, List.of(), 0).images()).isEmpty();
            assertThat(library.search(tag, List.of(), false, true, 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.trashedAt()).isNotNull());
        }
    }

    /** A picture the library has is not added again; what comes with it are labels. */
    @Nested
    class UploadingOneItHas {

        @Test
        void putsTheLabelsItLacksOnTheOneThere_whichKeepsItsName() {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto statue = label("statue");
            MockMultipartFile file = png("a.png", 4, 3);
            LibraryUploadedDto first = library.upload(file, tag + " lion", List.of(lion.id()), null);

            LibraryUploadedDto again = library.upload(file, tag + " other", List.of(lion.id(), statue.id()), null);

            assertThat(first.added()).isTrue();
            assertThat(first.labelsPut()).containsExactly(lion.id());
            assertThat(first.addedMsAgo()).isNull();
            assertThat(again.addedMsAgo()).as("just now").isBetween(0L, 60_000L);
            assertThat(again.added()).isFalse();
            assertThat(again.sample()).isNull();
            assertThat(again.labelsPut()).as("those it lacked").containsExactly(statue.id());
            assertThat(again.image()).satisfies(i -> {
                assertThat(i.id()).isEqualTo(first.image().id());
                assertThat(i.name()).isEqualTo(tag + " lion");
                assertThat(i.labels()).extracting(LibraryImageDto.Label::id)
                        .containsExactlyInAnyOrder(lion.id(), statue.id());
            });
            assertThat(library.search(tag, List.of(), 0).images()).hasSize(1);
        }

        @Test
        void addsItAgain_whenTheOneThereIsInTheTrash() {
            MockMultipartFile file = png("a.png", 4, 3);
            LibraryUploadedDto first = library.upload(file, tag, List.of(), null);
            library.trash(List.of(first.image().id()));

            assertThat(library.upload(file, tag, List.of(), null).added()).isTrue();
        }

        @Test
        void refusesAnUnknownLabel_andPutsNoneOn() {
            LibraryLabelDto lion = label("lion");
            MockMultipartFile file = png("a.png", 4, 3);
            LibraryImageDto there = library.upload(file, tag, List.of(), null).image();

            refused(() -> library.upload(file, tag, List.of(lion.id(), UUID.randomUUID()), null),
                    HttpStatus.NOT_FOUND, "Label not found");

            assertThat(library.search(tag, List.of(), 0).images()).singleElement().satisfies(i -> {
                assertThat(i.id()).isEqualTo(there.id());
                assertThat(i.labels()).isEmpty();
            });
        }

        @Test
        void knowsEverySample_byItsFile_andLabelsIt() {
            LibraryLabelDto label = label("sample");

            for (SamplePictureDto sample : library.samples()) {
                MockMultipartFile file = new MockMultipartFile("file", "x.webp", "image/webp",
                        samplePictures.data(sample.key()));
                LibraryUploadedDto done = library.upload(file, tag, List.of(label.id()), null);

                assertThat(done.added()).as(sample.key()).isFalse();
                assertThat(done.image()).isNull();
                assertThat(done.sample().key()).isEqualTo(sample.key());
                assertThat(done.sample().labels()).extracting(LibraryImageDto.Label::id).contains(label.id());
                assertThat(done.labelsPut()).containsExactly(label.id());
                assertThat(library.upload(file, tag, List.of(label.id()), null).labelsPut()).isEmpty();
            }
            assertThat(library.search(tag, List.of(), 0).images()).isEmpty();
        }
    }

    /** What the archives say of the pictures in them, and the whole library as archives. */
    @Nested
    class TakingItElsewhere {

        @Test
        void anArchiveTellsThePicturesNamesAndLabels() throws IOException {
            LibraryLabelDto b = label("b \"\u00e5\"");
            LibraryLabelDto a = label("a");
            LibraryImageDto guard = library.upload(png("x.png", 4, 3), tag + " king's guard",
                    List.of(b.id(), a.id()), null).image();
            LibraryImageDto plain = upload(tag + " plain");
            library.changeLabels(List.of(), List.of("ghoul"), List.of(a.id()), List.of());

            byte[] zip = downloaded(List.of(guard.id(), plain.id()), List.of("ghoul"), false);

            assertThat((long) zip.length).isEqualTo(library.download(List.of(guard.id(), plain.id()),
                    List.of("ghoul"), false).size());
            JsonNode said = new ObjectMapper().readTree(files(zip).get("library-labels.json"));
            assertThat(said.get("format").asString()).isEqualTo("remoterpg-library-1");
            assertThat(said.get("pictures").size()).isEqualTo(3);
            assertThat(said.get("pictures").get(0)).isEqualTo(new ObjectMapper().valueToTree(Map.of(
                    "file", tag + " king_s guard.png", "name", tag + " king's guard",
                    "labels", List.of(a.name(), b.name()))));
            assertThat(said.get("pictures").get(1).get("labels").size()).isZero();
            assertThat(said.get("pictures").get(2).get("name").asString()).isEqualTo("Ghoul");
            assertThat(said.get("pictures").get(2).get("labels").toString()).contains(a.name());
        }

        @Test
        void theWholeLibraryIsArchives_eachWithinTheLimits_withEveryPictureOnce() {
            List<UUID> mine = new ArrayList<>();
            for (int i = 0; i <= LibraryService.MAX_DOWNLOAD; i++) {
                mine.add(upload(tag + " " + i).id());
            }
            UUID trashed = upload(tag + " trashed").id();
            library.trash(List.of(trashed));
            LibraryLabelDto label = label("sample");
            library.changeLabels(List.of(), List.of("cow"), List.of(label.id()), List.of());

            List<LibraryPartDto> parts = library.parts();

            assertThat(parts).hasSizeGreaterThan(1).allSatisfy(p -> {
                assertThat(p.ids().size() + p.samples().size()).isBetween(1, LibraryService.MAX_DOWNLOAD);
                assertThat(p.size()).isPositive();
            });
            List<UUID> all = parts.stream().flatMap(p -> p.ids().stream()).toList();
            assertThat(all).doesNotHaveDuplicates().containsSubsequence(mine).doesNotContain(trashed);
            assertThat(parts.stream().flatMap(p -> p.samples().stream()).toList()).doesNotHaveDuplicates()
                    .contains("cow");
        }

        /** Not saved: only their sizes count, which the plan reads without the pictures. */
        @Test
        void anArchiveOfTheWholeLibraryIsNotTooLarge_unlessOnePictureIs() {
            long half = LibraryPartPlan.MAX_BYTES / 2;
            LibraryPartPlan plan = new LibraryPartPlan(LibraryService.MAX_DOWNLOAD);
            List<UUID> ids = IntStream.range(0, 4).mapToObj(i -> UUID.randomUUID()).toList();
            plan.addPicture(ids.get(0), half);
            plan.addPicture(ids.get(1), half);
            plan.addPicture(ids.get(2), LibraryPartPlan.MAX_BYTES + 1);
            plan.addPicture(ids.get(3), 1);
            plan.addSample("cow", 2);

            assertThat(plan.parts()).containsExactly(
                    new LibraryPartDto(ids.subList(0, 2), List.of(), 2 * half),
                    new LibraryPartDto(ids.subList(2, 3), List.of(), LibraryPartPlan.MAX_BYTES + 1),
                    new LibraryPartDto(ids.subList(3, 4), List.of("cow"), 3));
            assertThat(new LibraryPartPlan(LibraryService.MAX_DOWNLOAD).parts()).isEmpty();
        }
    }

    @Nested
    class SeveralAtOnce {

        @Test
        void putsLabelsOnAndTakesThemOff_everyPicture_inOneChange() {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto statue = label("statue");
            LibraryLabelDto stone = label("stone");
            LibraryImageDto a = upload(tag + " a", lion.id());
            LibraryImageDto b = upload(tag + " b", stone.id());

            List<LibraryImageDto> changed = library.changeLabels(List.of(b.id(), a.id(), b.id()), List.of(),
                    List.of(statue.id(), lion.id()), List.of(stone.id())).images();

            assertThat(changed).extracting(LibraryImageDto::id).containsExactly(b.id(), a.id());
            assertThat(changed).allSatisfy(i -> assertThat(i.labels()).extracting(LibraryImageDto.Label::id)
                    .containsExactlyInAnyOrder(lion.id(), statue.id()));
            assertThat(library.labels()).filteredOn(l -> l.id().equals(stone.id()))
                    .extracting(LibraryLabelDto::count).containsExactly(0L);
        }

        @Test
        void refusesAnUnknownPictureOrLabel_aLabelBothWays_andTooMany() {
            LibraryLabelDto lion = label("lion");
            LibraryImageDto a = upload(tag + " a");

            refused(() -> library.changeLabels(List.of(a.id(), UUID.randomUUID()), List.of(), List.of(lion.id()),
                            List.of()),
                    HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> library.changeLabels(List.of(a.id()), List.of(), List.of(UUID.randomUUID()), List.of()),
                    HttpStatus.NOT_FOUND, "Label not found");
            refused(() -> library.changeLabels(List.of(a.id()), List.of(), List.of(lion.id()), List.of(lion.id())),
                    HttpStatus.BAD_REQUEST, "both");
            refused(() -> library.changeLabels(List.of(), List.of(), List.of(lion.id()), List.of()),
                    HttpStatus.BAD_REQUEST, "Choose 1 to");
            List<UUID> tooMany = IntStream.rangeClosed(0, LibraryService.MAX_BATCH).mapToObj(i -> UUID.randomUUID())
                    .toList();
            refused(() -> library.trash(tooMany), HttpStatus.BAD_REQUEST, "Choose 1 to " + LibraryService.MAX_BATCH);
            assertThat(library.search(tag, List.of(), 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.labels()).isEmpty());
        }

        @Test
        void areDownloadedAsOneArchive_withNamesMadeUnique() throws IOException {
            LibraryImageDto first = upload(tag + " goblin");
            LibraryImageDto second = upload(tag + " Goblin");
            LibraryImageDto odd = library.upload(png("x.png", 2, 2), "a/b: c", List.of(), null).image();

            assertThat(entries(downloaded(List.of(first.id(), second.id(), odd.id()), false))).containsExactly(
                    tag + " goblin.png", tag + " Goblin (2).png", "a_b_ c.png");
        }

        @Test
        void downloadsAtMostTheLimit_andNoPictureInTheTrash_unlessAllowed() throws IOException {
            LibraryImageDto lion = upload(tag + " lion");
            library.trash(List.of(lion.id()));
            List<UUID> tooMany = IntStream.rangeClosed(0, LibraryService.MAX_DOWNLOAD)
                    .mapToObj(i -> UUID.randomUUID()).toList();

            refused(() -> library.download(List.of(lion.id()), List.of(), false), HttpStatus.NOT_FOUND,
                    "Image not found");
            refused(() -> library.download(tooMany, List.of(), true), HttpStatus.BAD_REQUEST,
                    "Download 1 to " + LibraryService.MAX_DOWNLOAD);
            assertThat(entries(downloaded(List.of(lion.id()), true))).containsExactly(tag + " lion.png");
        }

        @Test
        void stops_whenAPictureGoesToTheTrashAfterTheDownloadWasPlanned() {
            LibraryImageDto lion = upload(tag + " lion");
            LibraryService.Download planned = library.download(List.of(lion.id()), List.of(), false);
            library.trash(List.of(lion.id()));

            refused(() -> LibraryService.write(planned, entry -> library.downloadData(entry, false),
                    new ByteArrayOutputStream()), HttpStatus.NOT_FOUND, "Image not found");
        }

        @Test
        void knowsTheArchivesSize_toTheByte_beforeItIsWritten() throws IOException {
            LibraryImageDto first = upload(tag + " goblin");
            LibraryImageDto second = upload(tag + " Goblin");
            LibraryImageDto odd = upload("a/b\u00e5 c");
            List<UUID> ids = List.of(first.id(), second.id(), odd.id());

            assertThat((long) downloaded(ids, false).length).isEqualTo(library.download(ids, List.of(), false).size());
        }

        @Test
        void stops_whenAPictureIsNoLongerOfThePlannedSize() {
            LibraryImageDto lion = upload(tag + " lion");
            LibraryService.Download planned = library.download(List.of(lion.id()), List.of(), false);

            assertThatThrownBy(() -> LibraryService.write(planned, entry -> new byte[1],
                    new ByteArrayOutputStream()))
                    .isInstanceOf(IOException.class).hasMessage("A picture changed while it was downloaded");
        }

        @Test
        void knowsEachPicturesSize_withoutReadingIt() {
            LibraryImageDto lion = upload(tag + " lion");

            assertThat(libraryImages.sizes(List.of(lion.id()))).singleElement()
                    .satisfies(s -> assertThat(s.getSize())
                            .isEqualTo((long) library.image(lion.id(), false).getData().length));
        }

        private byte[] downloaded(List<UUID> ids, boolean trashToo) throws IOException {
            return LibraryTests.this.downloaded(ids, List.of(), trashToo);
        }
    }

    /** The samples come with the app; the library's labels are put on them, and the archive takes them too. */
    @Nested
    class TheSamples {

        private List<String> labelsOf(String key) {
            return library.samples().stream().filter(s -> s.key().equals(key)).findFirst().orElseThrow().labels()
                    .stream().map(LibraryImageDto.Label::name).filter(l -> l.startsWith(tag)).toList();
        }

        private long count(LibraryLabelDto label) {
            return library.labels().stream().filter(l -> l.id().equals(label.id())).findFirst().orElseThrow().count();
        }

        @Test
        void areLabeledTogetherWithTheLibrarysPictures_andCounted() {
            LibraryLabelDto undead = label("undead");
            LibraryLabelDto bones = label("bones");
            LibraryImageDto lich = upload(tag + " lich", bones.id());

            LibraryLabeledDto changed = library.changeLabels(List.of(lich.id()), List.of("zombie", "ghoul", "zombie"),
                    List.of(undead.id()), List.of(bones.id()));

            assertThat(changed.images()).singleElement().satisfies(i -> assertThat(i.labels())
                    .extracting(LibraryImageDto.Label::id).containsExactly(undead.id()));
            assertThat(changed.samples()).extracting(SamplePictureDto::key).containsExactly("zombie", "ghoul");
            assertThat(changed.samples()).allSatisfy(s -> assertThat(s.labels())
                    .extracting(LibraryImageDto.Label::id).contains(undead.id()));
            assertThat(labelsOf("zombie")).containsExactly(undead.name());
            assertThat(labelsOf("skeleton")).isEmpty();
            assertThat(count(undead)).isEqualTo(3);

            // Once more changes nothing; taking it off one leaves it on the other
            library.changeLabels(List.of(), List.of("zombie", "ghoul"), List.of(undead.id()), List.of());
            assertThat(count(undead)).isEqualTo(3);
            library.changeLabels(List.of(), List.of("zombie"), List.of(), List.of(undead.id()));
            assertThat(labelsOf("zombie")).isEmpty();
            assertThat(labelsOf("ghoul")).containsExactly(undead.name());
        }

        @Test
        void keepTheirLabels_whenItIsRenamedOrUnusedOnesAreDeleted_andLoseADeletedOne() {
            LibraryLabelDto cattle = label("cattle");
            library.changeLabels(List.of(), List.of("cow"), List.of(cattle.id()), List.of());

            assertThat(library.renameLabel(cattle.id(), tag + " cows").count()).isEqualTo(1);
            library.deleteUnusedLabels();
            assertThat(labelsOf("cow")).containsExactly(tag + " cows");

            library.deleteLabel(cattle.id());
            assertThat(labelsOf("cow")).isEmpty();
        }

        @Test
        void anUnknownOneIsRefused_andNothingIsChanged() {
            LibraryLabelDto lion = label("lion");
            LibraryImageDto a = upload(tag + " a");

            refused(() -> library.changeLabels(List.of(a.id()), List.of("cow", "no,such"), List.of(lion.id()),
                    List.of()), HttpStatus.NOT_FOUND, "No sample picture called");
            refused(() -> library.download(List.of(), List.of("no-such"), false), HttpStatus.NOT_FOUND,
                    "No sample picture called");
            refused(() -> library.download(List.of(), List.of(), false), HttpStatus.BAD_REQUEST, "Download 1 to");
            assertThat(count(lion)).isZero();
        }

        @Test
        void areInTheArchive_afterTheLibrarysPictures_whoseSizeIsKnownBefore() throws IOException {
            LibraryImageDto wizard = upload("Wizard");
            LibraryImageDto lion = upload(tag + " lion");

            byte[] zip = downloaded(List.of(wizard.id(), lion.id()), List.of("wizard", "cow"), false);

            assertThat(entries(zip)).containsExactly("Wizard.png", tag + " lion.png", "Wizard.webp", "Cow.webp");
            assertThat((long) zip.length).isEqualTo(library.download(List.of(wizard.id(), lion.id()),
                    List.of("wizard", "cow"), false).size());
            assertThat(entries(downloaded(List.of(), List.of("cow"), false))).containsExactly("Cow.webp");
        }

        @Test
        void countInTheLimitOfADownload() {
            LibraryImageDto lion = upload(tag + " lion");
            List<String> tooMany = IntStream.range(0, LibraryService.MAX_DOWNLOAD).mapToObj(i -> "s" + i).toList();

            refused(() -> library.download(List.of(lion.id()), tooMany, false), HttpStatus.BAD_REQUEST,
                    "Download 1 to " + LibraryService.MAX_DOWNLOAD);
        }
    }

    @Nested
    class TheTrash {

        @Test
        void hidesPictures_fromSearches_counts_andCampaigns_untilRestored() {
            LibraryLabelDto lion = label("lion");
            LibraryImageDto a = upload(tag + " a", lion.id());
            LibraryImageDto b = upload(tag + " b", lion.id());

            assertThat(library.trash(List.of(a.id(), b.id()))).isEqualTo(2);

            assertThat(library.search(tag, List.of(), 0).images()).isEmpty();
            assertThat(library.labels()).filteredOn(l -> l.id().equals(lion.id()))
                    .extracting(LibraryLabelDto::count).containsExactly(0L);
            refused(() -> library.image(a.id(), false), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> library.contentType(a.id(), false), HttpStatus.NOT_FOUND, "Image not found");
            assertThat(library.contentType(a.id(), true)).isEqualTo("image/png");
            refused(() -> library.addLabel(a.id(), lion.id()), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> library.trash(List.of(a.id())), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> library.changeLabels(List.of(a.id()), List.of(), List.of(lion.id()), List.of()),
                    HttpStatus.NOT_FOUND, "Image not found");

            assertThat(library.restore(List.of(b.id()))).singleElement()
                    .satisfies(i -> assertThat(i.trashedAt()).isNull())
                    .satisfies(i -> assertThat(i.labels()).extracting(LibraryImageDto.Label::id)
                            .containsExactly(lion.id()));
            assertThat(library.search(tag, List.of(lion.id()), 0).images()).extracting(LibraryImageDto::id)
                    .containsExactly(b.id());
            refused(() -> library.restore(List.of(b.id())), HttpStatus.NOT_FOUND, "not in the trash");
        }

        @Test
        void takesAllOrNone() {
            LibraryImageDto a = upload(tag + " a");
            LibraryImageDto b = upload(tag + " b");
            library.trash(List.of(a.id()));

            refused(() -> library.trash(List.of(b.id(), a.id())), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> library.restore(List.of(a.id(), b.id())), HttpStatus.NOT_FOUND, "not in the trash");

            assertThat(library.search(tag, List.of(), 0).images()).extracting(LibraryImageDto::id)
                    .containsExactly(b.id());
            assertThat(library.search(tag, List.of(), false, true, 0).images()).extracting(LibraryImageDto::id)
                    .containsExactly(a.id());
        }

        @Test
        void listsTheLastDeletedFirst() {
            LibraryImageDto a = upload(tag + " a");
            LibraryImageDto b = upload(tag + " b");
            library.trash(List.of(b.id()));
            library.trash(List.of(a.id()));

            assertThat(library.search(tag, List.of(), false, true, 0).images()).extracting(LibraryImageDto::id)
                    .containsExactly(a.id(), b.id());
        }

        @Test
        void keepsTheLabelsOfItsPictures_whenUnusedLabelsAreDeleted() {
            LibraryLabelDto lion = label("lion");
            LibraryImageDto a = upload(tag + " a", lion.id());
            library.trash(List.of(a.id()));

            library.deleteUnusedLabels();

            assertThat(library.labels()).extracting(LibraryLabelDto::id).contains(lion.id());
        }

        @Test
        void deletesForGood_onlyPicturesInIt() {
            LibraryImageDto a = upload(tag + " a");
            LibraryImageDto b = upload(tag + " b");
            library.trash(List.of(a.id()));

            refused(() -> library.deleteForGood(List.of(a.id(), b.id())), HttpStatus.CONFLICT,
                    "Only pictures in the trash");
            assertThat(library.deleteForGood(List.of(a.id()))).isEqualTo(1);

            assertThat(library.search(tag, List.of(), false, true, 0).images()).isEmpty();
            assertThat(library.search(tag, List.of(), 0).images()).extracting(LibraryImageDto::id)
                    .containsExactly(b.id());
        }

        @Test
        void isEmptied_ofPicturesInItLongerThanTheirTime_withTheirLabels() {
            LibraryLabelDto only = label("only old");
            LibraryImageDto old = upload(tag + " old", only.id());
            LibraryImageDto recent = upload(tag + " recent");
            library.trash(List.of(old.id(), recent.id()));
            LibraryImage stored = libraryImages.findById(old.id()).orElseThrow();
            stored.setTrashedAt(Instant.now().minus(TrashTimes.LIBRARY).minusSeconds(60));
            libraryImages.save(stored);

            assertThat(library.emptyTrash()).isGreaterThanOrEqualTo(1);

            assertThat(library.search(tag, List.of(), false, true, 0).images()).extracting(LibraryImageDto::id)
                    .containsExactly(recent.id());
            assertThat(libraryImages.findById(old.id())).isEmpty();
            library.deleteUnusedLabels();
            assertThat(library.labels()).extracting(LibraryLabelDto::id).doesNotContain(only.id());
        }
    }

    /** Two who change the library at once: the second waits until the first is done, and finds what it left. */
    @Nested
    class ChangingItAtTheSameTime {

        @Autowired
        PlatformTransactionManager transactions;
        @Autowired
        LibraryTurns turns;
        @Autowired
        JdbcTemplate jdbc;
        @Autowired
        AppUserRepository users;

        /** What {@code second} answers when it starts before {@code first} is saved. */
        private <T> T whileUnderWay(Runnable first, Callable<T> second) throws Exception {
            CountDownLatch changed = new CountDownLatch(1);
            CountDownLatch save = new CountDownLatch(1);
            try (ExecutorService both = Executors.newFixedThreadPool(2)) {
                Future<?> one = both.submit(() -> new TransactionTemplate(transactions).executeWithoutResult(t -> {
                    first.run();
                    changed.countDown();
                    try {
                        assertThat(save.await(30, TimeUnit.SECONDS)).isTrue();
                    } catch (InterruptedException e) {
                        throw new IllegalStateException(e);
                    }
                }));
                Future<T> other;
                try {
                    assertThat(changed.await(30, TimeUnit.SECONDS)).isTrue();
                    Future<T> submitted = both.submit(second);
                    other = submitted;
                    Waits.until("the second to wait, or to be done", Duration.ofSeconds(20),
                            () -> waits() || submitted.isDone());
                    assertThat(other.isDone()).as("the second is done before the first is saved").isFalse();
                } finally {
                    save.countDown();
                }
                one.get(30, TimeUnit.SECONDS);
                return other.get(30, TimeUnit.SECONDS);
            }
        }

        /** Whether somebody waits for their turn. */
        private boolean waits() {
            return LibraryTurnsProbe.waiting(turns) > 0;
        }

        /** More than the pool has connections (20), so that one kept by each who waits would leave none. */
        @Test
        void manyWhoWait_leaveTheOthersTheirConnections() throws Exception {
            LibraryLabelDto lion = label("lion");
            UUID image = upload(tag).id();
            int many = 25;
            try (ExecutorService all = Executors.newVirtualThreadPerTaskExecutor()) {
                List<Future<LibraryImageDto>> waiting = new ArrayList<>();
                new TransactionTemplate(transactions).executeWithoutResult(t -> {
                    LibraryTurnsProbe.take(turns);
                    for (int i = 0; i < many; i++) {
                        waiting.add(all.submit(() -> library.addLabel(image, lion.id())));
                    }
                    Waits.until("all of them to wait", () -> LibraryTurnsProbe.waiting(turns) == many);
                    assertThat(all.submit(() -> library.search(tag, List.of(), 0).images()))
                            .succeedsWithin(Duration.ofSeconds(2)).asInstanceOf(LIST).hasSize(1);
                });
                for (Future<LibraryImageDto> one : waiting) {
                    assertThat(one.get(20, TimeUnit.SECONDS).labels()).hasSize(1);
                }
            }
        }

        /** The others who change the library wait for whoever deletes. */
        @Test
        void aPictureACampaignIsCopying_isWaitedForOnlyShortly() throws Exception {
            UUID image = upload(tag).id();
            library.trash(List.of(image));
            try (ExecutorService other = Executors.newSingleThreadExecutor()) {
                new TransactionTemplate(transactions).executeWithoutResult(t -> {
                    jdbc.queryForList("select id from library_image where id = ? for key share", image);
                    assertThat(other.submit(() -> refused(() -> library.deleteForGood(List.of(image)),
                            HttpStatus.TOO_MANY_REQUESTS, "A campaign is copying one of the pictures")))
                            .succeedsWithin(Duration.ofSeconds(8));
                });
            }

            assertThat(library.deleteForGood(List.of(image))).isEqualTo(1);
        }

        @Test
        void theTrashIsEmptied_alsoWhenSomebodyAlwaysWaits() throws Exception {
            UUID old = upload(tag).id();
            library.trash(List.of(old));
            new TransactionTemplate(transactions).executeWithoutResult(t -> jdbc.update(
                    "update library_image set trashed_at = trashed_at - interval '8 days' where id = ?", old));
            AtomicBoolean done = new AtomicBoolean();
            try (ExecutorService busy = Executors.newFixedThreadPool(4)) {
                for (int i = 0; i < 4; i++) {
                    busy.submit(() -> {
                        while (!done.get()) {
                            new TransactionTemplate(transactions).executeWithoutResult(t -> {
                                LibraryTurnsProbe.take(turns);
                                LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(5));
                            });
                        }
                    });
                }
                try {
                    Waits.until("somebody to wait", this::waits);
                    assertThat(library.emptyTrash()).isPositive();
                } finally {
                    done.set(true);
                }
            }

            assertThat(libraryImages.findById(old)).isEmpty();
        }

        @Test
        void theTrashIsNotEmptied_whileTheLibraryIsChanged() throws Exception {
            UUID old = upload(tag).id();
            library.trash(List.of(old));
            new TransactionTemplate(transactions).executeWithoutResult(t -> jdbc.update(
                    "update library_image set trashed_at = trashed_at - interval '8 days' where id = ?", old));

            try (ExecutorService other = Executors.newSingleThreadExecutor()) {
                new TransactionTemplate(transactions).executeWithoutResult(t -> {
                    LibraryTurnsProbe.take(turns);
                    assertThat(other.submit(library::emptyTrash)).succeedsWithin(Duration.ofSeconds(5)).isEqualTo(0);
                });
            }

            assertThat(library.emptyTrash()).isPositive();
            assertThat(libraryImages.findById(old)).isEmpty();
        }

        @Test
        void aPictureUploadedTwice_isAddedOnce() throws Exception {
            MockMultipartFile file = png("a.png", 4, 3);

            LibraryUploadedDto second = whileUnderWay(() -> library.upload(file, tag, List.of(), null),
                    () -> library.upload(file, tag, List.of(), null));

            assertThat(second.added()).isFalse();
            assertThat(library.search(tag, List.of(), 0).images()).hasSize(1);
        }

        @Test
        void aPictureUploadedWhileItGoesToTheTrash_isAddedAgain() throws Exception {
            LibraryLabelDto lion = label("lion");
            MockMultipartFile file = png("a.png", 4, 3);
            UUID there = library.upload(file, tag, List.of(), null).image().id();

            LibraryUploadedDto again = whileUnderWay(() -> library.trash(List.of(there)),
                    () -> library.upload(file, tag, List.of(lion.id()), null));

            assertThat(again.added()).isTrue();
            assertThat(library.search(tag, List.of(lion.id()), 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.id()).isEqualTo(again.image().id()).isNotEqualTo(there));
        }

        /** Deleting an account takes no turn: it takes its uploads' uploader away, for which the rename waits. */
        @Test
        void aPictureRenamedWhileItsUploadersAccountIsDeleted_isRenamed() throws Exception {
            AppUser uploader = users.save(new AppUser(tag + "@example.com", "sub-" + tag, "Uploader " + tag));
            UUID image = library.upload(png("a.png", 4, 3), tag, List.of(), uploader.getId()).image().id();

            try (ExecutorService other = Executors.newSingleThreadExecutor()) {
                Future<LibraryImageDto> renamed = new TransactionTemplate(transactions).execute(t -> {
                    users.deleteById(uploader.getId());
                    users.flush();
                    Future<LibraryImageDto> rename = other.submit(() -> library.rename(image, tag + " lion"));
                    Waits.until("the rename to wait for the account to go", Duration.ofSeconds(20),
                            this::somebodyWaitsForThisTransaction);
                    assertThat(rename.isDone()).as("the rename is done before the account is gone").isFalse();
                    return rename;
                });
                assertThat(renamed.get(30, TimeUnit.SECONDS).name()).isEqualTo(tag + " lion");
            }

            assertThat(libraryImages.findById(image).orElseThrow())
                    .satisfies(i -> assertThat(i.getName()).isEqualTo(tag + " lion"))
                    .satisfies(i -> assertThat(i.getUploadedBy()).isNull());
        }

        private boolean somebodyWaitsForThisTransaction() {
            return Boolean.TRUE.equals(jdbc.queryForObject("select exists (select 1 from pg_stat_activity"
                    + " where pg_backend_pid() = any(pg_blocking_pids(pid)))", Boolean.class));
        }

        @Test
        void aLabelCreatedTwice_isThereAlready() {
            assertThatThrownBy(() -> whileUnderWay(() -> label("lion"), () -> label("Lion")))
                    .cause().satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.CONFLICT));
        }

        @Test
        void aLabelDeletedMeanwhile_isNotFound() {
            LibraryLabelDto lion = label("lion");
            UUID image = upload(tag).id();

            assertThatThrownBy(() -> whileUnderWay(() -> library.deleteLabel(lion.id()),
                    () -> library.changeLabels(List.of(image), List.of("cow"), List.of(lion.id()), List.of())))
                    .cause().satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }

        @Test
        void everyChangeWaitsForItsTurn() throws Exception {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto cave = label("cave");
            UUID image = upload(tag).id();
            UUID trashed = upload(tag + " trashed").id();
            library.trash(List.of(trashed));
            Map<String, Callable<Object>> changes = new LinkedHashMap<>();
            changes.put("rename", () -> library.rename(image, tag + " lion"));
            changes.put("add a label", () -> library.addLabel(image, lion.id()));
            changes.put("take a label off", () -> library.removeLabel(image, lion.id()));
            changes.put("rename a label", () -> library.renameLabel(lion.id(), tag + " big cat"));
            changes.put("delete a label", () -> {
                library.deleteLabel(cave.id());
                return null;
            });
            changes.put("delete the unused labels", library::deleteUnusedLabels);
            changes.put("restore", () -> library.restore(List.of(trashed)));
            changes.put("trash", () -> library.trash(List.of(trashed)));
            changes.put("delete for good", () -> library.deleteForGood(List.of(trashed)));

            for (Map.Entry<String, Callable<Object>> change : changes.entrySet()) {
                assertThatCode(() -> whileUnderWay(() -> LibraryTurnsProbe.take(turns), change.getValue()))
                        .as(change.getKey()).doesNotThrowAnyException();
            }
        }
    }

    @Nested
    class Labels {

        @Test
        void haveNamesUniqueIgnoringCase() {
            label("Stone");

            assertThatThrownBy(() -> library.createLabel(tag + " stone"))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.CONFLICT));
            LibraryLabelDto kraken = library.createLabel("k" + tag);
            // The Kelvin sign, whose small letter is k
            refused(() -> library.createLabel("\u212A" + tag), HttpStatus.CONFLICT, "There is already a label called");
            refused(() -> library.renameLabel(label("cave").id(), "\u212A" + tag), HttpStatus.CONFLICT,
                    "There is already a label called");
            assertThat(library.renameLabel(kraken.id(), "K" + tag).name()).as("its own name").isEqualTo("K" + tag);
            assertThatThrownBy(() -> library.createLabel("   "))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        }

        @Test
        void haveNamesWithoutWhatIsNeverShown() {
            assertThat(library.createLabel(tag + "\u202E st\0one\u2800").name()).isEqualTo(tag + " stone");
            LibraryLabelDto cave = label("cave");
            assertThat(library.renameLabel(cave.id(), tag + " den\u200B").name()).isEqualTo(tag + " den");
            for (String nothing : List.of("\u202E", "\0", "\u2800", "\u200B \u200B")) {
                refused(() -> library.createLabel(nothing), HttpStatus.BAD_REQUEST, "A label's name is 1 to 50");
            }
        }

        /** Rolled back, so that no other test finds the library full. */
        @Test
        @Transactional
        void areLimitedInNumber() {
            LibraryLabelDto last = label("last");
            libraryLabels.saveAllAndFlush(LongStream.range(libraryLabels.count(), LibraryService.MAX_LABELS)
                    .mapToObj(i -> new LibraryLabel(tag + " " + i)).toList());

            refused(() -> label("one more"), HttpStatus.CONFLICT,
                    "The library has 500 labels, the most it can have. Delete one first");

            library.deleteLabel(last.id());
            libraryLabels.flush();
            assertThat(label("one more").name()).isEqualTo(tag + " one more");
        }

        @Test
        void areAddedAndRemoved_andCounted() {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto statue = label("statue");
            LibraryImageDto image = upload(tag + " lion statue", lion.id());

            assertThat(library.addLabel(image.id(), statue.id()).labels()).hasSize(2);
            assertThat(library.removeLabel(image.id(), lion.id()).labels())
                    .extracting(LibraryImageDto.Label::id).containsExactly(statue.id());
            assertThat(library.labels()).filteredOn(l -> l.id().equals(statue.id()))
                    .extracting(LibraryLabelDto::count).containsExactly(1L);
        }

        @Test
        void keepTheirImagesWhenRenamed_andLeaveThemWhenDeleted() {
            LibraryLabelDto lion = label("lion");
            LibraryImageDto image = upload(tag + " statue", lion.id());

            library.renameLabel(lion.id(), tag + " big cat");
            assertThat(library.search(tag, List.of(lion.id()), 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.labels()).extracting(LibraryImageDto.Label::name)
                            .containsExactly(tag + " big cat"));

            library.deleteLabel(lion.id());
            assertThat(library.search(tag, List.of(), 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.id()).isEqualTo(image.id()))
                    .satisfies(i -> assertThat(i.labels()).isEmpty());
        }

        @Test
        void thatNoPictureCarries_areDeletedTogether() {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto unused = label("unused");
            LibraryLabelDto takenOff = label("taken off");
            LibraryImageDto image = upload(tag + " lion", lion.id(), takenOff.id());
            library.removeLabel(image.id(), takenOff.id());

            // Other tests' unused labels in the shared database go too, so only at least these two.
            assertThat(library.deleteUnusedLabels()).isGreaterThanOrEqualTo(2);

            assertThat(library.labels()).extracting(LibraryLabelDto::id)
                    .contains(lion.id())
                    .doesNotContain(unused.id(), takenOff.id());
            assertThat(library.search(tag, List.of(lion.id()), 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.labels()).extracting(LibraryImageDto.Label::id)
                            .containsExactly(lion.id()));
        }
    }

    @Nested
    class Browsing {

        @Test
        void findsByName_ignoringCase_andByEveryChosenLabel() {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto statue = label("statue");
            LibraryLabelDto stone = label("stone");
            LibraryImageDto stoneLion = upload(tag + " Stone lion", lion.id(), statue.id(), stone.id());
            LibraryImageDto bronzeLion = upload(tag + " Bronze lion", lion.id(), statue.id());
            LibraryImageDto realLion = upload(tag + " Lion", lion.id());

            assertThat(ids(library.search("LION", List.of(lion.id()), 0)))
                    .containsExactlyInAnyOrder(stoneLion.id(), bronzeLion.id(), realLion.id());
            assertThat(ids(library.search(null, List.of(lion.id(), statue.id()), 0)))
                    .containsExactlyInAnyOrder(stoneLion.id(), bronzeLion.id());
            assertThat(ids(library.search("bronze", List.of(statue.id()), 0))).containsExactly(bronzeLion.id());
            assertThat(ids(library.search(tag, List.of(stone.id()), 0))).containsExactly(stoneLion.id());
        }

        @Test
        void findsThePicturesWithNoLabel() {
            LibraryLabelDto lion = label("lion");
            upload(tag + " labeled", lion.id());
            LibraryImageDto bare = upload(tag + " bare");

            assertThat(ids(library.search(tag, List.of(), true, false, 0))).containsExactly(bare.id());
            // The labels asked for are not looked at then.
            assertThat(ids(library.search(tag, List.of(lion.id()), true, false, 0))).containsExactly(bare.id());
        }

        @Test
        void takesPercentAndUnderscoreLiterally() {
            upload(tag + " 50% off");
            upload(tag + " 50x off");

            assertThat(library.search(tag + " 50%", List.of(), 0).images()).hasSize(1);
        }

        @Test
        void comesInPages_newestFirst() {
            IntStream.range(0, LibraryService.PAGE_SIZE + 1).forEach(i -> upload(tag + " tree " + i));

            LibraryPage first = library.search(tag, List.of(), 0);
            LibraryPage second = library.search(tag, List.of(), 1);

            assertThat(first.images()).hasSize(LibraryService.PAGE_SIZE);
            assertThat(first.more()).isTrue();
            assertThat(first.images().getFirst().name()).isEqualTo(tag + " tree " + LibraryService.PAGE_SIZE);
            assertThat(second.images()).hasSize(1);
            assertThat(second.more()).isFalse();
        }

        private static List<UUID> ids(LibraryPage page) {
            return page.images().stream().map(LibraryImageDto::id).toList();
        }
    }

    @Nested
    class UsingAnImageInACampaign {

        @Autowired
        MapService maps;

        SessionInfo campaign;
        ParticipantPrincipal gm;
        ParticipantPrincipal player;
        LibraryImageDto lion;

        @BeforeEach
        void setUp() {
            campaign = sessions.create(new CreateSessionRequest("Library use", "Morgan"), null);
            gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);
            SessionInfo joined = members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), null).info();
            player = new ParticipantPrincipal(joined.participantId(), campaign.sessionId(), Role.PLAYER);
            lion = upload(tag + " lion");
        }

        @Test
        void copiesItOnce_perUse() {
            UUID object = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.OBJECT);
            UUID again = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.OBJECT);
            UUID token = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.TOKEN);
            // A floor's is stored as a background is, but is a copy of its own.
            UUID floor = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.FLOOR);
            UUID background = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.BACKGROUND);
            assertThat(background).isNotEqualTo(floor);
            assertThat(library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.FLOOR)).isEqualTo(floor);

            assertThat(again).isEqualTo(object);
            assertThat(token).isNotEqualTo(object);
            StoredImage copy = images.findById(object).orElseThrow();
            assertThat(copy.getSessionId()).isEqualTo(campaign.sessionId());
            assertThat(copy.getName()).isEqualTo(lion.name());
            assertThat(copy.getFolder()).isEqualTo("Library");
            assertThat(copy.getType()).isEqualTo(ImageType.OBJECT);
            assertThat(copy.getLibraryImageId()).isEqualTo(lion.id());
        }

        @Test
        void letsAPlayerUseOneForATokenOnly() {
            assertThat(library.copyToCampaign(player, campaign.sessionId(), lion.id(), ImageType.TOKEN)).isNotNull();
            assertThatThrownBy(() -> library.copyToCampaign(player, campaign.sessionId(), lion.id(), ImageType.OBJECT))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        }

        /** They get the campaign's only once a PC they see has it, and never one that lies under a map. */
        @Test
        void givesAPlayerACopyOfTheirOwn_unlessAPcTheySeeHasIt() {
            UUID sessionId = campaign.sessionId();
            UUID traced = library.copyToCampaign(gm, sessionId, lion.id(), ImageType.TOKEN);
            assertThat(library.copyToCampaign(player, sessionId, lion.id(), ImageType.TOKEN)).isNotEqualTo(traced);
            maps.addMap(gm, sessionId, new AddMapCommand("The March", new NewTravelMap(8, 6, GridShape.HEX_FLAT,
                    TravelTerrain.PLAIN, new TravelPicture(traced, 1, 0, 0))));

            UUID theirs = library.copyToCampaign(player, sessionId, lion.id(), ImageType.TOKEN);

            assertThat(theirs).isNotEqualTo(traced);
            UUID shown = maps.addMap(gm, sessionId, new AddMapCommand("Shown", null)).mapId();
            maps.setRevealed(gm, sessionId, shown, new RevealMapCommand(true));
            for (UUID picture : List.of(theirs, traced)) {
                tokens.addToken(gm, sessionId, shown, Dtos.addToken(TokenType.PC, "Hero", "", 10, 10,
                        "#0000ff", player.participantId(), picture));
                assertThat(library.copyToCampaign(player, sessionId, lion.id(), ImageType.TOKEN)).isEqualTo(theirs);
            }
            UUID bo = members.join(new JoinSessionRequest(campaign.joinCode(), "Bo", null), null).info().participantId();
            assertThat(library.copyToCampaign(new ParticipantPrincipal(bo, sessionId, Role.PLAYER), sessionId, lion.id(),
                    ImageType.TOKEN))
                    .as("for one who never brought it, the PC's").isEqualTo(theirs);
        }

        @Test
        void isAtMostThePlayersLimitForAPlayer_theGmPutsInALargerOne() {
            LibraryImage large = libraryImages.save(new LibraryImage(tag + " large", "image/png",
                    TestImages.pngOfLength((int) ImageService.MAX_PLAYER_UPLOAD_BYTES + 1, 1), 1, 1, null));

            refused(() -> library.copyToCampaign(player, campaign.sessionId(), large.getId(),
                    ImageType.TOKEN), HttpStatus.BAD_REQUEST, "A picture can be at most 10 MB");
            assertThat(library.copyToCampaign(gm, campaign.sessionId(), large.getId(), ImageType.TOKEN)).isNotNull();
        }

        /** One the library has from before a limit is not handed on. */
        @Test
        void cannotTakeOneLargerThanAnUploadMayBe() {
            LibraryImage vast = libraryImages.save(new LibraryImage(tag + " vast", "image/gif",
                    TestImages.gifOfSize(ImageService.MAX_ANIMATED_SIDE + 1, 10), 1, 1, null));

            for (ParticipantPrincipal actor : List.of(gm, player)) {
                refused(() -> library.copyToCampaign(actor, campaign.sessionId(), vast.getId(), ImageType.TOKEN),
                        HttpStatus.BAD_REQUEST, "at most " + ImageService.MAX_ANIMATED_SIDE);
            }
        }

        /** One the library has from before only the first picture of a JPEG was kept is handed on without the rest. */
        @Test
        void copiesOnlyTheFirstPictureOfAJpeg() {
            LibraryImage photo = libraryImages.save(new LibraryImage(tag + " photo", "image/jpeg",
                    TestImages.jpegWithASecond(), 4, 3, null));

            library.copyToCampaign(player, campaign.sessionId(), photo.getId(), ImageType.TOKEN);

            assertThat(imageData.totalSizeBySessionId(campaign.sessionId())).isEqualTo(TestImages.jpeg().length);
        }

        @Test
        void isOnlyForTheCampaignsOneIsIn() {
            SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Robin"), null);

            assertThatThrownBy(() -> library.copyToCampaign(gm, other.sessionId(), lion.id(), ImageType.OBJECT))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        }

        @Test
        void cannotTakeOneInTheTrash() {
            library.delete(lion.id());

            refused(() -> library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.OBJECT),
                    HttpStatus.NOT_FOUND, "Image not found");
        }

        @Test
        void keepsTheCopyWhenTheLibraryImageIsDeleted() {
            UUID copy = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.BACKGROUND);

            library.delete(lion.id());
            assertThat(images.findById(copy).orElseThrow().getLibraryImageId()).isEqualTo(lion.id());
            library.deleteForGood(List.of(lion.id()));

            StoredImage kept = images.findById(copy).orElseThrow();
            assertThat(imageData.bytesOfImage(copy)).get().satisfies(bytes -> assertThat(bytes).isNotEmpty());
            assertThat(kept.getLibraryImageId()).isNull();
        }
    }
}
