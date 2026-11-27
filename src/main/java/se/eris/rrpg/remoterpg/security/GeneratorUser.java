package se.eris.rrpg.remoterpg.security;

/**
 * Who works with table projects in a request: their campaign login, and the owner of the projects they may change
 * (see {@link GeneratorOwner#of}; null when they may own none).
 */
public record GeneratorUser(ParticipantPrincipal actor, String owner) {
}
