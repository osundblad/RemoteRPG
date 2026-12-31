package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.BoardTool;

import java.util.Map;

/**
 * The payload of the settings command: the campaign rules the GM changes, each null when it stays as it is. A client
 * sends only what it changes, so two changes made one after the other, before the first has come back, cannot undo
 * each other (as two complete settings, each made from the rules before both, would). {@code tools} turns tools of
 * the board on (true) or off (false), each one given, and leaves the others as they are.
 */
public record SettingsChange(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                             Integer doorThickness, Integer mediumWallThickness, Integer thickWallThickness,
                             Boolean safetyCard, Boolean playersFrozen, Map<BoardTool, Boolean> tools,
                             Integer tokenPictureSize) {

    /** A change that leaves the tools of the board and the size of token pictures as they are. */
    public SettingsChange(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                          Integer doorThickness, Integer mediumWallThickness, Integer thickWallThickness,
                          Boolean safetyCard, Boolean playersFrozen) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, doorThickness, mediumWallThickness, thickWallThickness,
                safetyCard, playersFrozen, null, null);
    }

    /** A change of the tools of the board alone. */
    public static SettingsChange ofTools(Map<BoardTool, Boolean> tools) {
        return new SettingsChange(null, null, null, null, null, null, null, null, tools, null);
    }

    /** A change of the size of the pictures uploaded for tokens alone. */
    public static SettingsChange ofTokenPictureSize(Integer size) {
        return new SettingsChange(null, null, null, null, null, null, null, null, null, size);
    }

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
