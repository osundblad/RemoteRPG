package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.Nullable;

import java.lang.ref.WeakReference;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.LongSupplier;

/**
 * How much of the processors' time goes to what the WebSocket connections send. Each participant has a {@link Share},
 * the same for all their connections and still theirs when they connect again. What they send is taken from the first
 * of these that has something left:
 * <ol>
 * <li>a little that is theirs whatever anybody else sends;</li>
 * <li>several times what the app takes in the busiest play, as long as their campaign's participants together, and all
 * campaigns together, have not used up what there is of it, and only for who does not go far past it: who sends without
 * a pause has none of it, and so leaves it to the others;</li>
 * <li>half of the server's processors, which all participants share, a quarter of one processor each at most. Who takes
 * of it waits until the time for what has been taken has come.</li>
 * </ol>
 * So the rest of the processors is there for everything else, however many connections and participants there are.
 */
public final class ReadingWork {

    private static final long MILLISECOND = 1_000_000L;
    private static final long SECOND = 1000 * MILLISECOND;

    /** How much work a participant may have done at once whatever anybody else sends. */
    static final long FIRST_AT_ONCE = 50 * MILLISECOND;
    /** After that, the part of a processor that is theirs. */
    static final double FIRST = 0.002;
    /** How much more they may have done at once. */
    static final long AT_ONCE = 200 * MILLISECOND;
    /** After that, the part of a processor. */
    static final double ALWAYS = 0.02;
    /** The same for all of a campaign's participants together: as much as ten of them have at once. */
    static final long CAMPAIGN_AT_ONCE = 10 * AT_ONCE;
    static final double CAMPAIGN_ALWAYS = 0.25;
    /** The same for all campaigns together, for each of the server's processors. */
    static final long ALL_AT_ONCE = SECOND;
    static final double ALL_ALWAYS = 0.125;
    /**
     * How much a participant may take past what is theirs, at once and as a part of a processor after that, and still
     * count as somebody who plays: who takes more has only the first part for themselves until that has filled again.
     */
    static final long PAST_AT_ONCE = 200 * MILLISECOND;
    static final double PAST = 0.005;
    /**
     * Or until they have sent only a little for so long: a player who drags a token after much at once has, while who
     * sends without a pause goes past a little within a second or so, also when they wait in between.
     */
    static final long CALM = 3 * SECOND;
    /**
     * Who takes no more than this besides {@link #FIRST}, at once and as a part of a processor after that, takes
     * little: somewhat more than a player who drags a token without a pause (11 ms a second in all). What they wait
     * for is then the others' doing, and not counted as past what is theirs.
     */
    static final long LITTLE_AT_ONCE = 10 * MILLISECOND;
    static final double LITTLE = 0.012;
    /**
     * What those who take little may take without waiting when the others have used up their campaign's part, all
     * campaigns together, for each of the server's processors: at once, and as a part of it after that. It comes out of
     * {@link #OF_ALL}, so that it is the others who wait the longer for it, and is enough for a full campaign on four
     * processors. No wait, however short: the app sends a drag's next step whether or not the last one was read, so
     * short waits would add up.
     */
    static final long CROWDED_AT_ONCE = SECOND / 4;
    static final double CROWDED = 0.25;
    /** The most of a processor a participant may take with what they send past that. */
    static final double AT_MOST = 0.25;
    /** The part of the server's processors that all of them may take together with what they send past that. */
    static final double OF_ALL = 0.5;
    /**
     * The part of a processor a campaign's participants get of that however much the others have taken: who sends far
     * more than who plays waits for the others no longer than it takes to come, or than {@link #MOMENT} when that is
     * longer.
     */
    static final double WHATEVER_THE_OTHERS = 1.0 / 64;
    static final long MOMENT = SECOND;

    private final LongSupplier nanos;
    private final Allowance ordinary;
    private final Allowance together;
    /** What those who take little may take without waiting when others have used up their campaign's part. */
    private final Allowance crowded;
    private final Map<UUID, Kept> shares = new HashMap<>();
    /** The campaigns, each kept by the shares of its participants, which are held while something of it is used up. */
    private final Map<UUID, WeakReference<Campaign>> campaigns = new HashMap<>();

