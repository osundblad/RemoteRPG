package se.eris.rrpg.remoterpg.domain;

import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** A hit location (or Total HP) of a token's character that is below its max HP; copied from the sheet. */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class TokenWound {

    private String name;

    private int currentHp;

    private int maxHp;
}
