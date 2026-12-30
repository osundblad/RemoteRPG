package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.util.unit.DataSize;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.service.HeavyWork;
import tools.jackson.databind.ObjectWriter;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.function.LongSupplier;

/**
 * Answers that hold a table, or much of a table project: megabytes of JSON, kept in memory until the client has read
 * them. They are made and written with a place of {@link HeavyWork}, which is given back before they are sent, so how
 * much they take is bounded here, from before what they are made of is read until they are sent: there is room for a
 * quarter of the server's memory. One is counted as it is written, with what it is made of until it is whole, and
 * stopped once there is no room.
 * <p>
 * All answers may take three quarters of the room together, and one user's half of it, or all three quarters while
 * nobody else has any; one past it is refused with 429 Too Many Requests, or with 507 Insufficient Storage when it is
 * too large on its own. The last quarter is for those who have nothing under way: each may have an answer of up to a
 * sixteenth of the room, so that a few who fill the rest do not keep everybody from theirs. One of less than
 * {@link #SMALL} bytes is not counted. Those who may own no projects count for the campaign's owner ({@link
 * HeavyWork#whoIs}), but may have a quarter of the room together, so that the owner has something left.
 * <p>
 * Each must go at least at a set pace ({@link PacedBody}): {@code rrpg.answers.send-pace} (64 KB a second unless set)
 * once {@code rrpg.answers.send-start} (30 s) has gone.
 * <p>
 * What an answer takes is given back when its request is done, as the interceptor sees it.
 */
@Component
public class LargeAnswers implements HandlerInterceptor {

    /** An answer of fewer bytes is not counted. */
    static final long SMALL = 1024 * 1024;
    /** The request attribute that holds what its answer takes. */
    private static final String TAKEN = LargeAnswers.class.getName() + ".taken";

    private final HeavyWork heavy;
    private final ObjectWriter json;
    /** How many bytes there is room for. */
    private final long inAll;
    private final long minPerSecond;
    private final Duration start;
    private final LongSupplier nanos;
    /** The bytes of each user's answers under way; one with none is not there. */
    private final Map<String, Long> taken = new HashMap<>();
    /** Of those, the bytes of others who count for the user. */
    private final Map<String, Long> takenByOthers = new HashMap<>();
    /** The bytes of all answers under way. */
    private long total;

    @Autowired
    public LargeAnswers(HeavyWork heavy, JsonMapper json,
                        @Value("${rrpg.answers.send-pace:64KB}") DataSize minPerSecond,
                        @Value("${rrpg.answers.send-start:30s}") Duration start) {
        this(heavy, json, Runtime.getRuntime().maxMemory() / 4, minPerSecond, start, System::nanoTime);
    }

    /** {@code inAll}: how many bytes there is room for. */
    LargeAnswers(HeavyWork heavy, JsonMapper json, long inAll, DataSize minPerSecond, Duration start,
                 LongSupplier nanos) {
        this.heavy = heavy;
        this.json = json.writer().without(SerializationFeature.WRAP_EXCEPTIONS); // a refusal comes as it is
        this.inAll = inAll;
        this.minPerSecond = minPerSecond.toBytes();
        this.start = start;
        this.nanos = nanos;
    }

    /** What one answer takes; given back once. */
    private final class Taken {

        private final String who;
        /** Whether it is of somebody else, who counts for the user. */
        private final boolean byOther;
        private long bytes;

        private Taken(String who, boolean byOther) {
            this.who = who;
            this.byOther = byOther;
        }

        /** Makes it so many bytes; refused, when it {@code mayRefuse}, if that is more than there is room for. */
        private void become(long size, boolean mayRefuse) {
            long wanted = size < SMALL ? 0 : size;
            synchronized (taken) {
                long theirs = taken.getOrDefault(who, 0L) - bytes;
                long all = total - bytes;
                if (mayRefuse && wanted > bytes) {
                    requireRoom(wanted, theirs, all);
                }
                set(theirs + wanted, all + wanted, wanted);
                bytes = wanted;
            }
        }

