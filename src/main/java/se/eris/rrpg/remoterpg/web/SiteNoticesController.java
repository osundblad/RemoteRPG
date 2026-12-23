package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.SiteNotices;

import java.security.Principal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * The notices at the top of the home page, which admins and superadmins put up, change and take down on the Users page
 * (see AccessControl.md). Everybody reads them, signed in or not: open pages ask each minute, without their cookies, so
 * asking keeps no sign-in alive. Each change is a line in the server's log that says which admin made it, by their
 * user id; nobody is told that in the app.
 */
@RestController
public class SiteNoticesController {

    private static final Logger log = LoggerFactory.getLogger(SiteNoticesController.class);

    /** A notice as visitors get it. */
    public record ShownNotice(@NonNull UUID id, SiteNotices.@NonNull Level level, @NonNull String text) {
    }

    /** A notice to put up, or as it is to be; {@code takeDownAt} null leaves it up until an admin takes it down. */
    public record NoticeRequest(SiteNotices.@Nullable Level level, @Nullable String text,
                                @Nullable Instant takeDownAt) {
    }

    private final SiteNotices notices;
    private final Authorization authorization;
    private final UserAccess users;

    public SiteNoticesController(SiteNotices notices, Authorization authorization, UserAccess users) {
        this.notices = notices;
        this.authorization = authorization;
        this.users = users;
    }

    /** The notices up now, in the order they are shown. */
    @GetMapping("/api/notices")
    public @NonNull List<ShownNotice> shown() {
        return notices.up().stream().map(n -> new ShownNotice(n.id(), n.level(), n.text())).toList();
    }

    /** The notices up now with their times, for an admin to change. */
    @GetMapping("/api/admin/notices")
    public @NonNull List<SiteNotices.Notice> up(Principal principal) {
        authorization.requireServerAdmin(principal);
        return notices.up();
    }

    @PostMapping("/api/admin/notices")
    public SiteNotices.@NonNull Notice putUp(@RequestBody NoticeRequest body, Principal principal,
                                             HttpServletRequest request) {
        authorization.requireServerAdmin(principal);
        String by = userOf(request);
        SiteNotices.Notice notice = notices.putUp(body.level(), body.text(), body.takeDownAt());
        log.info("Notice {} put up by user {}", described(notice), by);
        return notice;
    }

    @PutMapping("/api/admin/notices/{id}")
    public SiteNotices.@NonNull Notice change(@PathVariable UUID id, @RequestBody NoticeRequest body,
                                              Principal principal, HttpServletRequest request) {
        authorization.requireServerAdmin(principal);
        String by = userOf(request);
        SiteNotices.Notice notice = notices.change(id, body.level(), body.text(), body.takeDownAt());
        log.info("Notice {} changed by user {}", described(notice), by);
        return notice;
    }

    @DeleteMapping("/api/admin/notices/{id}")
    public void takeDown(@PathVariable UUID id, Principal principal, HttpServletRequest request) {
        authorization.requireServerAdmin(principal);
        String by = userOf(request);
        if (notices.takeDown(id)) {
            log.info("Notice {} taken down by user {}", id, by);
        }
    }

    /** Undoes taking the notice down. */
    @PostMapping("/api/admin/notices/{id}/put-back")
    public void putBack(@PathVariable UUID id, Principal principal, HttpServletRequest request) {
        authorization.requireServerAdmin(principal);
        String by = userOf(request);
        if (notices.putBack(id)) {
            log.info("Notice {} put back by user {}", id, by);
        }
    }

    /** The notice for the log: not its words, but when it goes by itself, as a change of that can take it down too. */
    private static String described(SiteNotices.Notice notice) {
        return notice.id() + " (" + notice.level()
                + (notice.takeDownAt() == null ? "" : ", until " + notice.takeDownAt()) + ")";
    }

    /** The id of the user signed in, for the log: looked up before the change, so that none is made without its line. */
    private String userOf(HttpServletRequest request) {
        return users.currentUserId(request).map(UUID::toString).orElse("unknown");
    }
}
