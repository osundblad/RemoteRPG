package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.jspecify.annotations.NonNull;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.dto.AbsentRequest;
import se.eris.rrpg.remoterpg.dto.CalendarFeedDto;
import se.eris.rrpg.remoterpg.dto.LoginScheduleDto;
import se.eris.rrpg.remoterpg.dto.PlanSessionRequest;
import se.eris.rrpg.remoterpg.dto.ScheduleChangeDto;
import se.eris.rrpg.remoterpg.dto.ScheduleDto;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.CalendarFeeds;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.service.SessionSchedule;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.function.Function;

/**
 * Planned sessions and calendar feeds. Everything but the feed itself is asked for as one of the campaigns of the home
 * page ({@code /api/me/logins/{participantId}/…}: one the browser is logged in to, or one of the signed-in user's), so
 * the home page and the board ask alike. The feed ({@link CalendarFeeds#PATH}) is fetched by calendars, with its
 * secret in the address and no login.
 */
@RestController
public class ScheduleController {

    private static final MediaType CALENDAR = new MediaType("text", "calendar", StandardCharsets.UTF_8);

    private final SessionLogin login;
    private final UserAccess users;
    private final Memberships memberships;
    private final SessionSchedule schedule;
    private final CalendarFeeds feeds;
    private final CampaignOrder order;
    private final LetIn letIn;

    public ScheduleController(SessionLogin login, UserAccess users, Memberships memberships, SessionSchedule schedule,
                              CalendarFeeds feeds, CampaignOrder order, LetIn letIn) {
        this.login = login;
        this.users = users;
        this.memberships = memberships;
        this.schedule = schedule;
        this.feeds = feeds;
        this.order = order;
        this.letIn = letIn;
    }

    /**
     * Makes the change in the campaign's turn, once the request is found to count still: it may have waited for the
     * turn while its sender was blocked, signed out or lost the place. Discord is not waited for here.
     */
    private <T> T inTurn(UUID participantId, HttpServletRequest request, Function<Memberships.Member, T> change) {
        UUID sessionId = member(participantId, request).sessionId();
        order.lockOnly(sessionId);
        try {
            letIn.require(request, participantId);
            return change.apply(member(participantId, request));
        } finally {
            order.unlock(sessionId);
        }
    }

    /** The planned sessions of every campaign of the home page, for its rows. */
    @GetMapping("/api/me/schedules")
    public List<LoginScheduleDto> schedules(HttpServletRequest request) {
        return schedule.ofAll(memberships.all(login.all(request), users.currentUserId(request).orElse(null)));
    }

    /** One campaign's planned sessions. */
    @GetMapping("/api/me/logins/{participantId}/schedule")
    public ScheduleDto schedule(@PathVariable UUID participantId, HttpServletRequest request) {
        return schedule.of(member(participantId, request));
    }

    /** GM: plans a session. */
    @PostMapping("/api/me/logins/{participantId}/schedule/sessions")
    public CompletableFuture<ScheduleChangeDto> plan(@PathVariable UUID participantId,
                                                     @Valid @RequestBody PlanSessionRequest body,
                                                     HttpServletRequest request) {
        return inTurn(participantId, request, gm -> schedule.plan(gm, body));
    }

    /** GM: changes a planned session. */
    @PutMapping("/api/me/logins/{participantId}/schedule/sessions/{plannedId}")
    public CompletableFuture<ScheduleChangeDto> change(@PathVariable UUID participantId, @PathVariable UUID plannedId,
                                                       @Valid @RequestBody PlanSessionRequest body,
                                                       HttpServletRequest request) {
        return inTurn(participantId, request, gm -> schedule.change(gm, plannedId, body));
    }

    /** GM: cancels a planned session. */
    @PostMapping("/api/me/logins/{participantId}/schedule/sessions/{plannedId}/cancel")
    public CompletableFuture<ScheduleChangeDto> cancel(@PathVariable UUID participantId, @PathVariable UUID plannedId,
                                                       @RequestParam(defaultValue = "false") boolean post,
                                                       HttpServletRequest request) {
        return inTurn(participantId, request, gm -> schedule.cancel(gm, plannedId, post));
    }

