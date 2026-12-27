package se.eris.rrpg.remoterpg.ws;

import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.service.Pace;
import se.eris.rrpg.remoterpg.service.RollRefusedException;

import java.util.UUID;
import java.util.function.LongSupplier;

/**
 * How often a participant may ping a map, measure with the ruler, place area templates, roll dice, offer the campaign to
 * a GM and do what adds a line to the campaign's logs, so holding a key or clicking fast cannot flood the table or the
 * logs. Kept in this server's memory (see "One instance" in CLAUDE.md).
 */
@Component
public class CommandThrottles {

    /** A participant pings at most this often. */
    static final long PING_INTERVAL_MS = 400;
    /** How many times a participant may roll as fast as they like: three quick clicks on the d20 are three rolls. */
    static final int ROLL_BURST = 10;
    /**
     * How long it takes, in milliseconds, before one more roll may be made, so that nobody can flood the dice log: after
     * a few seconds without a roll all of {@link #ROLL_BURST} are there again.
     */
    static final long ROLL_INTERVAL_MS = 250;
    /**
     * A participant's live measure goes out at most this often: a little more often than a browser sends it
     * ({@code DRAG_SEND_INTERVAL_MS}, 40 ms), so none of an honest one is lost.
     */
    static final long MEASURE_INTERVAL_MS = 30;
    /** A participant's ended or taken away measure goes out at most this often. */
    static final long MEASURE_END_INTERVAL_MS = 100;
    /** How many commands that add to the campaign's logs a participant may give at once, */
    static final int LOGGED_BURST = 30;
    /** and how long it takes, in milliseconds, before one more may be given: far more than anybody plays. */
    static final long LOGGED_INTERVAL_MS = 100;
    /** How many times an owner may offer the campaign at once: to one GM, and to another when that was wrong, */
    static final int OFFER_BURST = 5;
    /** and how long it takes, in milliseconds, before one more offer may be made, so that nobody is pestered with them. */
    static final long OFFER_INTERVAL_MS = 30_000;
    /** How many ways a player may suggest on the travel maps at once, each of which every board draws, */
    static final int SUGGESTION_BURST = 3;
    /** and how long it takes, in milliseconds, before one more may be suggested. */
    static final long SUGGESTION_INTERVAL_MS = 1_000;
    /** How long a participant's last ping or measure is remembered. */
    static final long FORGET_AFTER_MS = 60_000;

    /** When each participant last pinged. */
    private final MinInterval<UUID> pings;
    /** The participants' rolls, of every kind together. */
    private final Pace rolls;
    /** When each participant's live measure last went out. */
    private final MinInterval<UUID> measures;
    /** When each participant's ended or taken away measure last went out. */
    private final MinInterval<UUID> measureEnds;
    /** When each participant's area template being placed last went out. */
    private final MinInterval<UUID> templates;
    /** When each participant's placed or taken away area template last went out (a GM's taking away another's too). */
    private final MinInterval<UUID> templateEnds;
    /** The participants' commands that add to the logs: a fight's, and changes of clocks, resources and the time. */
    private final Pace logged;
    /** The owners' offers of their campaign to a GM. */
    private final Pace offers;
    /** The ways the players suggest on the travel maps. */
    private final Pace suggestions;

    public CommandThrottles() {
        this(System::currentTimeMillis);
    }

    CommandThrottles(LongSupplier clock) {
        this.pings = new MinInterval<>(PING_INTERVAL_MS, clock);
        this.rolls = new Pace(ROLL_BURST, ROLL_INTERVAL_MS, clock);
        this.measures = new MinInterval<>(MEASURE_INTERVAL_MS, clock);
        this.measureEnds = new MinInterval<>(MEASURE_END_INTERVAL_MS, clock);
        this.templates = new MinInterval<>(MEASURE_INTERVAL_MS, clock);
        this.templateEnds = new MinInterval<>(MEASURE_END_INTERVAL_MS, clock);
        this.logged = new Pace(LOGGED_BURST, LOGGED_INTERVAL_MS, clock);
        this.offers = new Pace(OFFER_BURST, OFFER_INTERVAL_MS, clock);
        this.suggestions = new Pace(SUGGESTION_BURST, SUGGESTION_INTERVAL_MS, clock);
    }

