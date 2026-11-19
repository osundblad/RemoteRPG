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
public class CampaignGear extends NewEntity {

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

    /** Its damage, skill and the durability copies start at; null: not a weapon. */
    @Convert(converter = WeaponStatsConverter.class)
    @Column(name = "weapon_stats")
    private WeaponStats weapon;

    public boolean isWeapon() {
        return weapon != null;
    }

    public CampaignGear(UUID sessionId, String name, GearEffects effects, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.effects = effects;
        this.sortOrder = sortOrder;
    }
}
