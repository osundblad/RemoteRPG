package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.info.BuildProperties;
import se.eris.rrpg.remoterpg.dto.AppVersion;

import java.time.Instant;
import java.util.Optional;
import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;

/** Which build runs, as the jar's build info says, and how the log tells it. */
class AppBuildTests {

    private static final Instant BUILT = Instant.parse("2026-12-15T05:41:23Z");

    /** The build info Maven writes, without its "build." prefix as Spring reads it; a null commit is none at all. */
    private static AppBuild build(String time, String commit) {
        Properties entries = new Properties();
        entries.setProperty("version", "0.0.1-SNAPSHOT");
        if (time != null) {
            entries.setProperty("time", time);
        }
        if (commit != null) {
            entries.setProperty("commit", commit);
        }
        return new AppBuild(Optional.of(new BuildProperties(entries)));
    }

    @Test
    void namesWhenItWasBuiltAndFromWhichCommit() {
        AppBuild build = build(BUILT.toString(), "c570d8df0123456789abcdef0123456789abcdef");

        assertThat(build.version()).contains(new AppVersion(BUILT, "c570d8df0123456789abcdef0123456789abcdef"));
        assertThat(build.describe())
                .isEqualTo("built 2026-12-15T05:41:23Z from commit c570d8df0123456789abcdef0123456789abcdef");
    }

    @Test
    void keepsTheDirtyMarkOfAStageBuildWithChangesNotCommitted() {
        assertThat(build(BUILT.toString(), "c570d8df-dirty").version().map(AppVersion::commit))
                .contains("c570d8df-dirty");
    }

    /** A build given no commit (a development build) names "unknown", pom.xml's default. */
    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {AppBuild.NO_COMMIT, "", "  "})
    void hasNoCommitWhenTheBuildWasGivenNone(String commit) {
        AppBuild build = build(BUILT.toString(), commit);

        assertThat(build.version()).contains(new AppVersion(BUILT, null));
        assertThat(build.describe()).isEqualTo("built 2026-12-15T05:41:23Z, from no known commit");
    }

    @Test
    void isUnknownWithoutBuildInfo_orWithoutItsTime() {
        assertThat(new AppBuild(Optional.empty()).version()).isEmpty();
        assertThat(new AppBuild(Optional.empty()).describe()).isEqualTo("no build info");
        assertThat(build(null, "c570d8df").version()).isEmpty();
    }
}
