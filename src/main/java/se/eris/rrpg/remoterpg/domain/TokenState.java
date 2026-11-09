package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** A campaign state a token is in; {@code turnsLeft} is null when it lasts until cleared. */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class TokenState {

    @Column(nullable = false)
    private UUID stateId;

    private Integer turnsLeft;
}
