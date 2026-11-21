package se.eris.rrpg.remoterpg.domain;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** A campaign state a token is in; {@code turnsLeft} is null when it lasts until cleared. */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class TokenState {

    private UUID stateId;

    private Integer turnsLeft;
}
