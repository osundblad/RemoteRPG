package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** A weapon a token's character has on, with its damage and durability (null: none); copied from the sheet. */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class TokenWeapon {

    @Column(nullable = false)
    private String name;

    private String damage;

    private Integer durability;

    private Integer durabilityMax;
}
