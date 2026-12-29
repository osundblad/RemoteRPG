package se.eris.rrpg.remoterpg.domain;

/** Who a party on a travel map is of. */
public enum TravelPartyKind {
    /** The players' PCs, or some of them: it travels, explores and has the time pass. */
    PLAYERS,
    /** NPCs of the GM's: it is only put somewhere, explores nothing, and the players see it where they have explored. */
    NPC
}
