package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.service.GeneratorService.FileKind;
import se.eris.rrpg.remoterpg.store.TextWithoutNul;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipInputStream;

import static se.eris.rrpg.remoterpg.service.GeneratorService.extension;
import static se.eris.rrpg.remoterpg.service.GeneratorService.formName;

/**
 * Reads the files of a table project's upload: magic-item table files and bare tables in .json or .json5, forms, and
 * ZIPs of them. What it finds is only read here; {@link GeneratorService#upload} checks it and saves it.
 */
public final class GeneratorUploads {

    /** The largest table or form file an upload may hold, in bytes, alone or in a ZIP. */
    static final int MAX_FILE_BYTES = 5 * 1024 * 1024;
    /**
     * A ZIP is read up to 2000 table and form files, each up to {@link #MAX_FILE_BYTES}, and 50 MB of them unpacked in
     * all, together with those of the upload's other ZIPs: a ZIP of a few MB may unpack to far more, and what is read
     * is kept until all of the upload is.
     */
    static final Zips.Limits ZIP_LIMITS = new Zips.Limits(2_000, MAX_FILE_BYTES, 50L * 1024 * 1024);
    /** The longest form, in characters; also the longest table kept as uploaded to be fixed. */
    static final int MAX_FORM_CHARS = 200_000;
    /** The folder of a ZIP whose files are forms, whatever their extension. */
    static final String FORMS_FOLDER = "forms/";
    private static final Set<String> FORM_EXTENSIONS = Set.of("yaml", "yml", "txt", "md");
    /**
     * Why a table or form file whose text holds the character NUL is left out: the database cannot store it, and text
     * coming in is refused with it everywhere else too ({@link TextWithoutNul}).
     */
    static final String HOLDS_NUL = "it holds the character NUL, which a table or form may not";

    private final JsonMapper json;
    private final JsonMapper json5;

    GeneratorUploads(JsonMapper json, JsonMapper json5) {
        this.json = json;
        this.json5 = json5;
    }

    /**
     * How large each of the uploaded files is, by name (see {@link #nameOf}), the largest of those of one name: for
     * {@link GeneratorService#requireUpload}, before anything is read into memory.
     */
    public static Map<String, Long> sizesOf(List<MultipartFile> files) {
        Map<String, Long> sizes = new LinkedHashMap<>();
        for (MultipartFile file : files) {
            sizes.merge(nameOf(file), file.getSize(), Math::max);
        }
        return sizes;
    }

    /** What each of the uploaded files holds, by name (see {@link #nameOf}), the last of those of one name. */
    public static Map<String, byte[]> contentsOf(List<MultipartFile> files) throws IOException {
        Map<String, byte[]> contents = new LinkedHashMap<>();
        for (MultipartFile file : files) {
            contents.put(nameOf(file), file.getBytes());
        }
        return contents;
    }

    /**
     * What the .json and .json5 files an earlier upload returned as undecided are, as the uploader chose, by name:
     * tables, forms, or left out (a name in more than one list is the last of them). Each list may be null, for none.
     */
    public static Map<String, FileKind> kindsOf(List<String> tableFiles, List<String> formFiles,
                                                List<String> skipFiles) {
        Map<String, FileKind> kinds = new HashMap<>();
        for (FileKind kind : FileKind.values()) {
            List<String> names = switch (kind) {
                case TABLE -> tableFiles;
                case FORM -> formFiles;
                case SKIP -> skipFiles;
            };
            if (names != null) {
                names.forEach(name -> kinds.put(name, kind));
            }
        }
        return kinds;
    }

    /**
     * An uploaded file's name, without NUL (which the database cannot store); "table.json" for one sent without a
     * name.
     */
    private static String nameOf(MultipartFile file) {
        return file.getOriginalFilename() == null ? "table.json" : file.getOriginalFilename().replace("\0", "");
    }

    /**
     * Reads the files (a ZIP's too) into what they hold, adding to {@code errors} what cannot be read. {@code kinds}
     * says what files that are not clearly tables are.
     */
    Found read(Map<String, byte[]> files, Map<String, FileKind> kinds, List<String> errors) {
        Found found = new Found(kinds);
        Zips.PassedOver passedOver = new Zips.PassedOver(Zips.MAX_PASSED_OVER_BYTES);
        files.forEach((fileName, bytes) -> {
            if (fileName.toLowerCase(Locale.ROOT).endsWith(".zip")) {
                unzip(fileName, bytes, passedOver, found, errors);
            } else if (!readFile(fileName, bytes, false, found, errors)) {
                errors.add(fileName + ": not a table or form file");
            }
        });
        return found;
    }

