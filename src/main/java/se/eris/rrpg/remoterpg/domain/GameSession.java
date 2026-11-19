package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "game_session")
@Getter
@Setter
@NoArgsConstructor
public class GameSession extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false, unique = true)
    private String joinCode;

    /** The GM's options for the campaign; replaced as a whole when one changes. */
    @Convert(converter = CampaignRulesConverter.class)
    @Column(nullable = false)
    private CampaignRules rules = CampaignRules.DEFAULT;

    @Column(nullable = false)
    private Instant createdAt;

    /** The user who owns the campaign (see AccessControl.md); null for a campaign nobody signed in created. */
    private UUID ownerUserId;

    public GameSession(String name, String joinCode) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.joinCode = joinCode;
        this.createdAt = Instant.now();
    }
}
