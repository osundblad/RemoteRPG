package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Duration;

/**
 * Bounds how many files are imported at once: a campaign, a map, the objects or the pictures of an archive. An import
 * is one transaction, which holds a connection to the database from its first query until everything in the file, up
 * to thousands of pictures, is stored; there are few connections, and everybody needs one now and then.
 * <p>
 * Everybody has one import under way at a time, counted by user, however many browsers they use, and there are
 * {@code rrpg.imports.at-once} (4 unless set) in all, as of the archives downloaded. One more waits, up to
 * {@code rrpg.imports.wait} (10 s unless set), and is then refused with 429 Too Many Requests. The next free place
 * goes to whoever has had them for the shortest time ({@link SharedPlaces}).
 * <p>
 * A place is asked for before the import's transaction and before the campaign's turn, so that who waits for one
 * holds up nobody.
 */
@Component
public class ImportPlaces {

    private final SharedPlaces<String> places;
    private final Duration wait;
    private final RrpgAuthProperties auth;
    private final PlayState state;

    @Autowired
    public ImportPlaces(@Value("${rrpg.imports.at-once:4}") int atOnce,
                        @Value("${rrpg.imports.wait:10s}") Duration wait, RrpgAuthProperties auth, PlayState state) {
        this.places = new SharedPlaces<>(atOnce, 1);
        this.wait = wait;
        this.auth = auth;
        this.state = state;
    }

    /** A place taken, given back by closing it; once only. */
    public final class Held implements AutoCloseable {

        private SharedPlaces.@Nullable Place place;

        private Held(SharedPlaces.Place place) {
            this.place = place;
        }

        @Override
        public void close() {
            if (place != null) {
                places.giveBack(place);
                place = null;
            }
        }
    }

    /** Who an import into the campaign the game master is logged in to counts for: see {@link HeavyWork#keyOf}. */
    public String keyOf(GeneratorUser asking) {
        return HeavyWork.keyOf(asking, auth.requireSignIn(), state);
    }

    /**
     * Waits for a place for an import of {@code who}.
     *
     * @throws ResponseStatusException 429 when none came in time
     */
    public Held take(String who) {
        SharedPlaces.Place place = places.takeWithin(who, wait);
        if (place == null) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many imports under way; try again in a moment");
        }
        return new Held(place);
    }

    /** How many wait for a place. */
    public int waiting() {
        return places.waiting();
    }
}
