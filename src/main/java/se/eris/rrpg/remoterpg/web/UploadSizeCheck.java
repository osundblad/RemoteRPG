package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.util.WebUtils;
import se.eris.rrpg.remoterpg.service.Limit;
import se.eris.rrpg.remoterpg.service.Limits;

import java.util.List;

/**
 * Refuses an upload with a file larger than is taken now ({@link Limit#UPLOAD_BYTES}), before anything reads it: 413,
 * as one past the size in the server's configuration, which the servlet container refuses by itself. Not for
 * {@link #OWN_FILES}.
 */
@Component
public class UploadSizeCheck implements HandlerInterceptor {

    /**
     * Where the files the app itself made are brought back: campaigns, their pictures and maps. They are held to the
     * configured size alone, so that a limit lowered meanwhile keeps nobody from what they saved.
     */
    public static final String[] OWN_FILES = {"/api/admin/sessions/import", "/api/admin/sessions/*/images/import",
            "/api/sessions/*/maps/import"};

    private final Limits limits;

    public UploadSizeCheck(Limits limits) {
        this.limits = limits;
    }

    @Override
    public boolean preHandle(@NonNull HttpServletRequest request, @NonNull HttpServletResponse response,
                             @NonNull Object handler) {
        // Looked for within what the filters may have wrapped it in
        MultipartHttpServletRequest upload = WebUtils.getNativeRequest(request, MultipartHttpServletRequest.class);
        if (upload != null) {
            long most = limits.of(Limit.UPLOAD_BYTES);
            for (List<MultipartFile> files : upload.getMultiFileMap().values()) {
                if (files.stream().anyMatch(file -> file.getSize() > most)) {
                    throw new MaxUploadSizeExceededException(most);
                }
            }
        }
        return true;
    }
}
