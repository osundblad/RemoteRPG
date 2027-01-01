package se.eris.rrpg.remoterpg.store;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;

/** The text of a file with what could not be written ({@link Unwritten}), which is only written and read in pieces. */
final class UnwrittenText {

    private UnwrittenText() {
    }

    static String toJson(Unwritten unwritten) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        unwritten.writeTo(out);
        return out.toString(StandardCharsets.UTF_8);
    }

    static Unwritten fromJson(String text) {
        try {
            return Unwritten.readFrom(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    static UnwrittenFiles.Content of(String text) {
        return out -> out.write(text.getBytes(StandardCharsets.UTF_8));
    }
}
