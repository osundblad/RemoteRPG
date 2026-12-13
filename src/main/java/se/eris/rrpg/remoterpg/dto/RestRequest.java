package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** The GM gives the PCs on a map one of the campaign's rests, by its name. */
public record RestRequest(String rest, UUID mapId) {
}