    /**
     * The tables and forms of an upload, by name.
     */
    static final class Found {
        /**
         * The tables' JSON as it is to be saved, not what is made of it: that takes many times the memory, and all of
         * them are here at once.
         */
        final Map<String, String> tables = new LinkedHashMap<>();
        final Map<String, String> forms = new LinkedHashMap<>();
        /** What the uploader says the files that are not clearly tables are. */
        final Map<String, FileKind> kinds;
        final List<GeneratorUploadResult.Undecided> undecided = new ArrayList<>();
        /** Tables that cannot be used yet, as uploaded, by name. */
        final Map<String, ToFix> toFix = new LinkedHashMap<>();
        /** What the upload's table files may still hold. */
        private final JsonSize.Room room = new JsonSize.Room(JsonSize.TABLES);
        /** What the upload's ZIPs may still unpack to, of the files that are read. */
        private long unpackedLeft = ZIP_LIMITS.totalBytes();

        Found(Map<String, FileKind> kinds) {
            this.kinds = kinds;
        }

        boolean hasTable(String name) {
            return tables.containsKey(name) || toFix.containsKey(name);
        }
    }

    /** An uploaded table that cannot be used yet: its text as uploaded, and why. */
    record ToFix(String text, String problem) {
    }

    /**
     * Reads a table or form file into {@code found}; {@code form} reads it as a form whatever its extension.
     * Returns false for files that are neither.
     */
    private boolean readFile(String fileName, byte[] bytes, boolean form, Found found, List<String> errors) {
        String extension = extension(fileName);
        if (form || FORM_EXTENSIONS.contains(extension)) {
            addForm(fileName, bytes, found, errors);
            return true;
        }
        if (!Json5.EXTENSIONS.contains(extension)) {
            return false;
        }
        FileKind kind = found.kinds.get(fileName);
        if (kind == FileKind.SKIP) {
            return true;
        }
        if (kind == FileKind.FORM) {
            addForm(fileName, bytes, found, errors);
            return true;
        }
        String format = extension.equals("json5") ? "JSON5" : "JSON";
        String text = text(bytes);
        if (TextWithoutNul.holdsNul(text)) {
            errors.add(fileName + ": " + HOLDS_NUL);
            return true;
        }
        if (!found.room.takes(json5, bytes)) {
            errors.add(fileName + ": the table files hold too much to be read at once");
            return true;
        }
        if (!new JsonSize.Room(JsonSize.TABLE).takes(json5, bytes)) {
            errors.add(fileName + ": holds too much for one table");
            return true;
        }
        JsonNode node;
        try {
            node = json5.readTree(bytes);
        } catch (JacksonException e) {
            String invalid = "not valid " + format + " (" + describe(e) + ")";
            if (kind == null && (text.contains("$[") || text.contains("${"))) {
                // A table with a mistake in it, or a form with tags: only the uploader knows.
                found.undecided.add(new GeneratorUploadResult.Undecided(fileName, invalid));
            } else {
                addTableToFix(fileName, text, invalid, found, errors);
            }
            return true;
        }
        JsonNode tableNode = node.has("table") ? node.get("table") : node;
        if (!tableNode.isObject() || !tableNode.has("entries")) {
            if (kind == FileKind.TABLE) {
                addTableToFix(fileName, text, "it has no entries", found, errors);
            } else {
                found.undecided.add(new GeneratorUploadResult.Undecided(fileName,
                        "valid " + format + ", but it has no table entries"));
            }
            return true;
        }
        try {
            TableJson table = json.treeToValue(tableNode, TableJson.class);
            String name = TableJson.tableName(
                    table.name() == null || table.name().isBlank() ? baseName(fileName) : table.name());
            if (found.hasTable(name)) {
                errors.add(fileName + ": another file also has table " + name);
            } else {
                found.tables.put(name, json.writeValueAsString(table.withTableNames().withName(name)));
            }
        } catch (JacksonException e) {
            addTableToFix(fileName, text, "not in the table format (" + describe(e) + ")", found, errors);
        }
        return true;
    }

    /** A table file that cannot be used yet, kept as uploaded and named after the file, to be fixed in the Raw tab. */
    private static void addTableToFix(String fileName, String text, String problem, Found found, List<String> errors) {
        String name = baseName(fileName).strip().replaceAll("[^\\p{L}\\p{N}_]+", "_");
        if (name.isEmpty()) {
            errors.add(fileName + ": " + problem);
        } else if (!keepsToFix(text)) {
            errors.add(fileName + ": " + problem + "; too large to keep");
        } else if (found.hasTable(name)) {
            errors.add(fileName + ": another file also has table " + name);
        } else {
            found.toFix.put(name, new ToFix(text, problem));
        }
    }

    /**
     * A table that cannot be used yet as text, to be fixed; null when that is too large to keep. It is written no
     * further than that: a deep table's lines are mostly indentation, many times what was uploaded.
     */
    @Nullable String textToFix(TableJson table) {
        StringWriter text = new StringWriter() {
            @Override
            public void write(char[] chars, int from, int length) {
                requireRoom(length);
                super.write(chars, from, length);
            }

            @Override
            public void write(String part, int from, int length) {
                requireRoom(length);
                super.write(part, from, length);
            }

            private void requireRoom(int length) {
                if (getBuffer().length() + length > MAX_FORM_CHARS) {
                    throw new TooLong();
                }
            }
        };
        try {
            json.writerWithDefaultPrettyPrinter().without(SerializationFeature.WRAP_EXCEPTIONS)
                    .writeValue(text, table);
            return text.toString();
        } catch (TooLong _) {
            return null;
        }
    }

