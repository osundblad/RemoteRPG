package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.LimitSettings;
import se.eris.rrpg.remoterpg.service.Limits;
import tools.jackson.databind.JsonNode;

import java.security.Principal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The server's limits with what each can be set to: the admins see them, and a superadmin changes them (see
 * AccessControl.md). Each change is a line in the server's log that says who made it, by their user id.
 */
@Slf4j
@RestController
public class AdminLimitsController {

    /**
     * The limits to change, by their keys; null sets one back to its default. {@code was} is what the page showed for
     * each, so that one somebody else changed since is not changed back unseen.
     */
    public record LimitsChange(@Nullable Map<String, @Nullable JsonNode> values,
                               @Nullable Map<String, @Nullable JsonNode> was) {
    }

    private final Limits limits;
    private final LimitSettings settings;
    private final Authorization authorization;
    private final UserAccess users;

    public AdminLimitsController(Limits limits, LimitSettings settings, Authorization authorization,
                                 UserAccess users) {
        this.limits = limits;
        this.settings = settings;
        this.authorization = authorization;
        this.users = users;
    }

    @GetMapping("/api/admin/limits")
    public @NonNull List<Limits.Values> limits(Principal principal) {
        authorization.requireServerAdmin(principal);
        return List.copyOf(limits.all().values());
    }

    /** Changes some limits, leaving the others; returns them all. */
    @PatchMapping("/api/admin/limits")
    public @NonNull List<Limits.Values> change(@RequestBody LimitsChange body, Principal principal,
                                               HttpServletRequest request) {
        authorization.requireSuperadmin(principal);
        // Looked up before the change, so that none is made without its line
        String by = users.currentUserId(request).map(UUID::toString).orElse("unknown");
        settings.change(wholeNumbers(body.values()), wholeNumbers(body.was())).forEach(change ->
                log.info("Limit {} changed from {} to {} by user {}", change.key(), change.from(), change.to(), by));
        return List.copyOf(limits.all().values());
    }

    /** The values as numbers, null for null; 400 for anything else, so that nothing is rounded or taken for null. */
    private static @Nullable Map<String, @Nullable Long> wholeNumbers(@Nullable Map<String, @Nullable JsonNode> given) {
        if (given == null) {
            return null;
        }
        Map<String, @Nullable Long> numbers = new HashMap<>();
        given.forEach((key, value) -> {
            if (value != null && !value.isNull() && !(value.isIntegralNumber() && value.canConvertToLong())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A limit is a whole number");
            }
            numbers.put(key, value == null || value.isNull() ? null : (Long) value.longValue());
        });
        return numbers;
    }
}
