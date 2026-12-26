package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * A campaign. Kept in memory with the rest of its play state (see {@code CampaignStore}), whose changes are made one at
 * a time, in the campaign's turn, so a new join code is not undone by a rename that read the old one.
 */
@Getter
@Setter
@NoArgsConstructor
public class GameSession {

    private UUID id;

    private String name;

    private String joinCode;

    /** The GM's options for the campaign; replaced as a whole when one changes. */
    private CampaignRules rules = CampaignRules.DEFAULT;

    /** The campaign's in-game time; changed with play, so kept apart from the rules. */
    private GameTime time = GameTime.DEFAULT;

    /** How the campaign's sheets are laid out (see SheetLayouts); null for the default layout. */
    private @Nullable SheetLayoutNode sheetLayout;

    /** How the Sheet panel shows them; null for as the full sheet does. */
    private @Nullable SheetLayoutNode sheetPanelLayout;

    private Instant createdAt;

    /**
     * The user who owns the campaign (see AccessControl.md); null for a campaign nobody signed in created, and for one
     * whose owner left it to those in it.
     */
    private @Nullable UUID ownerUserId;

    /** When its owner deleted their account and left it to those in it; null while it has one, or never had. */
    private @Nullable Instant ownerLeftAt;

    /**
     * The user the owner offers the campaign to, a GM of it, until they answer (see AccessControl.md); null while it is
     * offered to nobody.
     */
    private @Nullable UUID offeredToUserId;

    /** When it was deleted, while it waits in the trash (see CampaignTrash); null while it is not there. */
    private @Nullable Instant trashedAt;

    /** Whether an admin of the server deleted it, rather than its owner: then only an admin restores it. */
    private boolean trashedByAdmin;

    public GameSession(String name, String joinCode) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.joinCode = joinCode;
        this.createdAt = Instant.now();
    }

    /** Gives the campaign to the user. Whatever offer of it was waiting is over: it was the earlier owner's. */
    public void setOwnerUserId(@Nullable UUID ownerUserId) {
        this.ownerUserId = ownerUserId;
        this.ownerLeftAt = null;
        this.offeredToUserId = null;
    }

    /** Leaves the campaign without an owner, from {@code at} on: theirs deleted their account, but not the campaign. */
    public void leaveWithoutOwner(Instant at) {
        setOwnerUserId(null);
        this.ownerLeftAt = at;
    }

    /** Whether the campaign is offered to the participant: to their user, and as a GM of it. */
    public boolean isOfferedTo(Participant participant) {
        return offeredToUserId != null && offeredToUserId.equals(participant.getUserId())
                && participant.getRole() == Role.GM;
    }

    /** Whether the participant is the campaign's owner: their user owns it. */
    public boolean isOwnedBy(Participant participant) {
        return participant.getUserId() != null && participant.getUserId().equals(ownerUserId);
    }
}
