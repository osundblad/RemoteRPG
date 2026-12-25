package se.eris.rrpg.remoterpg.store;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What tests outside the store's package ask of it: whether a campaign's turn is taken, writing what waits of a
 * campaign now, and forgetting a campaign.
 */
public final class StoreProbe {

    private StoreProbe() {
    }

    /**
     * Whether some thread holds the campaign's turn now, the caller's own included: asked from a thread of its own, as
     * the turn is the caller's again whenever it asks for it while holding it.
     */
    public static boolean turnTaken(CampaignOrder order, UUID campaignId) {
        return CompletableFuture.supplyAsync(() -> {
            if (order.tryLock(campaignId)) {
                order.unlock(campaignId);
                return false;
            }
            return true;
        }).join();
    }

    /**
     * Forgets the campaign from memory, as the writer does once nobody used it for a while, having written what of it
     * waits; it is read from the database when next asked for.
     */
    public static void forget(PlayState state, UUID campaignId) {
        state.order().lock(campaignId);
        try {
            assertThat(writeNow(state, campaignId)).as("written").isTrue();
            assertThat(state.store().forget(campaignId, 0)).as("forgotten").isTrue();
        } finally {
            state.order().unlock(campaignId);
        }
        assertThat(state.store().isLoaded(campaignId)).isFalse();
    }

    /** Writes what waits of a campaign now, rather than once its delay is up; false when that failed. */
    public static boolean writeNow(PlayState state, UUID campaignId) {
        return state.delayed().writeNow(campaignId);
    }

    /** Does the work while another thread has the campaign's writing, so that nothing of it is written meanwhile. */
    public static void whileNothingIsWritten(PlayState state, UUID campaignId, Runnable work)
            throws InterruptedException {
        CountDownLatch writing = new CountDownLatch(1);
        CountDownLatch over = new CountDownLatch(1);
        Thread writer = Thread.ofPlatform().start(() -> {
            state.delayed().startCommit(campaignId);
            writing.countDown();
            try {
                over.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } finally {
                state.delayed().notCommitted(campaignId);
            }
        });
        writing.await();
        try {
            work.run();
        } finally {
            over.countDown();
            writer.join();
        }
    }

    /** Waits until the ids of all things are known, which are read in the background after the start. */
    public static void awaitIds(PlayState state) {
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
        while (!state.store().knowsIds()) {
            assertThat(System.nanoTime()).as("the ids are read in time").isLessThan(until);
            LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(5));
        }
    }

    /** Whether the campaign is in memory now. */
    public static boolean loaded(PlayState state, UUID campaignId) {
        return state.store().isLoaded(campaignId);
    }
}
