package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * A new campaign: its name, and the GM's name when they are a guest (a signed-in user's display name is used).
 * {@code tools} are the tools of the board a guest's campaign starts with, kept in their browser (names of no tool left
 * out; null for the first defaults); a signed-in user's campaign starts with those of their account instead, so it is
 * ignored for them.
 */
public record CreateSessionRequest(@NotBlank @Size(max = 100) String sessionName,
                                   @Size(max = 100) String displayName,
                                   @ShortList(max = 32, maxLength = 32, nulls = true) List<String> tools) {

    /** A new campaign whose tools are its creator's defaults. */
    public CreateSessionRequest(String sessionName, String displayName) {
        this(sessionName, displayName, null);
    }
}
