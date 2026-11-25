package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: how far a token sees, and how far of that in the dark (null keeps what it is). */
public record SetVisionCommand(UUID tokenId, int visionRadius, Integer darkSight) {

    public SetVisionCommand(UUID tokenId, int visionRadius) {
        this(tokenId, visionRadius, null);
    }
}