    /** Whether the participant's ping goes out: not sooner than {@link #PING_INTERVAL_MS} after the last. */
    public boolean ping(UUID participantId) {
        return pings.allow(participantId);
    }

    /**
     * Whether the participant's measure goes out: a live one not sooner than {@link #MEASURE_INTERVAL_MS} after the
     * last, an ended or taken away one (each counted apart, so the end after a move is never lost) not sooner than
     * {@link #MEASURE_END_INTERVAL_MS}.
     */
    public boolean measure(UUID participantId, boolean ends) {
        return ends ? measureEnds.allow(participantId) : measures.allow(participantId);
    }

    /**
     * Whether the participant's area template goes out, as a measure does (see {@link #measure}) but counted apart
     * from their measures: one being placed not sooner than {@link #MEASURE_INTERVAL_MS} after the last, a placed or
     * taken away one not sooner than {@link #MEASURE_END_INTERVAL_MS}.
     */
    public boolean template(UUID participantId, boolean ends) {
        return ends ? templateEnds.allow(participantId) : templates.allow(participantId);
    }

    /**
     * Refuses the participant's roll with 429 when they made too many lately: {@link #ROLL_BURST} go through however
     * fast they come, then one each {@link #ROLL_INTERVAL_MS}. A roll for all PCs counts as one.
     */
    public void roll(UUID participantId) {
        if (!rolls.allow(participantId, 1)) {
            throw new RollRefusedException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many rolls at once, so this one was not made. Wait a second.");
        }
    }

    /**
     * Refuses with 429 the participant's command that adds a line to the campaign's logs, a fight's or a change of a
     * clock, a resource or the time, when they gave too many lately: each line is kept until it is written.
     */
    public void logged(UUID participantId) {
        if (!logged.allow(participantId, 1)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many changes, wait a moment");
        }
    }

    /**
     * Refuses with 429 an offer of a campaign when the user made too many lately, of all their campaigns together: each
     * one is written at once, and shows on the page of whom it is made to. Counted by who is signed in rather than by
     * the place, so that nobody else in the owner's place uses up theirs. Taking one back needs an offer, so it is held
     * to the same pace.
     */
    public void offered(UUID userId) {
        if (!offers.allow(userId, 1)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many offers at once. Wait half a minute.");
        }
    }

    /** Refuses with 429 a way the player suggests on a travel map when they suggested too many lately. */
    public void suggested(UUID participantId) {
        if (!suggestions.allow(participantId, 1)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many ways at once, so this one was not suggested. Wait a second.");
        }
    }

    /**
     * Forgets the times of pings and measures older than a minute, and the rolls, logged commands, offers and suggested
     * ways paid back, so the maps do not keep an entry for every participant there has ever been. Only the last few seconds matter.
     */
    @Scheduled(fixedRate = FORGET_AFTER_MS)
    public void forget() {
        pings.forgetOlderThan(FORGET_AFTER_MS);
        rolls.forget();
        measures.forgetOlderThan(FORGET_AFTER_MS);
        measureEnds.forgetOlderThan(FORGET_AFTER_MS);
        templates.forgetOlderThan(FORGET_AFTER_MS);
        templateEnds.forgetOlderThan(FORGET_AFTER_MS);
        logged.forget();
        offers.forget();
        suggestions.forget();
    }

    /** How many participants are remembered, for tests. */
    int remembered() {
        return pings.size() + rolls.kept() + measures.size() + measureEnds.size() + templates.size()
                + templateEnds.size() + logged.kept() + offers.kept() + suggestions.kept();
    }
}
