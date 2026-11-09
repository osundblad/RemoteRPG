package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** A ping on a map: who pointed, where, and whether everybody's view is pulled there. Never stored. */
public record PingDto(UUID participantId, double x, double y, boolean pull) {
}
