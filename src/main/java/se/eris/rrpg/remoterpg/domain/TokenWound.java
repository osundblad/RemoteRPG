package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** A hit location (or Total HP) of a token's character that is below its max HP; copied from the sheet. */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class TokenWound {

    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private int currentHp;

    @Column(nullable = false)
    private int maxHp;
}
