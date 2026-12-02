package se.eris.rrpg.remoterpg.web;

import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.service.SiteNotice;

import java.security.Principal;
import java.util.HashMap;
import java.util.Map;

/**
 * The notice at the top of the home page, which admins and superadmins put up and take down on the Users page (see
 * AccessControl.md). Everybody reads it with the sign-in status ({@code GET /api/auth/status}).
 */
@RestController
@RequestMapping("/api/admin/notice")
public class SiteNoticeController {

    /** The notice to put up; blank or null takes it down. */
    public record NoticeRequest(String text) {
    }

    private final SiteNotice notice;
    private final Authorization authorization;

    public SiteNoticeController(SiteNotice notice, Authorization authorization) {
        this.notice = notice;
        this.authorization = authorization;
    }

    /** Puts up the notice, or takes it down; returns it as the home page will show it ({@code text} null: none). */
    @PutMapping
    public Map<String, String> set(@RequestBody NoticeRequest body, Principal principal) {
        authorization.requireServerAdmin(principal);
        Map<String, String> shown = new HashMap<>();
        shown.put("text", notice.set(body.text()));
        return shown;
    }
}
