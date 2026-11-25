package se.eris.rrpg.remoterpg.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.AreaDto;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.InviteInfo;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.dto.RejoinKeyResponse;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.ws.PresenceService;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@Transactional
public class SessionService {

    /** No 0/O/1/I/L so codes are easy to read out loud. */
    private static final String CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final int CODE_LENGTH = 8;
    /** The longest campaign name (the column is VARCHAR(100)). */
    public static final int MAX_NAME_LENGTH = 100;
    /**
     * The most participants a campaign has. A join code lets anyone in, and each join without a rejoin key makes a new
     * player, so without a limit someone with the code (a removed player, say) could fill the campaign's list.
     */
    public static final int MAX_PARTICIPANTS = 100;

    private final SecureRandom random = new SecureRandom();
    /**
     * Adding a member says whether anyone here has the email, which would let a GM find out who has an account by
     * trying addresses: a campaign may try at most {@value #MAX_UNKNOWN_EMAILS} unknown ones an hour.
     */
    private final MissLimit unknownEmails = new MissLimit(MAX_UNKNOWN_EMAILS, Duration.ofHours(1),
            System::currentTimeMillis);
    public static final int MAX_UNKNOWN_EMAILS = 10;
    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final TokenRepository tokens;
    private final GameMapRepository maps;
    private final StoredImageRepository images;
    private final FogService fog;
    private final LightService lights;
    private final PresenceService presence;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final CampaignSkills campaignSkills;
    private final CampaignGears campaignGears;
    private final DiceRolls diceRolls;
    private final SheetLayouts sheetLayouts;
    private final AppUserRepository users;
    private final Users userService;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final BoardCaches caches;
    /** For changes to several campaigns, one transaction each (see {@link #renameMember}). */
    private final PlayState state;

    public SessionService(GameSessionRepository sessions, ParticipantRepository participants,
                          TokenRepository tokens, GameMapRepository maps,
                          StoredImageRepository images, FogService fog, LightService lights, PresenceService presence,
                          CampaignStates campaignStates, HitLocations hitLocations, CampaignStats campaignStats,
                          CampaignSkills campaignSkills, CampaignGears campaignGears, DiceRolls diceRolls,
                          AppUserRepository users, Users userService, SheetLayouts sheetLayouts,
                          BoardCaches caches, PlayState state) {
        this.state = state;
        this.tokenCache = caches.tokens();
        this.caches = caches;
        this.userService = userService;
        this.sheetLayouts = sheetLayouts;
        this.diceRolls = diceRolls;
        this.users = users;
        this.campaignGears = campaignGears;
        this.campaignStates = campaignStates;
        this.campaignStats = campaignStats;
        this.campaignSkills = campaignSkills;
        this.hitLocations = hitLocations;
        this.images = images;
        this.fog = fog;
        this.lights = lights;
        this.presence = presence;
        this.sessions = sessions;
        this.participants = participants;
        this.tokens = tokens;
        this.maps = maps;
    }

    /** Every campaign in the installation, newest first, for the admin page: the caller has checked who may. */
    @Transactional(readOnly = true)
    public List<AdminSessionDto> listAll() {
        List<GameSession> all = sessions.findAllByOrderByCreatedAtDesc();
        Map<UUID, String> ownerEmails = users.findAllById(all.stream().map(GameSession::getOwnerUserId)
                        .filter(Objects::nonNull).collect(Collectors.toSet())).stream()
                .collect(Collectors.toMap(AppUser::getId, Users::label));
        // As committed, from the database: the list does not read every campaign into memory.
        Map<UUID, List<Participant>> membersOf = participants.findAllCommitted().stream()
                .collect(Collectors.groupingBy(Participant::getSessionId));
        Map<UUID, Long> mapsOf = maps.countCommittedBySession();
        return all.stream().map(session -> {
            List<Participant> members = membersOf.getOrDefault(session.getId(), List.of());
            String gameMaster = members.stream()
                    .filter(member -> member.getRole() == Role.GM)
                    .map(Participant::getDisplayName)
                    .findFirst()
                    .orElse("Unknown");
            return new AdminSessionDto(
                    session.getId(),
                    session.getName(),
                    session.getJoinCode(),
                    gameMaster,
                    members.size(),
                    mapsOf.getOrDefault(session.getId(), 0L),
                    images.countBySessionId(session.getId()),
                    session.getCreatedAt(),
                    session.getOwnerUserId() == null ? null : ownerEmails.get(session.getOwnerUserId()),
                    false);
        }).toList();
    }

