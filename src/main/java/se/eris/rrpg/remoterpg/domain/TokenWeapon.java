package se.eris.rrpg.remoterpg.domain;

import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** A weapon a token's character has on, with its damage and durability; copied from the sheet. */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class TokenWeapon {

    private String name;

    private WeaponStats stats;
}
