package se.eris.rrpg.remoterpg.web;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.security.Principal;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;

/**
 * The downloads of several library pictures under way. Each is sent as it is written, so it holds a request thread for
 * as long as the client takes to read it: one at a time for each caller, and a few in all, so that someone who starts
 * many and reads none (with as many sign-ins as they like) cannot take the server's threads.
 */
@Component
public class LibraryDownloads {

    private final Semaphore inAll;
    private final Set<String> callers = ConcurrentHashMap.newKeySet();

    public LibraryDownloads(@Value("${rrpg.library.downloads-at-once:4}") int atOnce) {
        this.inAll = new Semaphore(atOnce);
    }

    /** What a download does once it may start. */
    @FunctionalInterface
    public interface Download {
        void run() throws IOException;
    }

    /** Runs the caller's download, or refuses it (429) while they have one under way or the server has its fill. */
    public void run(Principal caller, Download download) throws IOException {
        String who = caller.getName();
        if (!callers.add(who)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Your last download is still under way; wait for it to finish");
        }
        try {
            if (!inAll.tryAcquire()) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "Too many downloads under way; try again in a moment");
            }
            try {
                download.run();
            } finally {
                inAll.release();
            }
        } finally {
            callers.remove(who);
        }
    }
}
