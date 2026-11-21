package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ZipsTests {

    private static byte[] zip(String... names) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (String name : names) {
                zip.putNextEntry(new ZipEntry(name));
                zip.write(name.getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    @Test
    void opensAZip_readingItFromItsFirstByte() throws IOException {
        try (ZipInputStream zip = Zips.open(new ByteArrayInputStream(zip("a.txt", "b.txt")))) {
            assertThat(zip.getNextEntry().getName()).isEqualTo("a.txt");
            assertThat(new String(zip.readAllBytes(), StandardCharsets.UTF_8)).isEqualTo("a.txt");
            assertThat(zip.getNextEntry().getName()).isEqualTo("b.txt");
            assertThat(zip.getNextEntry()).isNull();
        }
    }

    @Test
    void opensAnEmptyZip() throws IOException {
        try (ZipInputStream zip = Zips.open(new ByteArrayInputStream(zip()))) {
            assertThat(zip.getNextEntry()).isNull();
        }
    }

    @Test
    void refusesWhatDoesNotStartAsAZipDoes_whichZipInputStreamReadsAsAnEmptyArchive() {
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};

        assertThatThrownBy(() -> Zips.open(new ByteArrayInputStream(png))).isInstanceOf(ZipException.class);
        assertThatThrownBy(() -> Zips.open(new ByteArrayInputStream("PK".getBytes(StandardCharsets.UTF_8))))
                .isInstanceOf(ZipException.class);
        assertThatThrownBy(() -> Zips.open(new ByteArrayInputStream(new byte[0]))).isInstanceOf(ZipException.class);
    }
}
