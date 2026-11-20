package se.eris.rrpg.remoterpg.dto;

import java.util.Map;

/**
 * Completes a sign-in with Telegram: the nonce the browser got when it started it, and the fields Telegram's login page
 * gave ({@code result}), as Telegram signed them.
 */
public record TelegramSignIn(String nonce, Map<String, Object> result) {
}
