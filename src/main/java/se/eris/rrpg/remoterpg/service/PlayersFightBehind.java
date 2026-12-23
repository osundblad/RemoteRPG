package se.eris.rrpg.remoterpg.service;

import java.util.UUID;

/**
 * A player loaded the board with an older fight on the map than the one committed now (published by
 * {@link PlayersFights#loaded}): the players are sent the fight as it is now, when it is not what they have, once the
 * load is over (it comes to the loading player after the board, which their client holds the events for).
 */
public record PlayersFightBehind(UUID sessionId, UUID mapId) {
}
