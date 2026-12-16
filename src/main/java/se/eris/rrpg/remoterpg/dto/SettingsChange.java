package se.eris.rrpg.remoterpg.dto;

/**
 * The payload of the settings command: the campaign rules the GM changes, each null when it stays as it is. A client
 * sends only what it changes, so two changes made one after the other, before the first has come back, cannot undo
 * each other (as two complete settings, each made from the rules before both, would).
 */
public record SettingsChange(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                             Integer doorThickness, Integer mediumWallThickness, Integer thickWallThickness,
                             Boolean safetyCard, Boolean playersFrozen) {

    /** A change that leaves the wall thicknesses and the safety card as they are. */
    public SettingsChange(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                          Integer doorThickness) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, doorThickness, null, null);
    }

    /** A change that leaves the players' freeze as it is. */
    public SettingsChange(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                          Integer doorThickness, Integer mediumWallThickness, Integer thickWallThickness,
                          Boolean safetyCard) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, doorThickness, mediumWallThickness, thickWallThickness,
                safetyCard, null);
    }

    /** A change that leaves the safety card and the players' freeze as they are. */
    public SettingsChange(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                          Integer doorThickness, Integer mediumWallThickness, Integer thickWallThickness) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, doorThickness, mediumWallThickness, thickWallThickness,
                null, null);
    }
}
