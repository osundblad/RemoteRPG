package se.eris.rrpg.remoterpg;

import org.jspecify.annotations.Nullable;
import org.junit.platform.launcher.LauncherSession;
import org.junit.platform.launcher.LauncherSessionListener;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Makes the tests' temporary folder ({@code java.io.tmpdir}) before the first test, when it is missing: Maven gives the
 * tests a folder of the build's own, one for each JVM they run in ({@code target/test-tmp/1} and so on, see the
 * surefire plugin in {@code pom.xml}), which a clean build has not made yet, and the server cannot start without it.
 * Registered in {@code META-INF/services/org.junit.platform.launcher.LauncherSessionListener}, so that it runs however
 * the tests are started (Maven, the IDE).
 */
public class TestTemporaryFolder implements LauncherSessionListener {

    @Override
    public void launcherSessionOpened(LauncherSession session) {
        Path folder = Path.of(System.getProperty("java.io.tmpdir"));
        checkOwn(folder, System.getProperty("rrpg.test-jvm"));
        make(folder);
    }

    /**
     * Stops the run when the folder is not that of this JVM, told by its number, which Maven gives (null in the IDE):
     * the tests would count the files of another JVM's server. Asked in every JVM, as a test runs in one of them only.
     */
    static void checkOwn(Path folder, @Nullable String jvm) {
        if (jvm != null && !folder.endsWith(jvm)) {
            throw new IllegalStateException("The tests' temporary folder " + folder + " is not that of test JVM "
                    + jvm);
        }
    }

    /** Makes the folder, and those it is in, when they are missing. */
    static void make(Path folder) {
        try {
            Files.createDirectories(folder);
        } catch (IOException e) {
            throw new UncheckedIOException("The tests' temporary folder cannot be made: " + folder, e);
        }
    }
}
