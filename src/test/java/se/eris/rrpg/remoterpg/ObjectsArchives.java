package se.eris.rrpg.remoterpg;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Objects archives, as the object generator page makes them, for tests that import objects. */
final class ObjectsArchives {

    /** Just the PNG signature and two bytes: enough to pass the content check. */
    static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0};

    private ObjectsArchives() {
    }

    /** A zip of the given files. */
    static byte[] zip(Map<String, byte[]> files) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            for (Map.Entry<String, byte[]> file : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getKey()));
                zip.write(file.getValue());
                zip.closeEntry();
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    /** An archive of the objects (the JSON list of objects.json) and a stand-in PNG at each of {@code images}. */
    static byte[] of(String objectsJson, String... images) {
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("objects.json", ("{\"format\":\"rrpg-objects\",\"version\":1,\"objects\":" + objectsJson + "}")
                .getBytes(StandardCharsets.UTF_8));
        for (String image : images) {
            files.put(image, PNG);
        }
        return zip(files);
    }
}
