package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.VttImported;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.io.InputStream;
import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;

/**
 * Makes a new campaign from a Universal VTT file ({@code .dd2vtt}, or a ZIP archive with one in it): named after the
 * file, with the caller as its game master and the file's map as its first map, imported as on the board with what
 * it holds (its walls, doors, windows, obstacles and lights). All or nothing: a file that cannot be imported leaves
 * no campaign behind.
 */
@Service
@Transactional
public class VttCampaigns {

    /** What a campaign made from a file without a name is called. */
    static final String UNNAMED = "Imported map";

    /** Why a file is refused that is neither a campaign archive (looked for first) nor a map. */
    static final String NEITHER = "The file is neither a campaign file (from Download campaign) nor a Universal VTT map"
            + " (.dd2vtt, .df2vtt, .uvtt)";

    private static final VttImportService.Options EVERYTHING = new VttImportService.Options(true, false, null);
    /** What reading a file that is no map says; here, where it might have been a campaign archive, said otherwise. */
    private static final Set<String> NOT_A_MAP = Set.of(VttFile.UNREADABLE, VttFile.NO_MAP_IN_ARCHIVE,
            VttFile.NOT_A_MAP);

    private final SessionService sessions;
    private final GameMapRepository maps;
    private final VttImportService imports;
    private final BoardSettings settings;

    public VttCampaigns(SessionService sessions, GameMapRepository maps, VttImportService imports,
                        BoardSettings settings) {
        this.sessions = sessions;
        this.maps = maps;
        this.imports = imports;
        this.settings = settings;
    }

    /** The new campaign, made from the file {@code filename} that {@code in} holds; its game master is the caller. */
    public SessionInfo create(String filename, InputStream in, String gmName, UUID userId) {
        SessionInfo info = sessions.createToFill(new CreateSessionRequest(campaignName(filename), gmName), userId);
        UUID sessionId = info.sessionId();
        UUID mapId = maps.findBySessionIdOrderBySortOrder(sessionId).getFirst().getId();
        ParticipantPrincipal gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        // Nobody is in the campaign yet, so nobody needs to hear of what the import changed.
        try {
            VttImported imported = imports.importMap(gm, sessionId, mapId, filename, in, EVERYTHING).imported();
            settings.turnOnForNewCampaign(sessionId, toolsFor(imported));
        } catch (ResponseStatusException e) {
            throw e.getReason() != null && NOT_A_MAP.contains(e.getReason()) ? Errors.badRequest(NEITHER) : e;
        }
        return sessions.withNameNow(info, userId);
    }

    /** The tools what a file put on a map needs: Walls for its walls, doors and windows, Objects for its obstacles. */
    static Set<BoardTool> toolsFor(VttImported imported) {
        EnumSet<BoardTool> tools = EnumSet.noneOf(BoardTool.class);
        if (imported.walls() + imported.doors() + imported.windows() > 0) {
            tools.add(BoardTool.WALLS);
        }
        if (imported.obstacles() > 0) {
            tools.add(BoardTool.OBJECTS);
        }
        return tools;
    }

    /** The file's name without its folders and extension, cut to the length a campaign name may have. */
    static String campaignName(@Nullable String filename) {
        String name = filename == null || filename.isBlank() ? UNNAMED : ImageService.nameFromFilename(filename);
        return name.length() > SessionService.MAX_NAME_LENGTH
                ? name.substring(0, SessionService.MAX_NAME_LENGTH).strip()
                : name;
    }
}
