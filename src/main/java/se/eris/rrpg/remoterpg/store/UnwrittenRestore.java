package se.eris.rrpg.remoterpg.store;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.store.DelayedWrites.PutBack;
import se.eris.rrpg.remoterpg.store.Unwritten.OfCampaign;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Puts back what could not be written when the server stopped ({@link UnwrittenFiles}), as it starts, before
 * anybody can play. A campaign's changes are put back only when the database has it as the app left it, by the id of its
 * latest save: after a restored backup, or once somebody has played on, the file stays for somebody to look at. So
 * it does when the database's tables have changed since. A file of which all is put back is deleted. The latest file
 * comes first: what an older one has of the same campaign was given up when the server was played on without it. Nor is
 * that put back while a later one has changes of the campaign that may still be put back (they failed, or are for other
 * tables), or may have, as it cannot be read: the later could never be put back over it.
 *
 * <p>When the database goes away meanwhile the server does not start: played on from the older state, the campaign could
 * never get the changes back. Any other failure is logged, and leaves the file.
 */
@Slf4j
@Component
class UnwrittenRestore implements SmartLifecycle {

    private final UnwrittenFiles files;
    private final RowWriter writer;
    private final DelayedWrites delayed;
    private volatile boolean running;

    UnwrittenRestore(UnwrittenFiles files, RowWriter writer, DelayedWrites delayed) {
        this.files = files;
        this.writer = writer;
        this.delayed = delayed;
    }

    @Override
    public void start() {
        Set<UUID> inLater = new HashSet<>();
        boolean laterIsKnown = true;
        for (Path file : files.waiting()) {
            if (!laterIsKnown) {
                log.warn("The changes in {} are not put back: a later file may have newer ones of the same campaigns",
                        file);
                continue;
            }
            try {
                laterIsKnown = putBack(file, inLater);
            } catch (IOException | RuntimeException e) {
                if (DatabaseAway.orBusy(e)) {
                    throw new IllegalStateException("The changes in " + file + " could not be put back, as the "
                            + "database cannot be reached: the server does not start without them", e);
                }
                log.error("The changes in {} could not be put back: they stay there", file, e);
                laterIsKnown = false;
            }
        }
        running = true;
    }

    /**
     * Puts back what is in the file, but for the campaigns {@code inLater}: those of which a later one has changes that
     * may still be put back. Those of this one are added. False when nobody can tell which campaigns it has.
     */
    private boolean putBack(Path file, Set<UUID> inLater) throws IOException {
        Unwritten unwritten;
        try (InputStream in = Files.newInputStream(file)) {
            unwritten = Unwritten.readFrom(in);
        } catch (IllegalArgumentException e) {
            log.warn("The changes in {} are not put back: {}", file, e.getMessage());
            return false;
        }
        List<OfCampaign> campaigns = unwritten.campaigns();
        String schema = writer.schemaVersion();
        if (schema == null || !schema.equals(unwritten.schema())) {
            log.warn("The changes in {} are not put back: they are for version {} of the database's tables, and it is "
                    + "{}", file, unwritten.schema(), schema);
            campaigns.forEach(of -> inLater.add(of.campaign()));
            return true;
        }
        List<OfCampaign> left = new ArrayList<>();
        Set<UUID> failed = new HashSet<>();
        Set<UUID> settled = new HashSet<>();
        for (int i = 0; i < campaigns.size(); i++) {
            OfCampaign of = campaigns.get(i);
            if (isSettled(of, settled)) {
                continue;
            } else if (inLater.contains(of.campaign())) {
                log.warn("The changes of campaign {} in {} are not put back: a later file has newer ones",
                        of.campaign(), file);
                left.add(of);
                continue;
            }
            PutBack done = putBack(of, file);
            if (done == null) {
                failed.add(of.campaign());
            }
            if (done == null || done.outcome() == PutBack.Outcome.OTHER_STATE) {
                left.add(of);
                continue;
            }
            // Of a campaign that is there twice the other is for how the save under way did not end
            settled.add(of.campaign());
            left.removeIf(other -> isSettled(other, Set.of(of.campaign())));
            if (done.outcome() == PutBack.Outcome.BEFORE_BUT_THE_REFUSED) {
                left.add(of);
            } else if (!done.refused().isEmpty()) {
                // Without the id of a save, so that they are never put back by themselves
                left.add(new OfCampaign(of.campaign(), null, List.of(), UUID.randomUUID(), done.refused(),
                        List.of()));
                // At once: should the server be stopped before the end, the next start finds this campaign put back,
                // and cannot tell what of it was refused
                List<OfCampaign> now = new ArrayList<>(left);
                campaigns.subList(i + 1, campaigns.size()).stream().filter(other -> !isSettled(other, settled))
                        .forEach(now::add);
                save(file, unwritten.schema(), now);
            }
        }
        left.stream().filter(OfCampaign::goesOnFromASave).map(OfCampaign::campaign).distinct()
                .filter(id -> !failed.contains(id) && !settled.contains(id) && !inLater.contains(id))
                .forEach(id -> log.warn("The changes of campaign {} in {} are not put back: the database does not have "
                        + "it as it was when the server stopped", id, file));
        inLater.addAll(failed);
        if (left.isEmpty()) {
            delete(file);
        } else if (!left.equals(campaigns)) {
            save(file, unwritten.schema(), left);
        }
        return true;
    }

    /** Whether changes that would go on from a save are of a campaign of which others are put back. */
    private static boolean isSettled(OfCampaign of, Set<UUID> settled) {
        return of.goesOnFromASave() && settled.contains(of.campaign());
    }

    /** One that cannot be deleted is found to be put back at the next start. */
    private static void delete(Path file) {
        try {
            Files.deleteIfExists(file);
        } catch (IOException e) {
            log.error("{} could not be deleted, though all in it is put back", file, e);
        }
    }

    /**
     * Puts the changes of a campaign back, if the database has the campaign as they need it; null when that failed. It
     * does not keep the others of the file from being put back, unless the database is away.
     */
    private @Nullable PutBack putBack(OfCampaign of, Path file) {
        PutBack done;
        try {
            done = delayed.putBack(of);
        } catch (RuntimeException e) {
            if (DatabaseAway.orBusy(e)) {
                throw e;
            }
            log.error("The changes of campaign {} in {} could not be put back: they stay there", of.campaign(), file,
                    e);
            return null;
        }
        switch (done.outcome()) {
            case DONE -> {
                if (of.size() > 0) {
                    log.warn("{} changes of campaign {} that could not be written when the server stopped are put "
                            + "back", of.size() - done.refused().size(), of.campaign());
                }
            }
            case BEFORE -> log.info("The changes of campaign {} in {} were put back before", of.campaign(), file);
            case BEFORE_BUT_THE_REFUSED -> log.warn("The changes of campaign {} in {} were put back before, but for "
                    + "some that the database refused: they stay there", of.campaign(), file);
            case OTHER_STATE -> {
                // Said once the whole file is read, as the campaign may be there twice
            }
        }
        return done;
    }

    /** Without room for it the file stays as it was, and the campaigns after are put back all the same. */
    private void save(Path file, String schema, List<OfCampaign> left) {
        try {
            files.replace(file, new Unwritten(schema, left)::writeTo);
        } catch (IOException | RuntimeException e) {
            log.error("What is left of {} could not be saved: it stays as it was", file, e);
        }
    }

    @Override
    public void stop() {
        running = false;
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    /** Before {@link DelayedWrites}, which reads the ids of the campaigns' latest saves, and the web server. */
    @Override
    public int getPhase() {
        return delayed.getPhase() - 1;
    }
}
