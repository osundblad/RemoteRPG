package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** A piece of gear in the campaign's library (armor, an item, an effect), copied onto sheets to be worn or used. */
@Entity
@Table(name = "campaign_gear")
@Getter
@Setter
@NoArgsConstructor
public class CampaignGear {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String name;

    @Convert(converter = GearEffectsConverter.class)
    @Column(nullable = false)
    private GearEffects effects;

    @Column(nullable = false)
    private int sortOrder;

    /**
     * A weapon: it has {@code damage}, e.g. "1T8", copies start at {@code durabilityMax} (null: none), and it is used
     * with the sheet's skill called {@code skill} (null: none).
     */
    @Column(nullable = false)
    private boolean weapon;

    private String damage;

    private Integer durabilityMax;

    private String skill;

    public CampaignGear(UUID sessionId, String name, GearEffects effects, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.effects = effects;
        this.sortOrder = sortOrder;
    }
}
