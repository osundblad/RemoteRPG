package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Where a library creature's form was copied from: the form called {@code name} (its stored name, with its extension,
 * as {@code orch normal.yaml}) of the table project {@code projectId}. For showing only: the creature keeps its own
 * copy, which changes neither with the project nor when it is gone.
 */
public record CreatureSource(UUID projectId, String name) {
}