    /**
     * What making a campaign's owner one of its game masters changed: the participant who is the owner's GM, the events
     * to broadcast, and the participant who was a player and is a GM now (null for none), whose connections the caller
     * ends so they come back as a GM.
     */
    public record OwnerChange(SessionInfo gameMaster, List<BoardEvent> events, UUID promoted) {
    }

    /**
     * Admin: gives the campaign to the user, who then is one of its game masters as its owner always is (see
     * AccessControl.md): a player of the campaign is made a GM, and someone not in it joins it as one, under their
     * display name. For a caller who has checked that the actor is an admin and the user approved.
     */
    public OwnerChange setOwner(UUID sessionId, UUID ownerUserId) {
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        Optional<Participant> previous = session.getOwnerUserId() == null ? Optional.empty()
                : participants.findBySessionIdAndUserId(sessionId, session.getOwnerUserId());
        session.setOwnerUserId(ownerUserId);
        OwnerChange change = ownersGameMaster(session);
        List<BoardEvent> events = new ArrayList<>(change.events());
        if (change.events().isEmpty()) {
            // a game master already: only whether they are the owner changed
            events.add(updated(change.gameMaster().participantId(), session));
        }
        previous.filter(p -> !p.getId().equals(change.gameMaster().participantId()))
                .ifPresent(p -> events.add(updated(p.getId(), session)));
        return new OwnerChange(change.gameMaster(), events, change.promoted());
    }

    /**
     * The owner's own game master of the campaign, for its owner switching to it: their participant, made a GM if it
     * is not, or a new one when they are not in it (as for a campaign given to them before owners were always its
     * GMs). They never switch in as another person.
     */
    public OwnerChange ownersGameMaster(UUID sessionId) {
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        if (session.getOwnerUserId() == null) {
            throw Errors.notFound("The campaign has no owner");
        }
        return ownersGameMaster(session);
    }

    private OwnerChange ownersGameMaster(GameSession session) {
        UUID userId = session.getOwnerUserId();
        Optional<Participant> existing = participants.findBySessionIdAndUserId(session.getId(), userId);
        if (existing.isPresent()) {
            Participant member = existing.get();
            if (member.getRole() == Role.GM) {
                return new OwnerChange(info(session, member), List.of(), null);
            }
            member.setRole(Role.GM);
            return new OwnerChange(info(session, member), List.of(updated(member.getId(), session)), member.getId());
        }
        AppUser user = users.findById(userId).orElseThrow(() -> Errors.notFound("User not found"));
        Participant gm = new Participant(session.getId(), user.getDisplayName(), Role.GM);
        gm.setUserId(userId);
        gm = participants.save(gm);
        return new OwnerChange(info(session, gm),
                List.of(BoardEvent.participantJoined(participantDto(gm, Presence.DISCONNECTED, session))), null);
    }

    private BoardEvent updated(UUID participantId, GameSession session) {
        Participant participant = participants.findById(participantId).orElseThrow();
        return BoardEvent.participantUpdated(participantDto(participant,
                presence.presenceOf(session.getId(), participantId), session));
    }

    /**
     * Deletes a campaign and all of its data, without asking who wants it: for the server's own housekeeping. Returns
     * who was in it, whose connections the caller closes once it is gone.
     */
    public List<UUID> deleteCampaign(UUID sessionId) {
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        List<UUID> members = participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .map(Participant::getId).toList();
        images.deleteBySessionId(sessionId); // images predate the foreign-key cascades and have no session FK
        sessions.delete(session); // with everything of it
        presence.removeSession(sessionId);
        diceRolls.forget(sessionId);
        sheetLayouts.forget(sessionId);
        return members;
    }

