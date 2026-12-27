package se.eris.rrpg.remoterpg.repository;

import java.util.UUID;

/** How many of something a tables project has. */
public record InProject(UUID projectId, long count) {
}
