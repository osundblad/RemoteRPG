package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.TelegramMessages;
import se.eris.rrpg.remoterpg.service.TelegramMessages.Sent;
import se.eris.rrpg.remoterpg.service.UserSettingsService;
import se.eris.rrpg.remoterpg.service.Users;

import java.security.Principal;
import java.util.UUID;

/**
 * The messages the server's bot sends an admin or superadmin on Telegram, each their own, on the Users page: whether
 * they are told when the database is away, and a message to try whether they arrive.
 */
@RestController
@RequestMapping("/api/admin/messages")
public class AdminMessagesController {

    static final String TEST = "Test from RemoteRPG: messages to you arrive.";

    /**
     * An admin's messages.
     *
     * @param bot       whether the server has a bot to send them
     * @param connected whether the admin has Telegram as a way to sign in, so that the bot can write to them
     * @param outages   whether they want to be told when the database is away
     */
    public record Messages(boolean bot, boolean connected, boolean outages) {
    }

    /** What the admin chooses. */
    public record Choice(boolean outages) {
    }

    /** What became of the test message. */
    public record Tried(@NonNull Sent sent) {
    }

    private final Authorization authorization;
    private final UserAccess access;
    private final Users users;
    private final UserSettingsService settings;
    private final TelegramMessages telegram;

    public AdminMessagesController(Authorization authorization, UserAccess access, Users users,
                                   UserSettingsService settings, TelegramMessages telegram) {
        this.authorization = authorization;
        this.access = access;
        this.users = users;
        this.settings = settings;
        this.telegram = telegram;
    }

    @GetMapping
    public @NonNull Messages get(Principal principal, HttpServletRequest request) {
        return messages(me(principal, request));
    }

    @PutMapping
    public @NonNull Messages choose(@RequestBody Choice choice, Principal principal, HttpServletRequest request) {
        UUID me = me(principal, request);
        settings.saveOutageMessages(me, choice.outages());
        return messages(me);
    }

    /** Sends the admin a message now, and says once Telegram has answered. */
    @PostMapping("/test")
    public @NonNull Tried test(Principal principal, HttpServletRequest request) {
        String chat = users.onTelegram(me(principal, request)).chat();
        if (chat == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Add Telegram to your ways to sign in first");
        }
        return new Tried(telegram.sendOnce(chat, TEST).join());
    }

    private Messages messages(UUID me) {
        Users.OnTelegram mine = users.onTelegram(me);
        return new Messages(telegram.enabled(), mine.chat() != null, mine.outageMessages());
    }

    private UUID me(Principal principal, HttpServletRequest request) {
        authorization.requireServerAdmin(principal);
        return access.currentUserId(request)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first"));
    }
}
