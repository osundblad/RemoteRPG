package se.eris.rrpg.remoterpg;

import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;

/**
 * A new campaign as most tests start from one, made through the services: its game master (called "GM"), a player
 * who joined it (or none), the map every campaign starts with, and its join code. Also the board as the tests most
 * often get it.
 */
public record TestCampaign(UUID sessionId, ParticipantPrincipal gm, ParticipantPrincipal player, UUID mapId,
                           String joinCode) {

    /** A campaign of the name with its game master and its first map, and no player. */
    public static TestCampaign create(SessionService sessions, BoardSnapshots snapshots, String name) {
        SessionInfo info = sessions.create(new CreateSessionRequest(name, "GM"), null);
        ParticipantPrincipal gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        UUID mapId = board(snapshots, gm, info.sessionId()).maps().getFirst().id();
        return new TestCampaign(info.sessionId(), gm, null, mapId, info.joinCode());
    }

    /** A campaign of the name with its game master, its first map, and a player of the name who joined it. */
    public static TestCampaign create(SessionService sessions, CampaignMembers members, BoardSnapshots snapshots,
                                      String name, String playerName) {
        TestCampaign campaign = create(sessions, snapshots, name);
        return new TestCampaign(campaign.sessionId(), campaign.gm(), campaign.join(members, playerName),
                campaign.mapId(), campaign.joinCode());
    }

    /** Another player of the name, who joins the campaign with its join code. */
    public ParticipantPrincipal join(CampaignMembers members, String playerName) {
        SessionInfo joined = members.join(new JoinSessionRequest(joinCode, playerName, null), null).info();
        return new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
    }

    /** The board as the participant gets it, with every map they may see. */
    public static BoardSnapshot board(BoardSnapshots snapshots, ParticipantPrincipal actor, UUID sessionId) {
        return snapshots.snapshot(actor, null, sessionId, false, null);
    }

    /** The board as the participant gets it; the GM {@code asPlayers} gets exactly what the players get. */
    public static BoardSnapshot board(BoardSnapshots snapshots, ParticipantPrincipal actor, UUID sessionId,
                                      boolean asPlayers) {
        return snapshots.snapshot(actor, null, sessionId, asPlayers, null);
    }
}
