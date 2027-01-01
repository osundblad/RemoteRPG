package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.ImageData;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * The sample pictures that come with the app, so that a new game master has a map and tokens to start with on any
 * server, even one whose image library is empty: the files in the jar's {@code sample-pictures/tokens} and
 * {@code sample-pictures/backgrounds} folders. Each is known by its file name without the extension ("dwarf-fighter")
 * and called by it in words ("Dwarf fighter"). Anyone signed in sees them, next to the library; using one in a
 * campaign stores a copy among the campaign's own images, as a library picture's is.
 */
@Slf4j
@Service
@Transactional
public class SamplePictures {

    private static final String PATTERN = "classpath*:sample-pictures/*/*.webp";
    /** The folder a campaign's copies of sample pictures are put in. */
    static final String COPY_FOLDER = "Samples";
    /** A sample's key: its file name without the extension. */
    private static final Pattern KEY = Pattern.compile("[a-z][a-z0-9-]{0,60}");
    /** What each folder holds. */
    private static final Map<String, ImageType> FOLDERS = Map.of("tokens", ImageType.TOKEN,
            "backgrounds", ImageType.BACKGROUND);

    /** A sample picture: its key, name, what it is for, size in pixels and bytes. */
    record Sample(String key, String name, ImageType type, int width, int height, byte[] data) {
    }

    private final ImageService images;
    /** The samples by key, in name order. */
    private final Map<String, Sample> samples;
    /** The samples' keys by the SHA-256 of what an upload of their file is stored as. */
    private final Map<ByteBuffer, String> keys;

    @Autowired
    public SamplePictures(ImageService images) {
        this(images, PATTERN);
    }

    SamplePictures(ImageService images, String pattern) {
        this.images = images;
        this.samples = load(pattern);
        this.keys = samples.values().stream()
                .collect(Collectors.toMap(s -> ByteBuffer.wrap(ImageData.sha256(PictureOnly.of(s.data()))), Sample::key,
                        (first, _) -> first));
        log.info("Sample pictures: {}", samples.size());
    }

    /** The sample pictures, in name order, without the labels on them, which {@link LibraryService} knows. */
    @Transactional(readOnly = true)
    public @NonNull List<SamplePictureDto> list() {
        return samples.values().stream()
                .map(SamplePictures::describe)
                .toList();
    }

    /** One sample picture, as {@link #list} has it; 404 for a key there is none of. */
    @Transactional(readOnly = true)
    public @NonNull SamplePictureDto get(String key) {
        return describe(sample(key));
    }

    /** The key of the sample whose picture has this SHA-256, as an upload of it is stored; empty when none has. */
    @NonNull Optional<String> keyOf(byte[] sha256) {
        return Optional.ofNullable(keys.get(ByteBuffer.wrap(sha256)));
    }

    private static @NonNull SamplePictureDto describe(Sample sample) {
        return new SamplePictureDto(sample.key(), sample.name(), sample.type(), "image/webp", sample.width(),
                sample.height(), List.of());
    }

    /** A sample picture's bytes; 404 for a key there is none of. */
    @Transactional(readOnly = true)
    public byte @NonNull [] data(String key) {
        return sample(key).data();
    }

    /**
     * Uses a sample picture in the campaign, as {@code type}: the campaign's copy of it, made the first time (the same
     * bytes under the same name, as the same type, are the picture the campaign has already, see
     * {@link ImageService#save}). A player may only use a token sample, for a token. Unlike an upload, a player's copy
     * is not counted against what players may fill: the samples are few and small, and each is stored once.
     */
    public @NonNull UUID copyToCampaign(ParticipantPrincipal actor, UUID sessionId, String key, ImageType type) {
        Authorization.requireMember(actor, sessionId);
        if (!actor.isGm() && type != ImageType.TOKEN) {
            throw Errors.forbidden("Players may only use sample pictures for tokens");
        }
        Sample sample = sample(key);
        if (!actor.isGm() && sample.type() != ImageType.TOKEN) {
            throw Errors.forbidden("Players may only use the token samples");
        }
        StoredImage copy = new StoredImage(sessionId, sample.name(), type, "image/webp");
        copy.setFolder(COPY_FOLDER);
        return images.saveFor(actor, copy, sample.data()).getId();
    }

    private @NonNull Sample sample(String key) {
        Sample sample = key == null ? null : samples.get(key);
        if (sample == null) {
            throw Errors.notFound("No sample picture called " + key);
        }
        return sample;
    }

    /** "dwarf-fighter" as words: "Dwarf fighter". */
    static @NonNull String name(String key) {
        String words = key.replace('-', ' ');
        return words.substring(0, 1).toUpperCase(Locale.ROOT) + words.substring(1);
    }

    private static Map<String, Sample> load(String pattern) {
        try {
            List<Sample> found = new ArrayList<>();
            for (Resource resource : new PathMatchingResourcePatternResolver().getResources(pattern)) {
                Sample sample = read(resource);
                if (sample != null) {
                    found.add(sample);
                }
            }
            Map<String, Sample> byKey = new LinkedHashMap<>();
            found.stream().sorted(Comparator.comparing(Sample::name)).forEach(s -> {
                if (byKey.putIfAbsent(s.key(), s) != null) {
                    throw new IllegalStateException("Two sample pictures called " + s.key());
                }
            });
            return byKey;
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read the sample pictures", e);
        }
    }

    /** One sample from its file, or null (logged) for a file that is not one: a wrong name, folder or content. */
    private static Sample read(Resource resource) throws IOException {
        String path = resource.getURL().getPath();
        String[] parts = path.split("/");
        ImageType type = FOLDERS.get(parts[parts.length - 2]);
        String file = parts[parts.length - 1];
        String key = file.substring(0, file.length() - ".webp".length());
        byte[] data = resource.getContentAsByteArray();
        int[] size = ImageService.dimensions(data);
        if (type == null || !KEY.matcher(key).matches() || !"image/webp".equals(ImageService.detectContentType(data))
                || size == null) {
            log.warn("Not a sample picture: {}", path);
            return null;
        }
        return new Sample(key, name(key), type, size[0], size[1], data);
    }
}
