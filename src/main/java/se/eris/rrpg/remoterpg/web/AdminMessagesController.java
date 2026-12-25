package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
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
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * The messages the server's bot sends an admin or superadmin on Telegram, each their own, on the Users page: whether
 * they are told when the database is away, and a message to try whether they arrive.
 */
@RestController
@RequestMapping("/api/admin/messages")
public class AdminMessagesController {

    /** How long after a test message the same admin may send the next: the bot's other messages wait for no flood. */
    static final Duration TEST_GAP = Duration.ofSeconds(10);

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
    private final LongSupplier millis;
    /** When each admin last sent one: as many as there are admins. */
    private final Map<UUID, Long> tested = new ConcurrentHashMap<>();

    @Autowired
    public AdminMessagesController(Authorization authorization, UserAccess access, Users users,
                                   UserSettingsService settings, TelegramMessages telegram) {
        this(authorization, access, users, settings, telegram, () -> System.nanoTime() / 1_000_000);
    }

    AdminMessagesController(Authorization authorization, UserAccess access, Users users,
                            UserSettingsService settings, TelegramMessages telegram, LongSupplier millis) {
        this.millis = millis;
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
        UUID me = me(principal, request);
        String chat = users.onTelegram(me).chat();
        if (chat == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Add Telegram to your ways to sign in first");
        }
        if (!mayTest(me)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Wait ten seconds before you send another test message");
        }
        return new Tried(telegram.sendOnce(chat, TEST).join());
    }

    private boolean mayTest(UUID me) {
        long now = millis.getAsLong();
        boolean[] may = {false};
        tested.compute(me, (_, last) -> {
            may[0] = last == null || now - last >= TEST_GAP.toMillis();
            return may[0] ? Long.valueOf(now) : last;
        });
        return may[0];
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
