package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * The form a library creature rolls instead of having a fixed sheet: {@code name}, the form's stored name with its
 * extension ({@code orch normal.yaml}), in the table project {@code projectId}, one the campaign links to. Each NPC
 * added from the creature gets the form filled in anew.
 */
public record CreatureForm(UUID projectId, String name) {
}