    public ReadingWork() {
        this(System::nanoTime, Runtime.getRuntime().availableProcessors());
    }

    /** One that reads the time from {@code nanos}, as {@link System#nanoTime} gives it, on so many processors. */
    ReadingWork(LongSupplier nanos, int processors) {
        this.nanos = nanos;
        this.ordinary = new Allowance(nanos, ALL_AT_ONCE * processors, ALL_ALWAYS * processors);
        this.together = new Allowance(nanos, 0, OF_ALL * processors);
        this.crowded = new Allowance(nanos, CROWDED_AT_ONCE * processors, CROWDED * processors);
    }

    /**
     * The share of the campaign's participant: the one their other connections have, or had until lately. Those of
     * participants without a connection are let go of once they are as good as new.
     */
    synchronized Share share(UUID campaignId, UUID participantId) {
        shares.values().removeIf(Kept::letGo);
        campaigns.values().removeIf(campaign -> campaign.get() == null);
        Kept kept = shares.get(participantId);
        Share share = kept == null ? null : kept.shared.get();
        if (share == null) {
            share = new Share(campaign(campaignId));
            shares.put(participantId, share.kept);
        }
        return share;
    }

    private Campaign campaign(UUID campaignId) {
        WeakReference<Campaign> kept = campaigns.get(campaignId);
        Campaign campaign = kept == null ? null : kept.get();
        if (campaign == null) {
            campaign = new Campaign();
            campaigns.put(campaignId, new WeakReference<>(campaign));
        }
        return campaign;
    }

    /** How many participants' shares are kept. */
    synchronized int kept() {
        return shares.size();
    }

    /**
     * A share that may be let go of: held here while something of it or of its campaign is used up, and otherwise by the
     * participant's connections alone.
     */
    private static final class Kept {
        private final WeakReference<Share> shared;
        private volatile @Nullable Share held;

        Kept(Share share) {
            this.shared = new WeakReference<>(share);
        }

        /** Holds the share only while something of it is used up; whether nobody has it any more. */
        boolean letGo() {
            Share share = shared.get();
            // First let go of, then looked at: what is used up meanwhile holds it again (see Share#done)
            held = null;
            if (share != null && !share.unused()) {
                held = share;
            }
            return share == null;
        }
    }

    /** What the participants of one campaign have together. */
    private final class Campaign {
        private final Allowance ordinary = new Allowance(nanos, CAMPAIGN_AT_ONCE, CAMPAIGN_ALWAYS);
        private final Allowance least = new Allowance(nanos, 0, WHATEVER_THE_OTHERS);

        private boolean unused() {
            return ordinary.full() && least.full();
        }
    }

    /** What the connections of one participant may take. */
    final class Share {

        private final Kept kept = new Kept(this);
        private final Campaign campaign;
        private final Allowance first = new Allowance(nanos, FIRST_AT_ONCE, FIRST);
        private final Allowance own = new Allowance(nanos, AT_ONCE, ALWAYS);
        private final Allowance little = new Allowance(nanos, LITTLE_AT_ONCE, LITTLE);
        private final Allowance past = new Allowance(nanos, PAST_AT_ONCE, PAST);
        private final Allowance more = new Allowance(nanos, 0, AT_MOST);
        /** Set once {@link #past} has been used up, until it is full again: a little of it alone changes nothing. */
        private boolean floods;
        /** When they last sent more than a little, as {@link #nanos} gives it. */
        private long lastMuch = nanos.getAsLong();
        /** How long the connections are to wait, all of them told so far: a time as {@link #nanos} gives it. */
        private long waitsUntil = nanos.getAsLong();

        private Share(Campaign campaign) {
            this.campaign = campaign;
        }