    /** Stops writing a text that is too large to keep. */
    private static final class TooLong extends RuntimeException {
        TooLong() {
            super(null, null, false, false);
        }
    }

    /** Whether a table that cannot be used yet is small enough to keep as it is, to be fixed: as long as a form. */
    static boolean keepsToFix(String text) {
        return text.length() <= MAX_FORM_CHARS;
    }

    /** Where and why a file did not parse, e.g. "line 3, column 7: Unexpected character ('}')". */
    private static String describe(JacksonException e) {
        String message = e.getOriginalMessage();
        int newline = message.indexOf('\n');
        String first = newline < 0 ? message : message.substring(0, newline);
        return e.getLocation() == null || e.getLocation().getLineNr() < 1
                ? first
                : "line %d, column %d: %s".formatted(e.getLocation().getLineNr(), e.getLocation().getColumnNr(), first);
    }

    private static void addForm(String fileName, byte[] bytes, Found found, List<String> errors) {
        String text = text(bytes);
        if (TextWithoutNul.holdsNul(text)) {
            errors.add(fileName + ": " + HOLDS_NUL);
            return;
        }
        if (text.length() > MAX_FORM_CHARS) {
            errors.add(fileName + ": a form has at most %d characters".formatted(MAX_FORM_CHARS));
            return;
        }
        // The file's own name, without the folders a ZIP or the browser gave it (either kind of slash), checked as a
        // form named by hand is: a name such as "../../x" would otherwise reach the project's download as a path.
        String name;
        try {
            int folders = Math.max(fileName.lastIndexOf('/'), fileName.lastIndexOf('\\'));
            name = formName(fileName.substring(folders + 1));
        } catch (ResponseStatusException e) {
            errors.add(fileName + ": " + e.getReason());
            return;
        }
        if (found.forms.containsKey(name)) {
            errors.add(fileName + ": another file is also called " + name);
        } else {
            found.forms.put(name, text);
        }
    }

    private static String text(byte[] bytes) {
        String text = new String(bytes, StandardCharsets.UTF_8);
        return text.startsWith("\uFEFF") ? text.substring(1) : text;
    }

    private void unzip(String fileName, byte[] bytes, Zips.PassedOver passedOver, Found found, List<String> errors) {
        // A ZIP of a few MB may unpack to far more: what is read of it is bounded in count and size.
        try (ZipInputStream zip = Zips.open(new ByteArrayInputStream(bytes))) {
            // Without NUL, which the database cannot store, as an uploaded file's name (see nameOf), before it is
            // looked at
            Zips.Limits limits = new Zips.Limits(ZIP_LIMITS.files(), ZIP_LIMITS.fileBytes(), found.unpackedLeft);
            Zips.forEachFile(zip, limits, passedOver, path -> isTableOrForm(path.replace("\0", "")),
                    new Zips.FileUse() {
                @Override
                public void use(String path, byte[] content) {
                    found.unpackedLeft -= content.length;
                    String named = path.replace("\0", "");
                    readFile(fileOf(named), content, inForms(named), found, errors);
                }

                @Override
                public void tooManyFiles(int max) {
                    errors.add(fileName + ": only the first %d files were read".formatted(max));
                }

                @Override
                public void tooLarge(String path) {
                    errors.add(path.replace("\0", "") + ": larger than 5 MB");
                }

                @Override
                public void tooLargeUnpacked() {
                    errors.add(fileName + ": larger than %d MB unpacked, with the other ZIP files; the rest was not read"
                            .formatted(ZIP_LIMITS.totalBytes() / 1024 / 1024));
                }
            });
        } catch (IOException | IllegalArgumentException e) {
            // IllegalArgumentException: an entry name that is not valid UTF-8.
            errors.add(fileName + ": not a ZIP file");
        }
    }

    /** Whether the file of a ZIP at {@code path} is read: a table or form file that is not hidden. */
    private static boolean isTableOrForm(String path) {
        String file = fileOf(path);
        if (path.startsWith("__MACOSX/") || file.startsWith(".")) {
            return false;
        }
        return inForms(path) || FORM_EXTENSIONS.contains(extension(file))
                || Json5.EXTENSIONS.contains(extension(file));
    }

    /** The name of the file at {@code path} in a ZIP, without its folders. */
    private static @NonNull String fileOf(String path) {
        return path.substring(path.lastIndexOf('/') + 1);
    }

    /** Whether the file at {@code path} in a ZIP is in a forms folder, so a form whatever its extension. */
    private static boolean inForms(String path) {
        return ("/" + path).contains("/" + FORMS_FOLDER);
    }

    private static String baseName(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return dot > 0 ? fileName.substring(0, dot) : fileName;
    }
}
