package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Completes a sign-in with Telegram: the nonce the browser got when it started it, and the fields Telegram's login page
 * gave ({@code result}), as Telegram signed them.
 */
public record TelegramSignIn(String nonce, Result result) {

    /**
     * The fields Telegram's login page gives, as it names them: the user's id and the time they signed in (epoch
     * seconds) as numbers, the rest as text, and the hash Telegram signed the others with. Only these are read, so
     * a body cannot make the server build anything larger than they are; anything else is left out, and is not signed
     * either.
     */
    public record Result(Long id,
                         @JsonProperty("first_name") String firstName,
                         @JsonProperty("last_name") String lastName,
                         String username,
                         @JsonProperty("photo_url") String photoUrl,
                         @JsonProperty("auth_date") Long authDate,
                         String hash) {
    }
}
