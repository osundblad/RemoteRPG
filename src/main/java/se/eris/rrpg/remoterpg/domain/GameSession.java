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

    /** The user who owns the campaign (see AccessControl.md); null for a campaign nobody signed in created. */
    private @Nullable UUID ownerUserId;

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

    /** Whether the participant is the campaign's owner: their user owns it. */
    public boolean isOwnedBy(Participant participant) {
        return participant.getUserId() != null && participant.getUserId().equals(ownerUserId);
    }
}
