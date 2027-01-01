package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageData;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.LibraryImage;
import se.eris.rrpg.remoterpg.domain.LibraryLabel;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.LibraryImageDto;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;
import se.eris.rrpg.remoterpg.dto.LibraryLabeledDto;
import se.eris.rrpg.remoterpg.dto.LibraryPage;
import se.eris.rrpg.remoterpg.dto.LibraryPartDto;
import se.eris.rrpg.remoterpg.dto.LibraryUploadedDto;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;
import se.eris.rrpg.remoterpg.repository.LibraryLabelRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.IntSupplier;
import java.util.stream.Collectors;
import java.util.zip.ZipOutputStream;

/**
 * The server-wide image library (see AccessControl.md): admins upload pictures and label them; anyone signed in
 * browses them by name and labels; a game master uses one in a campaign, which stores a copy among the campaign's own
 * images (reused if it is used again), so campaigns stay self-contained and never break when the library changes.
 * The sample pictures that come with the app ({@link SamplePictures}) are shown with it, carry its labels and are
 * downloaded with its pictures, but are no part of it: they are never renamed or deleted.
 * Who is an admin is decided by the caller (the web layer), as for the other admin actions.
 * Changes are made one at a time ({@link LibraryTurns}), whoever makes them.
 */
@Service
@Transactional
public class LibraryService {

    /** Images on one page of a search. */
    public static final int PAGE_SIZE = 60;
    /** The folder a campaign's copies of library images are put in. */
    static final String COPY_FOLDER = "Library";
    static final int MAX_LABEL_LENGTH = 50;
    /** The setting for the largest picture the library takes, with what it is unless set. */
    static final String MAX_UPLOAD = "${rrpg.library.max-upload:20MB}";
    /** The most labels the library has: every one is sent with the samples and the list of labels, not in pages. */
    public static final int MAX_LABELS = 500;
    /** The most pictures one change of several (labels, trash, restore, delete) takes. */
    public static final int MAX_BATCH = 500;
    /** The most pictures one download of several takes, in one ZIP archive. */
    public static final int MAX_DOWNLOAD = 50;
    /** The most such an archive may hold together. */
    static final long MAX_DOWNLOAD_BYTES = 500L * 1024 * 1024;
    /** How long a deleted picture waits in the trash before it is deleted for good. */
    public static final Duration TRASH_TIME = Duration.ofDays(7);
    /** How long emptying the trash waits for others who change the library. */
    private static final Duration TRASH_WAIT = Duration.ofSeconds(1);

    private final LibraryImageRepository library;
    private final LibraryLabelRepository labels;
    private final StoredImageRepository images;
    private final ImageService imageService;
    private final SamplePictures samples;
    private final LibraryTurns turns;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public LibraryService(LibraryImageRepository library, LibraryLabelRepository labels, StoredImageRepository images,
                          ImageService imageService, SamplePictures samples, LibraryTurns turns,
                          Limits limits) {
        this.limits = limits;
        this.library = library;
        this.labels = labels;
        this.images = images;
        this.imageService = imageService;
        this.samples = samples;
        this.turns = turns;
    }

    // ---- Browsing -------------------------------------------------------------------------------------------------

    /**
     * The images whose name contains {@code name} (ignoring case; blank for any) and that carry every one of
     * {@code labelIds}, newest first, {@link #PAGE_SIZE} to a page from page 0.
     */
    @Transactional(readOnly = true)
    public @NonNull LibraryPage search(@Nullable String name, @Nullable Collection<UUID> labelIds, int page) {
        return search(name, labelIds, false, false, page);
    }

    /**
     * As {@link #search(String, Collection, int)}; with {@code unlabeled} only the images with no label (the labels
     * asked for are then not looked at), and with {@code trash} those in the trash instead of the library, the last
     * deleted first. Who may see the trash is decided by the caller.
     */
    @Transactional(readOnly = true)
    public @NonNull LibraryPage search(@Nullable String name, @Nullable Collection<UUID> labelIds, boolean unlabeled,
                                       boolean trash, int page) {
        String pattern = "%" + (name == null ? "" : LikePatterns.escape(name.trim().toLowerCase(Locale.ROOT))) + "%";
        List<UUID> wanted = labelIds == null || unlabeled ? List.of() : labelIds.stream().distinct().toList();
        // An empty list cannot be bound to "in"; with no labels wanted the condition is not looked at anyway.
        List<UUID> bound = wanted.isEmpty() ? List.of(new UUID(0, 0)) : wanted;
        PageRequest paging = PageRequest.of(Math.max(0, page), PAGE_SIZE);
        Slice<LibraryImageRepository.Row> rows = trash
                ? library.searchTrash(pattern, bound, wanted.size(), unlabeled, paging)
                : library.search(pattern, bound, wanted.size(), unlabeled, paging);
        return new LibraryPage(describeRows(rows.getContent()), rows.hasNext());
    }

