package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.config.SchedulingConfig;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.store.StoreProperties;

import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The campaigns whose changes have waited to be saved for much longer than they should, as when the database is away:
 * their game masters are told since when, and told again once all of it is saved. Play goes on meanwhile, but what is
 * not saved is lost if the server stops without a word.
 */
@Service
public class UnsavedCampaigns {

    /** How long something waits before the game masters are told, */
    static final Duration TELL_AFTER = Duration.ofMinutes(2);
    /** and at least so many times the delay every change waits, should that be set long. */
    private static final int DELAYS = 4;

    private final DelayedWrites writes;
    private final ApplicationEventPublisher events;
    private final Duration tellAfter;
    /** The campaigns whose game masters have been told, and since when nothing is saved. */
    private final Map<UUID, Instant> told = new ConcurrentHashMap<>();

    @Autowired
    public UnsavedCampaigns(DelayedWrites writes, ApplicationEventPublisher events, StoreProperties properties) {
        this(writes, events, tellAfter(properties.flushDelay()));
    }

    UnsavedCampaigns(DelayedWrites writes, ApplicationEventPublisher events, Duration tellAfter) {
        this.writes = writes;
        this.events = events;
        this.tellAfter = tellAfter;
    }

    static Duration tellAfter(Duration flushDelay) {
        Duration delays = flushDelay.multipliedBy(DELAYS);
        return delays.compareTo(TELL_AFTER) > 0 ? delays : TELL_AFTER;
    }

    /** Since when nothing done in the campaign has been saved, as its game masters were told; null when it is. */
    public @Nullable Instant since(UUID sessionId) {
        return told.get(sessionId);
    }

    /** Since when the longest of them is not saved, as their game masters were told; null when all campaigns are. */
    public @Nullable Instant longest() {
        return told.values().stream().min(Comparator.naturalOrder()).orElse(null);
    }

    /** Looks which campaigns have waited too long, or do no more, and tells their game masters. */
    @Scheduled(fixedDelay = 2_000, scheduler = SchedulingConfig.WATCHES)
    public void look() {
        Map<UUID, Instant> unsaved = writes.unsavedFor(tellAfter);
        unsaved.forEach((campaign, since) -> {
            if (!since.equals(told.put(campaign, since))) {
                events.publishEvent(new SavingChanged(campaign, since));
            }
        });
        for (UUID campaign : List.copyOf(told.keySet())) {
            if (!unsaved.containsKey(campaign)) {
                told.remove(campaign);
                events.publishEvent(new SavingChanged(campaign, null));
            }
        }
    }
}
