package se.eris.rrpg.remoterpg.dto;

/** Corrects a map's turn counter, from 1; who has acted is left alone. */
public record SetTurnCommand(int turn) {
}
