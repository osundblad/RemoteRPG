package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;

import java.util.Locale;

/** Whether a request is a file upload: its body is multipart, which Spring reads whole before choosing a handler. */
final class Multipart {

    private Multipart() {
    }

    /** Whether the request's content type is a multipart one, in any case. */
    static boolean is(HttpServletRequest request) {
        String type = request.getContentType();
        return type != null && type.toLowerCase(Locale.ROOT).startsWith("multipart/");
    }
}
