package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;

/**
 * Which build of RemoteRPG the server runs: when it was built, and the git commit it was built from, with "-dirty"
 * when stage built it with changes not yet committed (see deploy-stage.sh). {@code commit} is null for a build that
 * names none, such as a development build.
 */
public record AppVersion(Instant builtAt, String commit) {
}
