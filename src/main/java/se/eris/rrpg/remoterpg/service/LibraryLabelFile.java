package se.eris.rrpg.remoterpg.service;

import tools.jackson.databind.json.JsonMapper;

import java.util.List;

/**
 * The file in an archive of library pictures that tells what a picture's own file cannot: the name it has in the
 * library, of which a file name keeps only some characters, and its labels. The library page reads it when the archive
 * is uploaded, on this server or another ({@code frontend/src/app/library/label-file.ts}). The pictures themselves say
 * nothing of their labels, so one passed on gives none away.
 *
 * @param format   always {@link #FORMAT}, which tells such a file from any other JSON
 * @param pictures the pictures in the archive that the file knows, in the archive's order
 */
record LibraryLabelFile(String format, List<Picture> pictures) {

    /** What the file is called in the archive. */
    static final String NAME = "library-labels.json";
    /** Says what the file is; another number when it is written another way. */
    static final String FORMAT = "remoterpg-library-1";

    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** A picture in the archive: its file there, its name in the library and the names of its labels. */
    record Picture(String file, String name, List<String> labels) {
    }

    /** The file's bytes for these pictures. */
    static byte[] of(List<Picture> pictures) {
        return JSON.writeValueAsBytes(new LibraryLabelFile(FORMAT, pictures));
    }
}
