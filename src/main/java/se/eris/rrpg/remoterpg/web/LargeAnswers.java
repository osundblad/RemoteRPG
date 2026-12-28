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
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.function.LongSupplier;

/**
 * Answers that hold a table, or much of a table project: megabytes of JSON, kept in memory until the client has read
 * them. They are made and written with a place of {@link HeavyWork}, which is given back before they are sent, so how
 * much is being sent is bounded here: all answers together may take a quarter of the server's memory, and one user's
 * half of that; one past it is refused with 429 Too Many Requests. An answer is let through however large it is when
 * nothing else is being sent, and one of less than {@link #SMALL} bytes is not counted, so that nobody's large ones
 * keep others from their tables. Each must go at least at a set pace ({@link PacedBody}): {@code rrpg.answers.send-pace}
 * (64 KB a second unless set) once {@code rrpg.answers.send-start} (30 s) has gone.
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
    private final JsonMapper json;
    private final long inAll;
    private final long minPerSecond;
    private final Duration start;
    private final LongSupplier nanos;
    /** The bytes of each user's answers under way; one with none is not there. */
    private final Map<String, Long> taken = new HashMap<>();
    /** The bytes of all answers under way. */
    private long total;

    @Autowired
    public LargeAnswers(HeavyWork heavy, JsonMapper json,
                        @Value("${rrpg.answers.send-pace:64KB}") DataSize minPerSecond,
                        @Value("${rrpg.answers.send-start:30s}") Duration start) {
        this(heavy, json, Runtime.getRuntime().maxMemory() / 4, minPerSecond, start, System::nanoTime);
    }

    /** {@code inAll}: how many bytes all answers together may take. */
    LargeAnswers(HeavyWork heavy, JsonMapper json, long inAll, DataSize minPerSecond, Duration start,
                 LongSupplier nanos) {
        this.heavy = heavy;
        this.json = json;
        this.inAll = inAll;
        this.minPerSecond = minPerSecond.toBytes();
        this.start = start;
        this.nanos = nanos;
    }

    /** What one answer takes; given back once. */
    private final class Taken {

        private final String who;
        private long bytes;

        private Taken(String who) {
            this.who = who;
        }

        /** Makes it so many bytes, unless that is more than there is room for. */
        private void become(long size) {
            long wanted = size < SMALL ? 0 : size;
            synchronized (taken) {
                long theirs = taken.getOrDefault(who, 0L) - bytes;
                long all = total - bytes;
                if (wanted > bytes && all > 0 && (all + wanted > inAll || theirs + wanted > inAll / 2)) {
                    throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                            "Too many large answers under way; try again in a moment");
                }
                set(theirs + wanted, all + wanted);
                bytes = wanted;
            }
        }

        private void giveBack() {
            synchronized (taken) {
                set(taken.getOrDefault(who, 0L) - bytes, total - bytes);
                bytes = 0;
            }
        }

        private void set(long theirs, long all) {
            if (theirs == 0) {
                taken.remove(who);
            } else {
                taken.put(who, theirs);
            }
            total = all;
        }
    }

    /**
     * What the work gives, as the answer's JSON, made with one of the user's places.
     *
     * @param size how many bytes it may take, asked before anything is read; 0 when only the answer tells
     * @throws ResponseStatusException 429 when there is no place or no room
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
            Taken room = new Taken(heavy.whoIs(user));
            boolean sent = false;
            try {
                room.become(size.getAsLong());
                byte[] answer = json.writeValueAsBytes(work.done());
                if (mayRefuse) {
                    room.become(answer.length);
                }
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

    private ResponseEntity<InputStreamResource> answered(byte[] answer) {
        ResponseEntity.BodyBuilder response = ResponseEntity.ok();
        if (answer.length >= SMALL) {
            // One cut off is then noticed at once, as the connection ends with it
            response.header(HttpHeaders.CONNECTION, "close");
        }
        return response.contentType(MediaType.APPLICATION_JSON).contentLength(answer.length)
                .body(new InputStreamResource(
                        new PacedBody(new ByteArrayInputStream(answer), minPerSecond, start, nanos)));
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