    /**
     * The game master of any campaign, with their rejoin key, for a superadmin switching to it (see AccessControl.md):
     * the owner's own participant when they are in it, else the first GM, such as the guest who ran a campaign from
     * before user accounts. Nobody else switches in as another person (see {@link #ownersGameMaster(UUID)}).
     */
    @Transactional(readOnly = true)
    public SessionInfo gameMasterOf(UUID sessionId) {
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        Participant gm = participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .filter(member -> member.getRole() == Role.GM)
                .min(Comparator.comparing((Participant member) -> !isOwner(session, member)))
                .orElseThrow(() -> Errors.notFound("The campaign has no game master"));
        return info(session, gm);
    }

    public SessionInfo create(CreateSessionRequest request) {
        return create(request, null);
    }

    /**
     * A new campaign with the caller as its game master. A signed-in {@code userId} owns it and is its GM (see
     * AccessControl.md); null creates it for a guest GM, as without the Google sign-in gate.
     */
    public SessionInfo create(CreateSessionRequest request, UUID userId) {
        String gmName = nameFor(userId, request.displayName());
        GameSession newSession = new GameSession(validName(request.sessionName()), newJoinCode());
        newSession.setOwnerUserId(userId);
        GameSession session = sessions.save(newSession);
        maps.save(new GameMap(session.getId(), "Map 1", 0, true));
        campaignStates.addDefaults(session.getId());
        hitLocations.addDefaults(session.getId());
        campaignStats.addDefaults(session.getId());
        Participant newGm = new Participant(session.getId(), gmName, Role.GM);
        newGm.setUserId(userId);
        Participant gm = participants.save(newGm);
        return info(session, gm);
    }

