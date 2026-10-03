package se.eris.rrpg.remoterpg.dto;

/** {@code name} may be empty; the server then picks "Map N". */
public record AddMapCommand(String name) {
}
