package se.eris.rrpg.remoterpg.web;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;

import java.time.Duration;
import java.util.function.LongSupplier;

/**
 * The downloads of several library pictures under way. Each is sent as it is written, holding one picture in memory,
 * and counts for its caller: the user; else their browser's session, else their login. So that one person cannot take
 * every place by stalling several, only approved users download this way (LibraryController). That holds with the
 * sign-in gate only: without it everyone counts as approved and nobody has a user, so each browser counts on its own and
 * one person with several can still hold every place.
 */
@Component
public class LibraryDownloads extends PacedDownloads {

    @Autowired
    public LibraryDownloads(@Value("${rrpg.library.downloads-at-once:16}") int atOnce,
                            @Value("${rrpg.library.download-time:PT20M}") Duration maxTime,
                            @Value("${rrpg.library.download-pace:64KB}") DataSize minPerSecond) {
        this(atOnce, maxTime, minPerSecond, System::nanoTime);
    }

    LibraryDownloads(int atOnce, Duration maxTime, DataSize minPerSecond, LongSupplier nanos) {
        super(atOnce, maxTime, minPerSecond, nanos);
    }
}
