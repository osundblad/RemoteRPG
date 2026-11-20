package se.eris.rrpg.remoterpg.dto;

/** A sign-in with Telegram started on this browser: the nonce to complete it with (see TelegramLogin). */
public record TelegramStart(String nonce) {
}
