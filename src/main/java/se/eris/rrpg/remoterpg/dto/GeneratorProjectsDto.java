package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * The caller's own table projects. {@code canOwn} is false for a game master without a Google sign-in (when the
 * server asks for one): they may only use public projects.
 */
public record GeneratorProjectsDto(boolean canOwn, List<GeneratorProjectDto> projects) {
}
