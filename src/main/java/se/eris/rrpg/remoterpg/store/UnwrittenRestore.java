package se.eris.rrpg.remoterpg.store;

import lombok.extern.slf4j.Slf4j;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.store.DelayedWrites.PutBack;
import se.eris.rrpg.remoterpg.store.Unwritten.OfCampaign;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Puts back what could not be written when the server stopped ({@link UnwrittenFiles}), as it starts, before
 * anybody can play. A campaign's changes are put back only when the database has it as the app left it, by the id of its
 * latest save: after a restored backup, or once somebody has played on, the file stays for somebody to look at. So
 * it does when the database's tables have changed since. A file of which all is put back is deleted.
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
        for (Path file : files.waiting()) {
            try {
                putBack(file);
            } catch (IOException | RuntimeException e) {
                if (DatabaseAway.orBusy(e)) {
                    throw new IllegalStateException("The changes in " + file + " could not be put back, as the "
                            + "database cannot be reached: the server does not start without them", e);
                }
                log.error("The changes in {} could not be put back: they stay there", file, e);
            }
        }
        running = true;
    }

    private void putBack(Path file) throws IOException {
        Unwritten unwritten;
        try {
            unwritten = Unwritten.fromJson(Files.readString(file));
        } catch (IllegalArgumentException e) {
            log.warn("The changes in {} are not put back: {}", file, e.getMessage());
            return;
        }
        String schema = writer.schemaVersion();
        if (schema == null || !schema.equals(unwritten.schema())) {
            log.warn("The changes in {} are not put back: they are for version {} of the database's tables, and it is "
                    + "{}", file, unwritten.schema(), schema);
            return;
        }
        List<OfCampaign> left = new ArrayList<>();
        for (OfCampaign of : unwritten.campaigns()) {
            PutBack done = delayed.putBack(of);
            switch (done.outcome()) {
                case DONE -> log.warn("{} changes of campaign {} that could not be written when the server stopped are "
                        + "put back", of.size() - done.refused().size(), of.campaign());
                case BEFORE -> log.info("The changes of campaign {} in {} were put back before", of.campaign(), file);
                case OTHER_STATE -> {
                    if (of.saved() != null) {
                        log.warn("The changes of campaign {} in {} are not put back: the database does not have it as "
                                + "it was when the server stopped", of.campaign(), file);
                    }
                    left.add(of);
                }
            }
            if (!done.refused().isEmpty()) {
                // Without the id of a save, so that they are never put back by themselves
                left.add(new OfCampaign(of.campaign(), null, List.of(), UUID.randomUUID(), done.refused(), List.of()));
            }
        }
        if (left.isEmpty()) {
            Files.deleteIfExists(file);
        } else if (!left.equals(unwritten.campaigns())) {
            files.replace(file, new Unwritten(unwritten.schema(), left).toJson());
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
