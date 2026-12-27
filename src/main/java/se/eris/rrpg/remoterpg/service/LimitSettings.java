package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The limits a superadmin has changed, so that something people overdo can be stopped without a new version of the app.
 * Kept in the database ({@code server_limits}) as one JSON object of those that differ from the default, so that the
 * others follow the app's defaults as they change; {@link Limits} has them in memory (one instance, see CLAUDE.md),
 * read before the server takes its first request.
 */
@Slf4j
@Service
public class LimitSettings implements SmartInitializingSingleton {

    private static final Map<String, Limit> BY_KEY = Arrays.stream(Limit.values())
            .collect(Collectors.toUnmodifiableMap(Limit::key, Function.identity()));

    /** A limit that was changed, and from what to what. */
    public record Change(@NonNull String key, long from, long to) {
    }

    private final JdbcTemplate jdbc;
    /** The connections come with auto-commit off (see application.yaml): a change is written in a transaction. */
    private final TransactionTemplate transaction;
    private final JsonMapper json;
    private final Limits limits;

    public LimitSettings(JdbcTemplate jdbc, PlatformTransactionManager transactions, JsonMapper json, Limits limits) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactions);
        this.json = json;
        this.limits = limits;
    }

    @Override
    public void afterSingletonsInstantiated() {
        read();
    }

    /**
     * Puts the stored limits in force. One the app no longer has is passed over, and one past what it can now be set to
     * is brought within that; with a text that cannot be read, all are the default, and the log says so.
     */
    synchronized void read() {
        String stored = transaction.execute(_ -> jdbc.queryForObject(
                "select changed from server_limits where id = 1", String.class));
        Map<Limit, Long> values = new EnumMap<>(Limit.class);
        try {
            for (Map.Entry<String, JsonNode> entry : json.readTree(stored).properties()) {
                Limit limit = BY_KEY.get(entry.getKey());
                if (limit != null && entry.getValue().isIntegralNumber() && entry.getValue().canConvertToLong()) {
                    values.put(limit, entry.getValue().longValue());
                }
            }
        } catch (JacksonException e) {
            log.error("The changed limits cannot be read, so the defaults are in force", e);
        }
        limits.change(values);
    }

    /**
     * Changes the limits given, by their keys, leaving the others as they are; null sets one back to its default. All
     * or nothing: 400 for a key there is no limit of, or a value outside what the limit can be set to. Returns those
     * whose value in force became another.
     * <p>
     * {@code was} is the value in force the caller last saw of each: 409 when one is another by now, so that nobody
     * undoes unseen what somebody else has just done. Null when they saw none (a change made without the page).
     */
    public synchronized @NonNull List<Change> change(@Nullable Map<String, @Nullable Long> wanted,
                                                     @Nullable Map<String, @Nullable Long> was) {
        if (wanted == null || wanted.isEmpty()) {
            throw Errors.badRequest("Choose a limit to change");
        }
        Map<Limit, Limits.Values> before = limits.all();
        Map<Limit, Long> values = new EnumMap<>(Limit.class);
        before.forEach((limit, now) -> values.put(limit, now.current()));
        wanted.forEach((key, value) -> {
            Limit limit = BY_KEY.get(key);
            if (limit == null) {
                throw Errors.badRequest("There is no such limit");
            }
            Limits.Values now = before.get(limit);
            long to = value == null ? now.byDefault() : value;
            if (to < now.min() || to > now.max()) {
                throw Errors.badRequest("The limit %s can be from %d to %d".formatted(key, now.min(), now.max()));
            }
            values.put(limit, to);
        });
        if (was != null && wanted.keySet().stream()
                .anyMatch(key -> !Objects.equals(was.get(key), before.get(BY_KEY.get(key)).current()))) {
            throw Errors.conflict("Somebody else changed these limits meanwhile, so nothing was saved");
        }
        values.entrySet().removeIf(value -> before.get(value.getKey()).byDefault() == value.getValue());

        Map<String, Long> stored = new TreeMap<>();
        values.forEach((limit, value) -> stored.put(limit.key(), value));
        transaction.executeWithoutResult(_ -> jdbc.update("update server_limits set changed = ? where id = 1",
                json.writeValueAsString(stored)));
        limits.change(values);

        List<Change> changes = new ArrayList<>();
        limits.all().forEach((limit, now) -> {
            long from = before.get(limit).current();
            if (from != now.current()) {
                changes.add(new Change(limit.key(), from, now.current()));
            }
        });
        return changes;
    }
}