    /** A player can't make a planned session, or can after all. */
    @PutMapping("/api/me/logins/{participantId}/schedule/sessions/{plannedId}/absent")
    public ScheduleDto absent(@PathVariable UUID participantId, @PathVariable UUID plannedId,
                              @RequestBody AbsentRequest body, HttpServletRequest request) {
        letIn.require(request, participantId);
        return schedule.absent(member(participantId, request), plannedId, body.absent());
    }

    /** One planned session as a calendar file to download. */
    @GetMapping("/api/me/logins/{participantId}/schedule/sessions/{plannedId}/calendar")
    public @NonNull ResponseEntity<String> download(@PathVariable UUID participantId, @PathVariable UUID plannedId,
                                                    HttpServletRequest request) {
        SessionSchedule.Download file = schedule.download(member(participantId, request), plannedId);
        return ResponseEntity.ok()
                .contentType(CALENDAR)
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(file.filename(), StandardCharsets.UTF_8).build()
                                .toString())
                .cacheControl(CacheControl.noStore())
                .body(file.body());
    }

    /**
     * The member's calendar feed (a signed-in user's has all their campaigns), made now when they have none. Not for a
     * superadmin's switch to the place: the address is that person's own.
     */
    @GetMapping("/api/me/logins/{participantId}/calendar-feed")
    public CalendarFeedDto feed(@PathVariable UUID participantId, HttpServletRequest request) {
        Memberships.Member member = ownMember(participantId, request);
        return feeds.address(member, letInWith(member, request));
    }

    /** A new address for the member's calendar feed; the old one stops showing their sessions. Not for a switch. */
    @PostMapping("/api/me/logins/{participantId}/calendar-feed/new")
    public CalendarFeedDto newFeed(@PathVariable UUID participantId, HttpServletRequest request) {
        Memberships.Member member = ownMember(participantId, request);
        return feeds.renew(member, letInWith(member, request));
    }

    /** The signed-in user's calendar feed, with all their campaigns. */
    @GetMapping("/api/me/calendar-feed")
    public CalendarFeedDto myFeed(HttpServletRequest request) {
        AppUser me = signedIn(request);
        return feeds.addressOfUser(me.getId(), me.getTimesBlocked());
    }

    /** A new address for the signed-in user's calendar feed. */
    @PostMapping("/api/me/calendar-feed/new")
    public CalendarFeedDto myNewFeed(HttpServletRequest request) {
        AppUser me = signedIn(request);
        return feeds.renewOfUser(me.getId(), me.getTimesBlocked());
    }

    /** A calendar feed, for the calendars subscribed to it: no login, its secret in {@code key}. */
    @GetMapping(CalendarFeeds.PATH)
    public @NonNull ResponseEntity<String> calendar(@RequestParam(required = false) String key,
                                                    @RequestHeader(value = HttpHeaders.USER_AGENT, required = false)
                                                    String userAgent) {
        return ResponseEntity.ok()
                .contentType(CALENDAR)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"remoterpg.ics\"")
                .cacheControl(CacheControl.noCache().cachePrivate())
                .body(feeds.render(key, userAgent));
    }

    private Memberships.Member member(UUID participantId, HttpServletRequest request) {
        return memberships.of(login.all(request), users.currentUserId(request).orElse(null), participantId);
    }

    /** The place, refused (403) to a superadmin's switch to it: what is the person's own is not theirs to get. */
    private Memberships.Member ownMember(UUID participantId, HttpServletRequest request) {
        Memberships.Member member = member(participantId, request);
        if (member.visiting()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "The calendar address is theirs: only they get it");
        }
        return member;
    }

    /** The signed-in user, as they were when the request was let in. */
    private @NonNull AppUser signedIn(HttpServletRequest request) {
        return users.currentUser(request)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first"));
    }

    /**
     * What lets this request in as the member was made with: the browser's sign-in as them, as it was checked when the
     * request came in, for a place of theirs; else its campaign login of the place (whose place it was, and how many
     * times that user had been blocked: 0 for a guest's).
     */
    private UserAccess.KeptWith letInWith(Memberships.Member member, HttpServletRequest request) {
        return member.userId() != null ? new UserAccess.KeptWith(member.userId(), signedIn(request).getTimesBlocked())
                : login.keptWith(request, member.participantId())
                        .orElse(new UserAccess.KeptWith(null, Users.NEVER_COUNTS));
    }
}
