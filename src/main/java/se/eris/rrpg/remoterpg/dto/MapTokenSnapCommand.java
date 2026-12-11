package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TokenSnap;

/** Where tokens may be put down on a map: anywhere, on half squares or in the middle of squares. */
public record MapTokenSnapCommand(TokenSnap tokenSnap) {
}