    /** GM: gives the campaign a new name (stripped), for everybody in it. */
    public BoardEvent rename(ParticipantPrincipal actor, UUID sessionId, String name) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        session.setName(validName(name));
        return BoardEvent.sessionRenamed(session.getName());
    }

    /** The name stripped; 1-{@link #MAX_NAME_LENGTH} characters. */
    static String validName(String name) {
        String stripped = name == null ? "" : name.strip();
        if (stripped.isEmpty() || stripped.length() > MAX_NAME_LENGTH) {
            throw Errors.badRequest("Campaign name must be 1-" + MAX_NAME_LENGTH + " characters");
        }
        return stripped;
    }

    public record JoinResult(SessionInfo info, ParticipantDto participant) {
    }

    public JoinResult join(JoinSessionRequest request) {
        return join(request, null);
    }

    /**
     * The name of the campaign with this join code, for the page an invite link opens; nothing else of the campaign
     * is told before joining. 404 for a code no campaign has.
     */
    @Transactional(readOnly = true)
    public InviteInfo invite(String joinCode) {
        String code = joinCode.trim().toUpperCase(Locale.ROOT);
        return sessions.findByJoinCode(code)
                .map(session -> new InviteInfo(session.getName()))
                .orElseThrow(() -> Errors.notFound("No session with that join code"));
    }

    /**
     * Joins the campaign with its join code. A signed-in {@code userId} who is in it already gets their participant
     * back, rejoin key or not; a rejoin key of a guest links that guest to them; otherwise they join as a new player
     * of theirs. Without a user (a guest), the rejoin key gives the participant back, or a new player joins. A rejoin
     * key of someone with another account is refused: they come back by signing in, and nobody else may be them.
     */
    public JoinResult join(JoinSessionRequest request, UUID userId) {
        String code = request.joinCode().trim().toUpperCase(Locale.ROOT);
        GameSession session = sessions.findByJoinCode(code)
                .orElseThrow(() -> Errors.notFound("No session with that join code"));
        String name = nameFor(userId, request.displayName());
        Optional<Participant> own = userId == null
                ? Optional.empty()
                : participants.findBySessionIdAndUserId(session.getId(), userId);
        Participant participant = own.or(() -> rejoining(session, request.rejoinKey()))
                .map(returning -> {
                    if (returning.getUserId() != null && !returning.getUserId().equals(userId)) {
                        throw Errors.forbidden("That place in the campaign belongs to an account; sign in to come back");
                    }
                    returning.setDisplayName(name); // a returning player may pick a different name
                    if (userId != null && returning.getUserId() == null) {
                        returning.setUserId(userId); // a guest who signed in: theirs from now on
                    }
                    return returning;
                })
                .orElseGet(() -> {
                    requireRoomFor(session.getId());
                    Participant newPlayer = new Participant(session.getId(), name, Role.PLAYER);
                    newPlayer.setUserId(userId);
                    return participants.save(newPlayer);
                });
        return new JoinResult(info(session, participant),
                participantDto(participant, Presence.DISCONNECTED, session));
    }

    /**
     * The name someone is shown by in a campaign: a signed-in user's display name (they are not asked for one), or
     * the name a guest typed, trimmed and not one that looks like an admin's (see AccessControl.md).
     */
    private String nameFor(UUID userId, String typed) {
        if (userId != null) {
            return users.findById(userId).map(AppUser::getDisplayName)
                    .orElseThrow(() -> Errors.notFound("No such user"));
        }
        return DisplayNames.checked(typed, false);
    }

    /**
     * The participant as everybody in the campaign sees them, with whether they own it and whether their user is an
     * admin or superadmin of the server.
     */
    private ParticipantDto participantDto(Participant participant, Presence presence, GameSession session) {
        boolean admin = participant.getUserId() != null
                && users.findById(participant.getUserId()).map(userService::isAdmin).orElse(false);
        return ParticipantDto.from(participant, presence, session.getOwnerUserId(), admin);
    }

    /** An event for one campaign. */
    public record CampaignEvent(UUID sessionId, BoardEvent event) {
    }

    /**
     * Gives the user's participants in every campaign their new display name; returns the event each campaign's
     * players get, so they see the name change at once. Each campaign in a transaction of its own, in its turn: one
     * transaction changes one campaign (see {@code CampaignStore}).
     */
    public List<CampaignEvent> renameMember(UUID userId, String displayName) {
        List<CampaignEvent> events = new ArrayList<>();
        for (Participant member : participants.findByUserIdOrderByCreatedAtDesc(userId)) {
            state.inNewTransaction(() -> participants.findByIdAndSessionId(member.getId(), member.getSessionId())
                    .ifPresent(participant -> sessions.findById(participant.getSessionId()).ifPresent(session -> {
                        participant.setDisplayName(displayName);
                        events.add(new CampaignEvent(session.getId(), BoardEvent.participantUpdated(participantDto(
                                participant, presence.presenceOf(session.getId(), participant.getId()), session))));
                    })));
        }
        return events;
    }

    /**
     * The campaigns the user is in, the newest membership first: as committed, from the database, without reading them
     * into memory.
     */
    @Transactional(readOnly = true)
    public List<SessionInfo> campaignsOf(UUID userId) {
        List<Participant> memberships = participants.findByUserIdOrderByCreatedAtDesc(userId);
        Map<UUID, GameSession> campaigns = sessions.findCommitted(memberships.stream()
                .map(Participant::getSessionId).collect(Collectors.toSet()));
        return memberships.stream().filter(participant -> campaigns.containsKey(participant.getSessionId()))
                .map(participant -> info(campaigns.get(participant.getSessionId()), participant)).toList();
    }

    /** The participants the user is, in every campaign: e.g. to cut them off when the user is blocked. */
    @Transactional(readOnly = true)
    public List<UUID> participantIdsOf(UUID userId) {
        return participants.findByUserIdOrderByCreatedAtDesc(userId).stream().map(Participant::getId).toList();
    }

    /** The user's own participant, to log in as from any device; 404 when it is not theirs. */
    @Transactional(readOnly = true)
    public ParticipantPrincipal ownParticipant(UUID userId, UUID participantId) {
        return participants.findById(participantId)
                .filter(participant -> userId != null && userId.equals(participant.getUserId()))
                .map(participant -> new ParticipantPrincipal(participant.getId(), participant.getSessionId(),
                        participant.getRole()))
                .orElseThrow(() -> Errors.notFound("Not your campaign"));
    }

    private Optional<Participant> rejoining(GameSession session, String rejoinKey) {
        if (rejoinKey == null || rejoinKey.isBlank()) {
            return Optional.empty();
        }
        // An unknown or stale key is not an error: the person simply joins as a new player.
        String key = rejoinKey.trim();
        Optional<Participant> found = participants.findBySessionIdAndRejoinKeyHash(session.getId(),
                Participant.hashOf(key));
        found.ifPresent(participant -> participant.setRejoinKey(key)); // still theirs, to keep on this browser
        return found;
    }

    /**
     * A new secret that lets a participant come back as themselves, with the session's join code so a full rejoin link
     * can be built. Only a hash of each key is kept, so the key is made anew: the participant's earlier key, and any
     * link with it, stops working (they stay in the game where they are logged in). Anyone may ask for their own; the
     * game master may ask for a guest's (someone without an account), to send it to them. Someone with an account comes
     * back by signing in, so nobody else gets their key: it would let a co-GM come back as the owner.
     */
    public RejoinKeyResponse rejoinKeyOf(ParticipantPrincipal actor, UUID sessionId, UUID participantId) {
        Authorization.requireMember(actor, sessionId);
        Participant participant = participants.findByIdAndSessionId(participantId, sessionId)
                .orElseThrow(() -> Errors.notFound("Participant not found"));
        if (!actor.participantId().equals(participantId)) {
            Authorization.requireGm(actor, sessionId);
            if (participant.getUserId() != null) {
                throw Errors.forbidden("They have an account, and come back by signing in");
            }
        }
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        return new RejoinKeyResponse(participant.newRejoinKey(), session.getJoinCode());
    }

    /**
     * Removes someone from the game (see AccessControl.md): a GM removes players, the owner removes GMs; the owner
     * cannot be removed. Every token they controlled is unassigned (its owner is cleared, so it becomes a
     * GM-controlled token). Returns the events to broadcast: a token update per freed token, then the removal itself.
     */
    public List<BoardEvent> removeParticipant(ParticipantPrincipal actor, UUID sessionId, UUID participantId) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        Participant member = participants.findByIdAndSessionId(participantId, sessionId)
                .orElseThrow(() -> Errors.notFound("Participant not found"));
        if (isOwner(session, member) || member.getId().equals(actor.participantId())) {
            throw Errors.badRequest(isOwner(session, member)
                    ? "The campaign's owner cannot be removed"
                    : "You cannot remove yourself");
        }
        if (member.getRole() == Role.GM) {
            requireOwner(actor, session);
        }
        List<BoardEvent> events = new ArrayList<>();
        for (Token token : tokens.findByOwnerParticipantId(participantId)) {
            token.setOwnerParticipantId(null);
            events.add(BoardEvent.tokenUpdated(token.getMapId(), tokenCache.dto(tokens.save(token))));
        }
        ParticipantDto removed = participantDto(member, Presence.DISCONNECTED, session);
        participants.delete(member);
        presence.remove(sessionId, participantId);
        events.add(BoardEvent.participantRemoved(removed));
        return events;
    }

    /**
     * Owner: makes a participant a GM or a player (see AccessControl.md). Only someone signed in can be a GM, and the
     * owner stays one. Returns the event to broadcast; the caller ends the participant's connections, so they come
     * back in their new role.
     */
    public BoardEvent setRole(ParticipantPrincipal actor, UUID sessionId, UUID participantId, Role role) {
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        requireOwner(actor, session);
        if (role == null) {
            throw Errors.badRequest("A role is required");
        }
        Participant member = participants.findByIdAndSessionId(participantId, sessionId)
                .orElseThrow(() -> Errors.notFound("Participant not found"));
        if (isOwner(session, member) || member.getId().equals(actor.participantId())) {
            throw Errors.badRequest("You stay a game master of your own campaign");
        }
        if (role == Role.GM && member.getUserId() == null && session.getOwnerUserId() != null) {
            throw Errors.badRequest("Only someone signed in with Google can be a game master");
        }
        member.setRole(role);
        return BoardEvent.participantUpdated(participantDto(member, presence.presenceOf(sessionId, participantId), session));
    }

    /**
     * Owner: gives the campaign to another GM who is signed in (see AccessControl.md). Returns the events to
     * broadcast: both participants, as they are now.
     */
    public List<BoardEvent> transferOwnership(ParticipantPrincipal actor, UUID sessionId, UUID participantId) {
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        requireOwner(actor, session);
        Participant next = participants.findByIdAndSessionId(participantId, sessionId)
                .orElseThrow(() -> Errors.notFound("Participant not found"));
        if (next.getRole() != Role.GM || next.getUserId() == null) {
            throw Errors.badRequest("The campaign can only be given to a game master who is signed in");
        }
        Participant previous = participants.findById(actor.participantId()).orElseThrow();
        session.setOwnerUserId(next.getUserId());
        return List.of(previous, next).stream()
                .map(p -> BoardEvent.participantUpdated(participantDto(p, presence.presenceOf(sessionId, p.getId()), session)))
                .toList();
    }

    /** Refuses one more participant in a campaign that has {@link #MAX_PARTICIPANTS} already. */
    private void requireRoomFor(UUID sessionId) {
        if (participants.countBySessionId(sessionId) >= MAX_PARTICIPANTS) {
            throw Errors.badRequest("The campaign has " + MAX_PARTICIPANTS
                    + " participants, the most it can have; the GM can remove some");
        }
    }

    /**
     * GM: adds a user who has signed in (and is not blocked) as a player, by their email (see AccessControl.md); the
     * campaign is then in their list. Returns the event to broadcast.
     */
    public BoardEvent addMember(ParticipantPrincipal actor, UUID sessionId, String email) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        String normalized = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
        if (unknownEmails.exhausted(sessionId)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many emails nobody here has; try again in an hour");
        }
        AppUser user = users.findByEmailOrderByLastSignedInAtDesc(normalized).stream()
                .filter(u -> u.getStatus() != UserStatus.BLOCKED)
                .findFirst()
                .orElseThrow(() -> {
                    unknownEmails.miss(sessionId);
                    return Errors.notFound("Nobody with that email has signed in here");
                });
        if (participants.findBySessionIdAndUserId(sessionId, user.getId()).isPresent()) {
            throw Errors.badRequest(normalized + " is in the campaign already");
        }
        requireRoomFor(sessionId);
        Participant member = new Participant(sessionId, user.getDisplayName(), Role.PLAYER);
        member.setUserId(user.getId());
        return BoardEvent.participantUpdated(participantDto(participants.save(member), Presence.DISCONNECTED, session));
    }

    /** GM: a new join code; the old one no longer lets anyone join. Returns the new code. */
    public String newJoinCode(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        session.setJoinCode(newJoinCode());
        return session.getJoinCode();
    }

    /** The user who owns the campaign, or null when nobody does. */
    @Transactional(readOnly = true)
    public UUID ownerOf(UUID sessionId) {
        return sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"))
                .getOwnerUserId();
    }

    /** Whether the caller owns the campaign, or (for a campaign nobody owns) is one of its GMs. */
    @Transactional(readOnly = true)
    public boolean ownsOrRuns(ParticipantPrincipal actor, UUID sessionId) {
        return actor.isGm() && actor.sessionId().equals(sessionId) && sessions.findById(sessionId)
                .map(session -> session.getOwnerUserId() == null || participants.findById(actor.participantId())
                        .map(p -> isOwner(session, p)).orElse(false))
                .orElse(false);
    }

    /**
     * Requires the campaign's owner, acting as a GM (see AccessControl.md). In a campaign nobody owns (made without
     * Google sign-in), every GM may do what the owner does.
     */
    private void requireOwner(ParticipantPrincipal actor, GameSession session) {
        UUID actorUserId = session.getOwnerUserId() == null ? null
                : participants.findById(actor.participantId()).map(Participant::getUserId).orElse(null);
        Authorization.requireOwner(actor, session.getId(), session.getOwnerUserId(), actorUserId);
    }

    @Transactional(readOnly = true)
    public SessionInfo me(ParticipantPrincipal actor) {
        GameSession session = sessions.findById(actor.sessionId())
                .orElseThrow(() -> Errors.notFound("Session no longer exists"));
        Participant participant = participants.findByIdAndSessionId(actor.participantId(), actor.sessionId())
                .orElseThrow(() -> Errors.notFound("Participant no longer exists"));
        return info(session, participant, actor.asPlayer());
    }

    @Transactional(readOnly = true)
    public BoardSnapshot snapshot(ParticipantPrincipal actor, UUID sessionId) {
        return snapshot(actor, sessionId, false);
    }

    /**
     * The board as the caller sees it. With {@code asPlayers} the GM gets exactly what the players get, to check
     * what they can see; for players the flag changes nothing.
     */
    @Transactional(readOnly = true)
    public BoardSnapshot snapshot(ParticipantPrincipal actor, UUID sessionId, boolean asPlayers) {
        return snapshot(actor, sessionId, asPlayers, null);
    }

    /**
     * {@link #snapshot(ParticipantPrincipal, UUID, boolean)}, for the GM also with the map {@code besides} (null for
     * none) when it is hidden from the players: as they would get it.
     */
    @Transactional(readOnly = true)
    public BoardSnapshot snapshot(ParticipantPrincipal actor, UUID sessionId, boolean asPlayers, UUID besides) {
        Authorization.requireMember(actor, sessionId);
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        boolean seesAll = actor.isGm() && !asPlayers;
        // The GM gets every map; players only the revealed ones, and on those only what the fog lets through.
        List<MapBoardDto> boards = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .filter(map -> seesAll || map.isRevealed() || actor.isGm() && map.getId().equals(besides))
                .map(map -> mapBoard(seesAll, map))
                .toList();
        return new BoardSnapshot(
                session.getId(),
                session.getName(),
                actor.isGm() ? session.getJoinCode() : null,
                BoardSettings.settingsOf(session),
                boards,
                participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                        .map(p -> participantDto(p, presence.presenceOf(sessionId, p.getId()), session))
                        .toList(),
                campaignStates.list(sessionId),
                hitLocations.get(sessionId),
                campaignStats.list(sessionId),
                campaignSkills.list(sessionId),
                session.getRules().trackExperience(),
                session.getRules().statModifierStyle(),
                campaignGears.list(sessionId),
                session.getRules().derivedValues(),
                session.getRules().tablesProjectIds(),
                diceRolls.visibleTo(actor, sessionId, asPlayers),
                sheetLayouts.get(sessionId).full(),
                sheetLayouts.get(sessionId).panel(),
                session.getRules().fields());
    }

    /**
     * GM only: a map, hidden from the players or not, as they would get it with one more PC at ({@code x}, {@code y}),
     * seeing as far as the map's default vision: for the GM's player view, to look from there. Nothing is saved, and the players get
     * nothing new.
     */
    @Transactional(readOnly = true)
    public MapBoardDto previewMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId, double x, double y) {
        Authorization.requireGm(actor, sessionId);
        BoardValidation.requireCoordinate(x);
        BoardValidation.requireCoordinate(y);
        GameMap map = maps.findById(mapId)
                .filter(m -> m.getSessionId().equals(sessionId))
                .orElseThrow(() -> Errors.notFound("Map not found"));
        return mapBoard(false, map, fog.previewContext(map.getSessionId(), mapId, x, y, map.getDefaultVisionRadius()));
    }

    private MapBoardDto mapBoard(boolean seesAll, GameMap map) {
        // Players get what the fog lets through (walls and doors in explored areas). Secret doors they have not found
        // yet are sent as plain walls.
        return mapBoard(seesAll, map, seesAll ? FogContext.disabled() : fog.context(map.getId()));
    }

    /** The map with what {@code known} lets through, unless the caller {@code seesAll}. */
    private MapBoardDto mapBoard(boolean seesAll, GameMap map, FogContext known) {
        UUID mapId = map.getId();
        return new MapBoardDto(
                mapId,
                map.getName(),
                map.getMapImageId(),
                map.isFogEnabled(),
                map.isAutoRecalculateFog(),
                map.isRevealed(),
                map.getOriginX(),
                map.getOriginY(),
                map.getWorldWidth(),
                map.getWorldHeight(),
                map.isShowGrid(),
                map.getGridColor(),
                map.getImageScale(),
                map.getImageOffsetX(),
                map.getImageOffsetY(),
                map.getGridOpacity(),
                map.getBackgroundColor(),
                map.getDefaultVisionRadius(),
                map.getSortOrder(),
                map.isTurnsEnabled(),
                map.getTurn(),
                map.isStatesEnabled(),
                map.isStateTurnsGmOnly(),
                AreaDto.from(map.getPcArea()),
                AreaDto.from(map.getNpcArea()),
                AreaDto.from(map.getObjectArea()),
                map.isDark(),
                map.getAmbientLight(),
                map.getAmbientSight(),
                map.isBakedLighting(),
                tokenCache.onMap(map.getSessionId(), mapId).stream()
                        .filter(t -> seesAll || known.tokenVisible(t.type(), t.revealed(), t.x(), t.y()))
                        .map(t -> seesAll ? t : t.redacted(map.isStateTurnsGmOnly())).toList(),
                caches.strokes().onMap(map.getSessionId(), mapId).stream()
                        .filter(s -> known.strokeVisible(s.playerDrawn(), s.points()))
                        .toList(),
                caches.walls().onMap(map.getSessionId(), mapId).stream()
                        .map(w -> seesAll ? w : known.playerView(w))
                        .filter(Objects::nonNull)
                        .toList(),
                caches.notes().onMap(map.getSessionId(), mapId).stream()
                        .filter(n -> seesAll || n.revealed())
                        .map(n -> seesAll ? n : n.redacted())
                        .toList(),
                caches.objects().onMap(map.getSessionId(), mapId).stream()
                        .filter(o -> seesAll || known.objectVisible(o))
                        .toList(),
                (seesAll ? fog.context(mapId) : known).toDto(),
                lights.glows(map, known),
                caches.floors().onMap(map.getSessionId(), mapId).stream()
                        .filter(f -> seesAll || known.floorVisible(f))
                        .toList());
    }

    static SessionInfo info(GameSession session, Participant participant) {
        return info(session, participant, false);
    }

    /** The participant as they act: as a player, for a GM who entered as one ({@code asPlayer}). */
    static SessionInfo info(GameSession session, Participant participant, boolean asPlayer) {
        Role role = asPlayer ? Role.PLAYER : participant.getRole();
        return new SessionInfo(
                session.getId(),
                session.getName(),
                role == Role.GM ? session.getJoinCode() : null,
                participant.getId(),
                participant.getDisplayName(),
                role,
                participant.getRejoinKey(),
                isOwner(session, participant),
                asPlayer && participant.getRole() == Role.GM);
    }

    private static boolean isOwner(GameSession session, Participant participant) {
        return participant.getUserId() != null && participant.getUserId().equals(session.getOwnerUserId());
    }

    /** A join code no session uses yet. */
    public String newJoinCode() {
        String code;
        do {
            StringBuilder sb = new StringBuilder(CODE_LENGTH);
            for (int i = 0; i < CODE_LENGTH; i++) {
                sb.append(CODE_ALPHABET.charAt(random.nextInt(CODE_ALPHABET.length())));
            }
            code = sb.toString();
        } while (sessions.existsByJoinCode(code));
        return code;
    }
}