        /** Counts work done, in nanoseconds; how many nanoseconds the connection that did it is to wait, 0 for none. */
        long done(long work) {
            long rest = work - first.takeUpTo(work);
            long beyondLittle = rest - little.takeUpTo(rest);
            boolean plays = plays(beyondLittle > 0);
            if (plays) {
                long mine = own.takeUpTo(rest);
                long ofTheCampaigns = campaign.ordinary.takeUpTo(mine);
                long had = ordinary.takeUpTo(ofTheCampaigns);
                // What the others had used up is not taken from what is theirs
                own.giveBack(mine - had);
                campaign.ordinary.giveBack(ofTheCampaigns - had);
                rest -= had;
            } else {
                goesPast(beyondLittle); // so that who only plays from now on counts as such again in time
            }
            long wait = 0;
            if (rest > 0) {
                long forOthers = together.take(rest);
                if (!plays || beyondLittle > 0 || !crowded.takeAll(rest)) {
                    if (plays) {
                        goesPast(Math.min(rest, beyondLittle));
                    }
                    long least = Math.max(MOMENT, campaign.least.take(rest));
                    wait = Math.max(more.take(rest), Math.min(forOthers, least));
                    waitsFor(wait);
                }
            }
            kept.held = this; // after it was taken: see Kept#letGo
            return wait;
        }

        /** Whether they count as somebody who plays: again after a while, if they have used {@link #past} up. */
        private synchronized boolean plays(boolean muchNow) {
            long now = nanos.getAsLong();
            if (muchNow) {
                lastMuch = now;
            }
            if (floods && (past.full() || now - lastMuch >= CALM)) {
                floods = false;
            }
            return !floods;
        }

        /** Counts what they take past what is theirs: once it is too much, they no longer count as somebody who plays. */
        private synchronized void goesPast(long work) {
            if (past.takeUpTo(work) < work) {
                floods = true;
            }
        }

        private synchronized void waitsFor(long wait) {
            long until = nanos.getAsLong() + wait;
            if (until - waitsUntil > 0) {
                waitsUntil = until;
            }
        }

        /**
         * How many nanoseconds a new connection is to wait before anything of it is read: as long as those before it
         * were to, so that connecting again gets nobody round it.
         */
        synchronized long owed() {
            return Math.max(0, waitsUntil - nanos.getAsLong());
        }

        private boolean unused() {
            return first.full() && own.full() && little.full() && past.full() && more.full() && owed() == 0 && campaign.unused();
        }
    }

    /** So much work at once, and a part of the time after that. Used by several threads. */
    private static final class Allowance {

        /** More than fills any of them; the time since one was used may be long enough to overflow. */
        private static final long LONG_AGO = 3600 * SECOND;
        /** The most that is taken ahead of its time, as long as it takes to come. */
        private static final long MOST_AHEAD = 600 * SECOND;

        private final LongSupplier nanos;
        private final long atOnce;
        private final double rate;
        /** What is left, in nanoseconds of work; below zero for what was taken ahead of its time. */
        private long left;
        private long at;

        Allowance(LongSupplier nanos, long atOnce, double rate) {
            this.nanos = nanos;
            this.atOnce = atOnce;
            this.rate = rate;
            this.left = atOnce;
            this.at = nanos.getAsLong();
        }

        private void fill() {
            long now = nanos.getAsLong();
            long more = (long) (Math.min(now - at, LONG_AGO) * rate);
            if (more > 0) { // else the time passed is counted next time, however often this is asked
                left = Math.min(atOnce, left + more);
                at = now;
            }
        }

        /** Takes the work, or what there is when that is less; how much it took. */
        synchronized long takeUpTo(long work) {
            fill();
            long taken = Math.min(work, left);
            left -= taken;
            return taken;
        }

        /** Gives back work that was taken and not done. */
        synchronized void giveBack(long work) {
            left = Math.min(atOnce, left + work);
        }

        /** Takes the work, ahead of its time when there is less; how long until its time has come. */
        synchronized long take(long work) {
            fill();
            left = Math.max(left - work, (long) (-MOST_AHEAD * rate));
            return left >= 0 ? 0 : (long) (-left / rate);
        }

        /** Takes the work when there is as much, else nothing; whether it did. */
        synchronized boolean takeAll(long work) {
            fill();
            if (left < work) {
                return false;
            }
            left -= work;
            return true;
        }

        synchronized boolean full() {
            fill();
            return left >= atOnce;
        }
    }
}
