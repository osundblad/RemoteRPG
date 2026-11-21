package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** A piece of gear in the campaign's library (armor, an item, an effect), copied onto sheets to be worn or used. */
@Getter
@Setter
@NoArgsConstructor
public class CampaignGear {

    private UUID id;

    private UUID sessionId;

    private String name;

    private GearEffects effects;

    private int sortOrder;

    /** Its damage, skill and the durability copies start at; null: not a weapon. */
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
