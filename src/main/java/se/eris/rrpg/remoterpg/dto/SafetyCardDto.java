package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * A safety card someone played: what it asks for, and its id for the GM's Got it. It never says who played it, nor
 * does anything the server keeps or sends.
 */
public record SafetyCardDto(UUID id, SafetyCardKind kind) {
}
