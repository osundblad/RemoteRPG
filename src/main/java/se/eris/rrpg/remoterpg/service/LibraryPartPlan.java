package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.LibraryPartDto;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Shares out the image library's pictures among the archives it is downloaded as, in the order they are added: each of
 * at most as many pictures as one download takes, and of at most {@link #MAX_BYTES} unless a single picture is larger.
 */
public final class LibraryPartPlan {

    /**
     * The most one archive holds: the browser keeps each in memory until it is saved, and a slow connection must get it
     * within a download's time.
     */
    public static final long MAX_BYTES = 200L * 1024 * 1024;

    private final List<LibraryPartDto> full = new ArrayList<>();
    private List<UUID> ids = new ArrayList<>();
    private List<String> samples = new ArrayList<>();
    private long size;
    private final long mostPictures;

    /** Archives of at most {@code mostPictures} pictures each. */
    public LibraryPartPlan(long mostPictures) {
        this.mostPictures = mostPictures;
    }

    /** One of the library's own pictures, of this many bytes. */
    public void addPicture(UUID id, long bytes) {
        makeRoomFor(bytes);
        ids.add(id);
    }

    /** A sample by its key, of this many bytes. */
    public void addSample(String key, long bytes) {
        makeRoomFor(bytes);
        samples.add(key);
    }

    /** The archives; none for a library with no pictures. */
    public List<LibraryPartDto> parts() {
        List<LibraryPartDto> parts = new ArrayList<>(full);
        if (count() > 0) {
            parts.add(new LibraryPartDto(List.copyOf(ids), List.copyOf(samples), size));
        }
        return parts;
    }

    private void makeRoomFor(long bytes) {
        if (count() == mostPictures || count() > 0 && size + bytes > MAX_BYTES) {
            full.add(new LibraryPartDto(List.copyOf(ids), List.copyOf(samples), size));
            ids = new ArrayList<>();
            samples = new ArrayList<>();
            size = 0;
        }
        size += bytes;
    }

    private int count() {
        return ids.size() + samples.size();
    }
}