    /** Every label, by name, with how many pictures carry it: the library's (not in the trash) and the samples. */
    @Transactional(readOnly = true)
    public List<LibraryLabelDto> labels() {
        Map<UUID, Long> onSamples = samples().stream()
                .flatMap(s -> s.labels().stream())
                .collect(Collectors.groupingBy(LibraryImageDto.Label::id, Collectors.counting()));
        return labels.describeAll().stream()
                .map(l -> new LibraryLabelDto(l.id(), l.name(), l.count() + onSamples.getOrDefault(l.id(), 0L)))
                .toList();
    }

    /** The sample pictures that come with the app, in name order, with the labels on each. */
    @Transactional(readOnly = true)
    public @NonNull List<SamplePictureDto> samples() {
        Map<String, List<LibraryImageDto.Label>> labelsOf = new HashMap<>();
        for (LibraryLabelRepository.OnSample l : labels.onSamples()) {
            labelsOf.computeIfAbsent(l.getSampleKey(), k -> new ArrayList<>())
                    .add(new LibraryImageDto.Label(l.getLabelId(), l.getLabelName()));
        }
        return samples.list().stream()
                .map(s -> s.withLabels(labelsOf.getOrDefault(s.key(), List.of())))
                .toList();
    }

    /**
     * A library image's content type, without loading the picture: for serving a small copy that is cached. One in the
     * trash only with {@code trashToo} (for those who may see the trash).
     */
    @Transactional(readOnly = true)
    public @NonNull String contentType(UUID id, boolean trashToo) {
        return (trashToo ? library.contentTypeOfAny(id) : library.contentTypeOf(id))
                .orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** A library image with its bytes, to serve it; one in the trash only with {@code trashToo}. */
    @Transactional(readOnly = true)
    public @NonNull LibraryImage image(UUID id, boolean trashToo) {
        return library.findById(id)
                .filter(i -> trashToo || i.getTrashedAt() == null)
                .orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /**
     * A download of several pictures as one ZIP archive: each picture, the name it has in the archive and its size, and
     * the file with their names and labels as they were when it was planned ({@link LibraryLabelFile}). It is written
     * by {@link #write}, which reads each picture as it goes.
     */
    public record Download(List<Entry> entries, byte[] labelFile) {
        /** A picture in the archive: one of the library's by its {@code id}, or a sample by its {@code sampleKey}. */
        public record Entry(@Nullable UUID id, @Nullable String sampleKey, String name, long size) {
        }

        /**
         * How large the archive is, to the byte, known before it is written: its entries are stored as they are, each
         * with a header (30 bytes and its name) and an entry in the archive's directory (46 bytes and its name), and
         * the directory ends with 22 bytes. A download that stops part-way then comes short of it, and the browser
         * sees it fail rather than take it for the whole archive.
         */
        public long size() {
            long size = 22 + stored(LibraryLabelFile.NAME, labelFile.length);
            for (Entry entry : entries) {
                size += stored(entry.name(), entry.size());
            }
            return size;
        }

        private static long stored(String name, long size) {
            long nameLength = name.getBytes(StandardCharsets.UTF_8).length;
            return 30 + nameLength + size + 46 + nameLength;
        }
    }

    /**
     * What a download of the pictures with these ids, in the library (or in the trash too, with {@code trashToo}), and
     * of the samples with these keys holds: at most {@link #MAX_DOWNLOAD}, of at most {@link #MAX_DOWNLOAD_BYTES}
     * together. Each is named after the picture, with what a file name cannot hold made _, and a number after a name
     * already used ("goblin (2).png"); their own names and their labels are in the label file. Every refusal comes from
     * here, before anything is sent; the bytes of the library's pictures are not read.
     */
    @Transactional(readOnly = true)
    public @NonNull Download download(Collection<UUID> ids, Collection<String> sampleKeys, boolean trashToo) {
        List<UUID> wanted = ids.stream().distinct().toList();
        List<String> wantedSamples = sampleKeys.stream().distinct().toList();
        int count = wanted.size() + wantedSamples.size();
        long most = limits.of(Limit.LIBRARY_PICTURES_PER_DOWNLOAD);
        if (count == 0 || count > most) {
            throw Errors.overLimit("Download 1 to " + most + " pictures at a time");
        }
        Map<UUID, LibraryImageRepository.Sized> found = new LinkedHashMap<>();
        if (!wanted.isEmpty()) {
            for (LibraryImageRepository.Sized sized : library.sizes(wanted)) {
                if (trashToo || !sized.isTrashed()) {
                    found.put(sized.getId(), sized);
                }
            }
        }
        if (found.size() != wanted.size()) {
            throw Errors.notFound("Image not found");
        }
        Map<UUID, List<LibraryImageDto.Label>> labelsOf = labelsOf(wanted);
        Set<String> used = new HashSet<>(Set.of(LibraryLabelFile.NAME));
        List<Download.Entry> entries = new ArrayList<>();
        List<LibraryLabelFile.Picture> described = new ArrayList<>();
        for (UUID id : wanted) {
            LibraryImageRepository.Sized s = found.get(id);
            String file = entryName(s.getName(), s.getContentType(), used);
            entries.add(new Download.Entry(id, null, file, s.getSize()));
            described.add(new LibraryLabelFile.Picture(file, s.getName(),
                    labelNames(labelsOf.getOrDefault(id, List.of()))));
        }
        for (SamplePictureDto s : describeSamples(wantedSamples)) {
            String file = entryName(s.name(), s.contentType(), used);
            entries.add(new Download.Entry(null, s.key(), file, samples.data(s.key()).length));
            described.add(new LibraryLabelFile.Picture(file, s.name(), labelNames(s.labels())));
        }
        if (entries.stream().mapToLong(Download.Entry::size).sum() > MAX_DOWNLOAD_BYTES) {
            throw Errors.badRequest("Those pictures are too large to download at once; choose fewer");
        }
        return new Download(List.copyOf(entries), LibraryLabelFile.of(described));
    }

    private static List<String> labelNames(List<LibraryImageDto.Label> labels) {
        return labels.stream().map(LibraryImageDto.Label::name).toList();
    }

    /**
     * The archives to download one after the other for the whole library, each as {@link #download} takes it: every
     * picture not in the trash, the first added first, then the samples that carry labels, whose labels would else be
     * left behind.
     */
    @Transactional(readOnly = true)
    public @NonNull List<LibraryPartDto> parts() {
        LibraryPartPlan plan = new LibraryPartPlan(limits.of(Limit.LIBRARY_PICTURES_PER_DOWNLOAD));
        library.allSizes().forEach(picture -> plan.addPicture(picture.getId(), picture.getSize()));
        samples().stream().filter(sample -> !sample.labels().isEmpty())
                .forEach(sample -> plan.addSample(sample.key(), samples.data(sample.key()).length));
        return plan.parts();
    }

    /**
     * One picture's bytes for a download; one in the trash only with {@code trashToo}. Each is read in a transaction
     * of its own, so no database connection is held while the archive is sent.
     */
    @Transactional(readOnly = true)
    public byte[] downloadData(Download.Entry entry, boolean trashToo) {
        if (entry.sampleKey() != null) {
            return samples.data(entry.sampleKey());
        }
        return library.dataOf(entry.id(), trashToo).orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** What reads a picture's bytes for {@link #write}. */
    @FunctionalInterface
    public interface PictureData {
        byte[] of(Download.Entry entry);
    }

    /**
     * Writes the download's label file and pictures into a ZIP archive straight to {@code out}, one at a time (read by
     * {@code data}), so that neither a file on the server's disk nor more than one picture in memory is needed. A
     * picture gone since the download was planned, or no longer of the size planned, stops it part-way.
     */
    public static void write(Download download, PictureData data, OutputStream out) throws IOException {
        ZipOutputStream zip = new ZipOutputStream(out);
        boolean begun = false;
        for (Download.Entry entry : download.entries()) {
            byte[] bytes = data.of(entry);
            if (bytes.length != entry.size()) {
                throw new IOException("A picture changed while it was downloaded");
            }
            if (!begun) { // once the first picture is read, so that a refusal can still answer instead
                put(zip, LibraryLabelFile.NAME, download.labelFile());
                begun = true;
            }
            put(zip, entry.name(), bytes);
        }
        zip.finish();
    }

    private static void put(ZipOutputStream zip, String name, byte[] bytes) throws IOException {
        zip.putNextEntry(Zips.storedEntry(name, bytes));
        zip.write(bytes);
        zip.closeEntry();
    }

    // ---- Changing the library (admins) ----------------------------------------------------------------------------

    /**
     * Adds a picture to the library, named {@code name} (or after its file when nothing is left of it once trimmed, as
     * {@link ImageService#pictureName} trims) and carrying the given labels.
     * Only PNG, JPEG, GIF and WebP pictures are taken, of up to the configured size. One the library has already, under
     * any name, or that is a sample, is not added again: the labels are put on the one there, which keeps its name.
     */
    public @NonNull LibraryUploadedDto upload(MultipartFile file, String name, @Nullable Collection<UUID> labelIds,
                                           UUID uploadedBy) {
        turns.take(); // before the file is read: who waits keeps no picture in memory
        ImageService.Upload upload = ImageService.readImage(file,
                size -> limits.requirePictureSize(Limit.LIBRARY_PICTURE_BYTES, size));
        List<UUID> wanted = labelIds == null ? List.of()
                : labelIds.stream().distinct().map(id -> label(id).getId()).toList();
        byte[] sha256 = ImageData.sha256(upload.data());
        Optional<UUID> known = library.idsWith(sha256).stream().findFirst();
        if (known.isPresent()) {
            return putOnKnown(known.get(), wanted);
        }
        Optional<String> sample = samples.keyOf(sha256);
        if (sample.isPresent()) {
            return putOnSample(sample.get(), wanted);
        }
        String given = ImageService.pictureName(name);
        String named = given.isEmpty() ? ImageService.nameFromFilename(file.getOriginalFilename()) : given;
        int[] size = ImageService.dimensions(upload.data());
        LibraryImage image = new LibraryImage(
                ImageService.shortened(named, limits.of(Limit.PICTURE_NAME_LENGTH)), upload.contentType(),
                upload.data(),
                size == null ? null : size[0], size == null ? null : size[1], uploadedBy);
        wanted.forEach(labelId -> image.getLabels().add(label(labelId)));
        return new LibraryUploadedDto(true, describe(library.save(image)), null, wanted, null);
    }

    /** The labels put on a picture the library has already. */
    private @NonNull LibraryUploadedDto putOnKnown(UUID id, List<UUID> labelIds) {
        List<UUID> lacking = lacking(labelsOf(List.of(id)).getOrDefault(id, List.of()), labelIds);
        lacking.forEach(label -> library.addLabel(List.of(id), label));
        LibraryImageDto image = describeIds(List.of(id)).getFirst();
        return new LibraryUploadedDto(false, image, null, lacking,
                Duration.between(image.createdAt(), Instant.now()).toMillis());
    }

    /** The labels put on the sample. */
    private @NonNull LibraryUploadedDto putOnSample(String key, List<UUID> labelIds) {
        List<UUID> lacking = lacking(describeSamples(List.of(key)).getFirst().labels(), labelIds);
        lacking.forEach(label -> labels.addToSamples(key, label));
        return new LibraryUploadedDto(false, null, describeSamples(List.of(key)).getFirst(), lacking, null);
    }

    /** Those of the labels {@code wanted} that are not among the labels {@code on} a picture. */
    private static List<UUID> lacking(List<LibraryImageDto.Label> on, List<UUID> wanted) {
        return wanted.stream().filter(id -> on.stream().noneMatch(l -> l.id().equals(id))).toList();
    }

    public @NonNull LibraryImageDto rename(UUID imageId, String name) {
        turns.take();
        if (library.rename(imageId, cleanName(name)) == 0) {
            throw Errors.notFound("Image not found");
        }
        return describeIds(List.of(imageId)).getFirst();
    }

    /** Moves the picture to the trash (see {@link #trash}). */
    public void delete(UUID imageId) {
        trash(List.of(imageId));
    }

    /**
     * Moves the pictures to the trash, where they wait {@link #TRASH_TIME} before they are deleted for good: they leave
     * the searches and the label counts, and campaigns can no longer take a copy, but they can be restored. Campaigns
     * that used them keep their copies. How many went.
     */
    public int trash(Collection<UUID> imageIds) {
        List<UUID> wanted = batch(imageIds);
        turns.take();
        if (library.trash(wanted, Instant.now()) != wanted.size()) {
            throw Errors.notFound("Image not found");
        }
        return wanted.size();
    }

    /** Puts pictures in the trash back in the library, with the labels they had; as they are now. */
    public @NonNull List<LibraryImageDto> restore(Collection<UUID> imageIds) {
        List<UUID> wanted = batch(imageIds);
        turns.take();
        if (library.restore(wanted) != wanted.size()) {
            throw Errors.notFound("Some of those pictures are not in the trash");
        }
        return describeIds(wanted);
    }

    /**
     * Deletes pictures in the trash for good, before their time is up; only pictures in the trash. How many went.
     */
    public int deleteForGood(Collection<UUID> imageIds) {
        List<UUID> wanted = batch(imageIds);
        turns.take();
        if (deleting(() -> library.deleteTrashed(wanted)) != wanted.size()) {
            throw Errors.conflict("Only pictures in the trash can be deleted for good");
        }
        return wanted.size();
    }

    /**
     * Deletes the pictures that have been in the trash for longer than {@link #TRASH_TIME}, in one statement that looks
     * at each picture as it is then (one restored meanwhile stays), unless one change of the library takes long; how
     * many went.
     */
    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT10M")
    public int emptyTrash() {
        if (!turns.takeWithin(TRASH_WAIT)) {
            return 0; // the next hour does: the other scheduled tasks wait for this one
        }
        return deleting(() -> library.deleteTrashedBefore(Instant.now().minus(TRASH_TIME)));
    }

    /**
     * Deletes pictures, waiting only shortly for a campaign that is taking a copy of one: everybody else who changes
     * the library waits for this.
     */
    private int deleting(IntSupplier delete) {
        library.waitShortly();
        try {
            return delete.getAsInt();
        } catch (PessimisticLockingFailureException e) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "A campaign is copying one of the pictures; try again in a moment", e);
        }
    }

    /**
     * Puts the labels {@code add} on every one of the pictures, the library's and the samples with these keys, and
     * takes {@code remove} off them, in one change; the pictures as they are now, in the order asked for. A label may
     * not be both added and taken off.
     */
    public @NonNull LibraryLabeledDto changeLabels(Collection<UUID> imageIds, Collection<String> sampleKeys,
                                                   Collection<UUID> add, Collection<UUID> remove) {
        if (add.stream().anyMatch(remove::contains)) {
            throw Errors.badRequest("A label cannot be both put on and taken off");
        }
        List<UUID> wanted = imageIds.stream().distinct().toList();
        List<String> wantedSamples = sampleKeys.stream().distinct().toList();
        requireBatch(wanted.size() + wantedSamples.size());
        turns.take();
        if (!wanted.isEmpty() && library.countLive(wanted) != wanted.size()) {
            throw Errors.notFound("Image not found");
        }
        wantedSamples.forEach(samples::get); // refuses a key there is no sample of
        List<UUID> adding = add.stream().distinct().map(id -> label(id).getId()).toList();
        if (!wanted.isEmpty()) {
            adding.forEach(label -> library.addLabel(wanted, label));
            if (!remove.isEmpty()) {
                library.removeLabels(wanted, Set.copyOf(remove));
            }
        }
        if (!wantedSamples.isEmpty()) {
            adding.forEach(label -> labels.addToSamples(String.join(",", wantedSamples), label));
            if (!remove.isEmpty()) {
                labels.removeFromSamples(wantedSamples, Set.copyOf(remove));
            }
        }
        return new LibraryLabeledDto(wanted.isEmpty() ? List.of() : describeIds(wanted),
                wantedSamples.isEmpty() ? List.of() : describeSamples(wantedSamples));
    }

    public @NonNull LibraryImageDto addLabel(UUID imageId, UUID labelId) {
        turns.take();
        LibraryImage image = image(imageId, false);
        image.getLabels().add(label(labelId));
        return describe(image);
    }

    public @NonNull LibraryImageDto removeLabel(UUID imageId, UUID labelId) {
        turns.take();
        LibraryImage image = image(imageId, false);
        image.getLabels().removeIf(l -> l.getId().equals(labelId));
        return describe(image);
    }

    /**
     * A new label, of as many as the library can have now; its name must differ from every other label's, ignoring
     * case.
     */
    public @NonNull LibraryLabelDto createLabel(String name) {
        String named = labelName(name);
        turns.take();
        if (labels.isTaken(named)) {
            throw Errors.conflict("There is already a label called " + named);
        }
        limits.requireLength(Limit.LABEL_LENGTH, "A label's name", named, null);
        String noRoom = limits.noRoom(Limit.LABELS_IN_LIBRARY, labels.count(), 1);
        if (noRoom != null) {
            throw new LimitReachedException(HttpStatus.CONFLICT, noRoom + ". Delete one first");
        }
        return new LibraryLabelDto(labels.save(new LibraryLabel(named)).getId(), named, 0);
    }

    /** Renames a label; images carry it by its id, so they need no change. */
    public @NonNull LibraryLabelDto renameLabel(UUID labelId, String name) {
        String named = labelName(name);
        turns.take();
        LibraryLabel label = label(labelId);
        if (labels.isTakenByAnother(named, labelId)) {
            throw Errors.conflict("There is already a label called " + named);
        }
        limits.requireLength(Limit.LABEL_LENGTH, "A label's name", named, label.getName());
        label.setName(named);
        return labels().stream().filter(l -> l.id().equals(labelId)).findFirst()
                .map(l -> new LibraryLabelDto(l.id(), named, l.count()))
                .orElseThrow();
    }

    /** Deletes a label, taking it off every image and sample that carried it. */
    public void deleteLabel(UUID labelId) {
        turns.take();
        labels.delete(label(labelId));
    }

    /** Deletes every label no image and no sample carries, to tidy up; how many went. */
    public int deleteUnusedLabels() {
        turns.take();
        return labels.deleteUnused();
    }

    // ---- Using an image in a campaign -----------------------------------------------------------------------------

    /**
     * The campaign's copy of a library image for this use (an object, a token or a background), made the first time:
     * the image id to use in the campaign. A game master may copy any; a player only a picture for a token, within the
     * same limits as a player's own uploads.
     */
    public UUID copyToCampaign(ParticipantPrincipal actor, UUID sessionId, UUID libraryImageId, ImageType type) {
        Authorization.requireMember(actor, sessionId);
        if (!actor.isGm() && type != ImageType.TOKEN) {
            throw Errors.forbidden("Players may only use library pictures for tokens");
        }
        var existing = images.findFirstBySessionIdAndLibraryImageIdAndType(sessionId, libraryImageId, type);
        // A player's goes through the checks below first: that the campaign has a copy is not for them to know.
        if (existing.isPresent() && actor.isGm()) {
            return existing.get().getId();
        }
        LibraryImage source = image(libraryImageId, false);
        byte[] data = PictureOnly.of(source.getData());
        ImageService.requireSize(data, "The picture"); // it may be from before a limit
        if (!actor.isGm()) {
            limits.requirePictureSize(Limit.PLAYER_PICTURE_BYTES, data.length);
            imageService.requirePlayerRoom(sessionId, data.length,
                    "The campaign's images are full; ask the game master to add the picture");
            if (existing.isPresent() && imageService.mayUse(actor, existing.get())) {
                return existing.get().getId();
            }
        }
        StoredImage copy = new StoredImage(sessionId, source.getName(), type, source.getContentType());
        copy.setFolder(COPY_FOLDER);
        copy.setLibraryImageId(source.getId());
        return imageService.saveFor(actor, copy, data).getId();
    }

    // ---- Helpers --------------------------------------------------------------------------------------------------

    private List<UUID> batch(Collection<UUID> imageIds) {
        List<UUID> wanted = imageIds.stream().distinct().toList();
        requireBatch(wanted.size());
        return wanted;
    }

    private void requireBatch(int pictures) {
        if (pictures == 0 || pictures > limits.of(Limit.LIBRARY_PICTURES_PER_CHANGE)) {
            throw Errors.overLimit("Choose 1 to " + limits.of(Limit.LIBRARY_PICTURES_PER_CHANGE) + " pictures");
        }
    }

    /**
     * The name a picture gets in a downloaded archive: its name made a file name, with the extension of its type, and a
     * number when the name (ignoring case) is already in {@code used}, which it is then added to.
     */
    static String entryName(String name, String contentType, Set<String> used) {
        String base = Zips.fileName(name, "picture", "");
        String extension = extensionOf(contentType);
        String named = base + extension;
        for (int n = 2; !used.add(named.toLowerCase(Locale.ROOT)); n++) {
            named = base + " (" + n + ")" + extension;
        }
        return named;
    }

    private static String extensionOf(String contentType) {
        return switch (contentType) {
            case "image/png" -> ".png";
            case "image/jpeg" -> ".jpg";
            case "image/gif" -> ".gif";
            case "image/webp" -> ".webp";
            default -> ".bin";
        };
    }

    private @NonNull LibraryLabel label(UUID labelId) {
        return labels.findById(labelId).orElseThrow(() -> Errors.notFound("Label not found"));
    }

    /** The pictures with these ids as they are now, in that order, described without loading their bytes. */
    private @NonNull List<LibraryImageDto> describeIds(List<UUID> ids) {
        Map<UUID, LibraryImageRepository.Row> rows = new LinkedHashMap<>();
        library.describeAll(ids).forEach(r -> rows.put(r.id(), r));
        return describeRows(ids.stream().map(rows::get).toList());
    }

    /** The samples with these keys as they are now, in that order; a key there is no sample of is refused. */
    private @NonNull List<SamplePictureDto> describeSamples(List<String> keys) {
        keys.forEach(samples::get);
        Map<String, SamplePictureDto> byKey = samples().stream()
                .collect(Collectors.toMap(SamplePictureDto::key, s -> s));
        return keys.stream().map(byKey::get).toList();
    }

    /** The labels of the pictures with these ids, by name; one with none is left out. */
    private @NonNull Map<UUID, List<LibraryImageDto.Label>> labelsOf(Collection<UUID> ids) {
        Map<UUID, List<LibraryImageDto.Label>> labelsOf = new HashMap<>();
        if (!ids.isEmpty()) {
            for (LibraryImageRepository.LabelOf l : library.labelsOf(ids)) {
                labelsOf.computeIfAbsent(l.imageId(), k -> new ArrayList<>())
                        .add(new LibraryImageDto.Label(l.labelId(), l.labelName()));
            }
        }
        return labelsOf;
    }

    /** These rows with their labels. */
    private @NonNull List<LibraryImageDto> describeRows(Collection<LibraryImageRepository.Row> rows) {
        Map<UUID, List<LibraryImageDto.Label>> labelsOf = labelsOf(
                rows.stream().map(LibraryImageRepository.Row::id).toList());
        return rows.stream()
                .map(r -> new LibraryImageDto(r.id(), r.name(), r.contentType(), r.width(), r.height(),
                        labelsOf.getOrDefault(r.id(), List.of()), r.createdAt(), r.trashedAt()))
                .toList();
    }

    private static @NonNull LibraryImageDto describe(LibraryImage image) {
        return new LibraryImageDto(image.getId(), image.getName(), image.getContentType(), image.getWidth(),
                image.getHeight(), image.getLabels().stream()
                .sorted(Comparator.comparing(l -> l.getName().toLowerCase(Locale.ROOT)))
                .map(l -> new LibraryImageDto.Label(l.getId(), l.getName()))
                .toList(), image.getCreatedAt(), image.getTrashedAt());
    }

    private static String cleanName(String name) {
        String named = ImageService.pictureName(name);
        if (named.isEmpty()) {
            throw Errors.badRequest("A name is needed");
        }
        return named;
    }

    private static String labelName(@Nullable String name) {
        String cleaned = VisibleText.cleaned(name);
        if (cleaned.isEmpty() || cleaned.length() > MAX_LABEL_LENGTH) {
            throw Errors.badRequest("A label's name is 1 to " + MAX_LABEL_LENGTH + " characters");
        }
        return cleaned;
    }
}