        /** Room for so many bytes beside the user's other answers and all others. */
        private void requireRoom(long wanted, long theirs, long all) {
            long shared = inAll / 4 * 3;
            if (wanted > (byOther ? inAll / 4 : shared)) {
                throw new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE,
                        "This is more than the server can send at once");
            }
            boolean fits = all + wanted <= shared && (all == theirs || theirs + wanted <= inAll / 2);
            boolean fitsInTheRest = theirs == 0 && wanted <= inAll / 16 && all + wanted <= inAll;
            boolean othersFit = !byOther || takenByOthers.getOrDefault(who, 0L) - bytes + wanted <= inAll / 4;
            if (!othersFit || !fits && !fitsInTheRest) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "Too many large answers under way; try again in a moment");
            }
        }

        private void giveBack() {
            synchronized (taken) {
                set(taken.getOrDefault(who, 0L) - bytes, total - bytes, 0);
                bytes = 0;
            }
        }

        /** The user's bytes, everybody's, and what this one takes from now on. */
        private void set(long theirs, long all, long now) {
            put(taken, theirs);
            if (byOther) {
                put(takenByOthers, takenByOthers.getOrDefault(who, 0L) - bytes + now);
            }
            total = all;
        }

        private void put(Map<String, Long> of, long size) {
            if (size == 0) {
                of.remove(who);
            } else {
                of.put(who, size);
            }
        }
    }

    /**
     * What the work gives, as the answer's JSON, made with one of the user's places.
     *
     * @param size how many bytes what it is made of takes, asked before that is read; 0 when it is as good as nothing
     *             beside the answer, or not known
     * @throws ResponseStatusException 429 when there is no place or no room, 507 when there never is
     */
    ResponseEntity<InputStreamResource> of(GeneratorUser user, LongSupplier size,
                                           HeavyWork.Work<?, RuntimeException> work) {
        return made(user, size, work, true);
    }

    /**
     * As {@link #of}, for work that changes something: once it is done it is answered, however large the answer is.
     */
    ResponseEntity<InputStreamResource> ofChange(GeneratorUser user, long size,
                                                 HeavyWork.Work<?, RuntimeException> work) {
        return made(user, () -> size, work, false);
    }

    private ResponseEntity<InputStreamResource> made(GeneratorUser user, LongSupplier size,
                                                     HeavyWork.Work<?, RuntimeException> work, boolean mayRefuse) {
        return heavy.of(user, () -> {
            Taken room = new Taken(heavy.whoIs(user), user.owner() == null);
            boolean sent = false;
            try {
                long from = size.getAsLong();
                room.become(from, true);
                Object done = work.done();
                WrittenBlocks answer = new WrittenBlocks(bytes -> room.become(from + bytes, mayRefuse));
                json.writeValue(answer, done);
                room.become(answer.size(), false);
                sent = keepWithRequest(room);
                return answered(answer);
            } finally {
                if (!sent) {
                    room.giveBack();
                }
            }
        });
    }

    /** False when there is no request to wait for the end of. */
    private static boolean keepWithRequest(Taken room) {
        RequestAttributes request = RequestContextHolder.getRequestAttributes();
        if (request == null) {
            return false;
        }
        request.setAttribute(TAKEN, room, RequestAttributes.SCOPE_REQUEST);
        return true;
    }

    private ResponseEntity<InputStreamResource> answered(WrittenBlocks answer) {
        ResponseEntity.BodyBuilder response = ResponseEntity.ok();
        if (answer.size() >= SMALL) {
            // One cut off is then noticed at once, as the connection ends with it
            response.header(HttpHeaders.CONNECTION, "close");
        }
        return response.contentType(MediaType.APPLICATION_JSON).contentLength(answer.size())
                .body(new InputStreamResource(new PacedBody(answer.read(), minPerSecond, start, nanos)));
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler,
                                @Nullable Exception e) {
        if (request.getAttribute(TAKEN) instanceof Taken room) {
            request.removeAttribute(TAKEN);
            room.giveBack();
        }
    }

    /** The bytes of all answers under way, without the small ones. */
    long underWay() {
        synchronized (taken) {
            return total;
        }
    }
}
