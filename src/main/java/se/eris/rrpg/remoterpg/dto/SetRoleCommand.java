package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Role;

/** The owner makes a participant a GM or a player. */
public record SetRoleCommand(Role role) {
}
