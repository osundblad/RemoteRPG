package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Bounds how many files are imported at once: a campaign, a map, the objects or the pictures of an archive. An import
 * is one transaction, which holds a connection to the database from its first query until everything in the file, up to
 * thousands of pictures, is stored; there are few connections, and everybody needs one now and then.
 * <p>
 * Everybody has one import under way at a time, counted by user, however many browsers they use, and there are
 * {@code rrpg.imports.at-once} (4 unless set) in all, as of the archives downloaded. One more waits, up to
 * {@code rrpg.imports.wait} (10 s unless set), and is then refused with 429 Too Many Requests. The next free place
 * goes to whoever has had them for the shortest time ({@link SharedPlaces}). No more than {@value #MOST_OF_EACH} of a
 * user's are under way or waiting, as each keeps the file it was sent: one more is refused at once.
 * <p>
 * A place is asked for before the import's transaction and before the campaign's turn, so that who waits for one
 * holds up nobody.
 */
@Component
public class ImportPlaces {

    /** How many of a user's imports may be under way or waiting. */
    static final int MOST_OF_EACH = 8;

    private final SharedPlaces<String> places;
    private final Duration wait;
    /** How many imports each has under way or waiting; one with none is not there. */
    private final Map<String, Integer> asked = new ConcurrentHashMap<>();

    @Autowired
    public ImportPlaces(@Value("${rrpg.imports.at-once:4}") int atOnce,
                        @Value("${rrpg.imports.wait:10s}") Duration wait) {
        this.places = new SharedPlaces<>(atOnce, 1);
        this.wait = wait;
    }

    /** A place taken, given back by closing it; once only. */
    public final class Held implements AutoCloseable {

        private final String who;
        private SharedPlaces.@Nullable Place place;

        private Held(String who, SharedPlaces.Place place) {
            this.who = who;
            this.place = place;
        }

        @Override
        public void close() {
            if (place != null) {
                places.giveBack(place);
                place = null;
                forget(who);
            }
        }
    }

    /**
     * Waits for a place for an import of {@code who}.
     *
     * @throws ResponseStatusException 429 when none came in time, or at once when too many of theirs wait already
     */
    public Held take(String who) {
        asked.compute(who, (_, theirs) -> {
            if (theirs != null && theirs == MOST_OF_EACH) {
                throw tooMany();
            }
            return theirs == null ? 1 : theirs + 1;
        });
        SharedPlaces.Place place = places.takeWithin(who, wait);
        if (place == null) {
            forget(who);
            throw tooMany();
        }
        return new Held(who, place);
    }

    private void forget(String who) {
        asked.computeIfPresent(who, (_, theirs) -> theirs == 1 ? null : theirs - 1);
    }

    private static ResponseStatusException tooMany() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "Too many imports under way; try again in a moment");
    }

    /** How many wait for a place. */
    public int waiting() {
        return places.waiting();
    }

    /** How many have an import under way or waiting. */
    public int users() {
        return asked.size();
    }
}
