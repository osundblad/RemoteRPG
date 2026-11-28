package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TokenSnap;

/**
 * The payload of the settings command: the campaign rules the GM changes, each null when it stays as it is. A client
 * sends only what it changes, so two changes made one after the other, before the first has come back, cannot undo
 * each other (as two complete settings, each made from the rules before both, would).
 */
public record SettingsChange(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                             Integer doorThickness, TokenSnap tokenSnap, Integer mediumWallThickness,
                             Integer thickWallThickness) {

    /** A change that leaves the wall thicknesses as they are. */
    public SettingsChange(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                          Integer doorThickness, TokenSnap tokenSnap) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, doorThickness, tokenSnap, null, null);
    }
}
