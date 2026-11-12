package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** A weapon a token's character has on, with its damage and durability; copied from the sheet. */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class TokenWeapon {

    @Column(nullable = false)
    private String name;

    @Convert(converter = WeaponStatsConverter.class)
    @Column(nullable = false)
    private WeaponStats stats;
}
