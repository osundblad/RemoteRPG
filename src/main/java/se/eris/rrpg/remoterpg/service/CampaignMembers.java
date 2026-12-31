package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.InviteInfo;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.OwnerOffer;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.dto.RejoinKeyResponse;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.CalendarFeedRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * The members of campaigns: joining one with its join code and coming back with a rejoin key, being added by email,
 * removed, made a GM or a player, given the campaign, renamed, and the campaigns a user is in (see AccessControl.md).
 * A campaign's own life, from being created to being deleted, is {@link SessionService}'s.
 */
@Service
@Transactional
public class CampaignMembers {

    /**
     * The most participants a campaign has. A join code lets anyone in, and each join without a rejoin key makes a new
     * player, so without a limit someone with the code (a removed player, say) could fill the campaign's list.
     */
    public static final int MAX_PARTICIPANTS = 100;
    public static final int MAX_UNKNOWN_EMAILS = 10;

    /**
     * Adding a member says whether anyone here has the email, which would let a GM find out who has an account by
     * trying addresses: a campaign may try at most {@value #MAX_UNKNOWN_EMAILS} unknown ones an hour, and so may a
     * user, whichever of their campaigns they try them in, and all guests together in one owner's campaigns.
     */
    private final MissLimit unknownEmails = new MissLimit(MAX_UNKNOWN_EMAILS, Duration.ofHours(1),
            System::currentTimeMillis);
    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final TokenRepository tokens;
    private final PresenceTracker presence;
    private final AppUserRepository users;
    private final Users userService;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    /** For changes to several campaigns, one transaction each, in its turn (see {@link #renameMember}). */
    private final PlayState state;
    private final CalendarFeedRepository calendarFeeds;
    private final Authorization authorization;
    private final SessionSchedule schedule;
    private final TravelSuggestions suggestions;
    /** Whose the PCs in the parties of the travel maps are. */
    private final PartyPlayers partyPlayers;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public CampaignMembers(GameSessionRepository sessions, ParticipantRepository participants, TokenRepository tokens,
                           PresenceTracker presence, AppUserRepository users, Users userService,
                           TokenCache tokenCache, PlayState state, CalendarFeedRepository calendarFeeds,
                           Authorization authorization, SessionSchedule schedule,
                           TravelSuggestions suggestions, PartyPlayers partyPlayers, Limits limits) {
        this.partyPlayers = partyPlayers;
        this.limits = limits;
        this.suggestions = suggestions;
        this.authorization = authorization;
        this.schedule = schedule;
        this.sessions = sessions;
        this.participants = participants;
        this.tokens = tokens;
        this.presence = presence;
        this.users = users;
        this.userService = userService;
        this.tokenCache = tokenCache;
        this.state = state;
        this.calendarFeeds = calendarFeeds;
    }

    /**
     * A join made.
     *
     * @param takenOver whether a guest's place became the joining user's with it: the logins of it made before (with
     *                  its rejoin key, on other browsers) work no more
     */
    public record JoinResult(SessionInfo info, ParticipantDto participant, boolean takenOver) {
    }

    /**
     * The name of the campaign with this join code, for the page an invite link opens; nothing else of the campaign
     * is told before joining. 404 for a code no campaign has.
     */
    @Transactional(readOnly = true)
    public @NonNull InviteInfo invite(String joinCode) {
        return byJoinCode(joinCode).map(session -> new InviteInfo(session.getName()))
                .orElseThrow(() -> Errors.notFound("No campaign with that invitation code"));
    }

    /** Joins as {@link #join(JoinSessionRequest, UUID, Consumer)} does, telling nobody. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public JoinResult join(JoinSessionRequest request, UUID userId) {
        return join(request, userId, _ -> {
        });
    }

    /**
     * Joins the campaign with its join code. A signed-in {@code userId} who is in it already gets their participant
     * back, rejoin key or not; a rejoin key of a guest links that guest to them; otherwise they join as a new player
     * of theirs. Without a user (a guest), the rejoin key gives the participant back, or a new player joins. A rejoin
     * key of someone with another account is refused: they come back by signing in, and nobody else may be them.
     * <p>
     * In a transaction of its own, in the campaign's turn, which it holds until {@code joined} has been given what the
     * join made (to tell the campaign about it): the campaign's events go out in the order of its changes. So it runs
     * in no transaction of its own, which would only hold a connection meanwhile.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public JoinResult join(JoinSessionRequest request, UUID userId, Consumer<JoinResult> joined) {
        UUID campaign = byJoinCode(request.joinCode()).map(GameSession::getId)
                .orElseThrow(() -> Errors.notFound("No campaign with that invitation code"));
        List<JoinResult> made = new ArrayList<>(1);
        state.inCampaignTurn(campaign, () -> joinNow(request, userId, campaign), result -> {
            joined.accept(result);
            made.add(result);
        });
        return made.getFirst();
    }

    /** The join of {@link #join(JoinSessionRequest, UUID, Consumer)}, in the turn of the campaign the code was for. */
    private @NonNull JoinResult joinNow(JoinSessionRequest request, @Nullable UUID userId, UUID campaign) {
        // The code as it is now, in the turn: the game master may have made a new one meanwhile
        GameSession session = byJoinCode(request.joinCode()).filter(found -> found.getId().equals(campaign))
                .orElseThrow(() -> Errors.notFound("No campaign with that invitation code"));
        Optional<Participant> own = userId == null
                ? Optional.empty()
                : participants.findBySessionIdAndUserId(session.getId(), userId);
        // A place they have already is one a rename finds; it takes its turn after this
        String name = own.isPresent() ? nameOf(userId) : nameFor(userId, request.displayName());
        Optional<Participant> found = own.or(() -> rejoining(session, request.rejoinKey()));
        if (userId == null) {
            limits.requireLength(Limit.DISPLAY_NAME_LENGTH, "Name", name,
                    found.map(Participant::getDisplayName).orElse(null));
        }
        boolean takenOver = userId != null && found.filter(returning -> returning.getUserId() == null).isPresent();
        Participant participant = found
                .map(returning -> {
                    if (returning.getUserId() != null && !returning.getUserId().equals(userId)) {
                        throw Errors.forbidden(
                                "That place in the campaign belongs to an account; sign in to come back");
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
        return new JoinResult(SessionService.info(session, participant),
                participantDto(participant, Presence.DISCONNECTED, session), takenOver);
    }

    /** The campaign a join code, as typed (any case, spaces around it), lets in. */
    private Optional<GameSession> byJoinCode(String typed) {
        return sessions.findByJoinCode(typed.trim().toUpperCase(Locale.ROOT));
    }

    /**
     * The name someone is shown by in a campaign: a signed-in user's display name (they are not asked for one), or
     * the name a guest typed, trimmed and not one that looks like an admin's (see AccessControl.md). For a new place, in
     * the transaction that saves it ({@link Users#nameForNewPlace}).
     */
    String nameFor(@Nullable UUID userId, String typed) {
        if (userId != null) {
            return userService.nameForNewPlace(userId).orElseThrow(() -> Errors.notFound("No such user"));
        }
        return DisplayNames.checked(typed, false);
    }

    /** The signed-in user's display name now; a rename of theirs under way is not waited for. */
    String nameOf(UUID userId) {
        return users.findById(userId).map(AppUser::getDisplayName)
                .orElseThrow(() -> Errors.notFound("No such user"));
    }

    /**
     * The name of the game master of a campaign someone imports: as in their campaign login ({@code login}, null for
     * none), else the signed-in user's display name, else "Game Master". Only names that have passed the checks: not
     * the sign-in provider's, which could look like an admin's.
     */
    @Transactional(readOnly = true)
    public String importerName(@Nullable ParticipantPrincipal login, UUID userId) {
        Optional<String> inCampaign = login == null ? Optional.empty()
                : participants.findByIdAndSessionId(login.participantId(), login.sessionId())
                        .map(Participant::getDisplayName);
        return inCampaign.or(() -> Optional.ofNullable(userId).flatMap(userService::displayNameOf))
                .orElse("Game Master");
    }

    /**
     * The participant as everybody in the campaign sees them, with whether they own it and whether their user is an
     * admin or superadmin of the server.
     */
    ParticipantDto participantDto(Participant participant, Presence presence, GameSession session) {
        return participantDto(participant, presence, session, userService.isAdmin(participant.getUserId()));
    }

    private static ParticipantDto participantDto(Participant participant, Presence presence, GameSession session,
                                                 boolean admin) {
        return ParticipantDto.from(participant, presence, session.isOwnedBy(participant), admin);
    }

    /**
     * The campaign's members as everybody in it sees them now, in the order they joined: for the board. Which of their
     * users are admins is read once for all of them.
     */
    @NonNull List<ParticipantDto> participantDtos(GameSession session) {
        List<Participant> members = participants.findBySessionIdOrderByCreatedAt(session.getId());
        Set<UUID> admins = userService.adminsAmong(members.stream().map(Participant::getUserId)
                .filter(Objects::nonNull).collect(Collectors.toSet()));
        return members.stream()
                .map(p -> participantDto(p, presence.presenceOf(session.getId(), p.getId()).shown(), session,
                        p.getUserId() != null && admins.contains(p.getUserId())))
                .toList();
    }

    /** The participant as everybody in the campaign sees them now, for the event telling them it changed. */
    BoardEvent updated(Participant participant, GameSession session) {
        return BoardEvent.participantUpdated(participantDto(participant,
                presence.presenceOf(session.getId(), participant.getId()).shown(), session));
    }

    /** An event for one campaign. */
    public record CampaignEvent(UUID sessionId, BoardEvent event) {
    }

    /**
     * Gives the user's participants in every campaign the display name their account has now, and gives
     * {@code publish} the event each campaign's players get, so they see the name change at once; returns those events.
     * The name is read in each campaign's turn, so that of two renames at once the one saved last stays. Each campaign
     * in a transaction of its own, in its turn, which it holds until its event has been published: one transaction
     * changes one campaign (see {@code CampaignStore}), and the campaign's events go out in the order of its changes.
     * So it runs in no transaction of its own, which would only hold a connection meanwhile.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public List<CampaignEvent> renameMember(UUID userId, Consumer<CampaignEvent> publish) {
        return changeMember(userId, true, publish);
    }

    /**
     * Gives {@code publish} the user's participant in every campaign as it is now, so its players see at once whether
     * they are an admin of the server, after an admin made or unmade them one (or their status changed); returns those
     * events. Run as {@link #renameMember} is, one campaign at a time in its turn.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public List<CampaignEvent> refreshMember(UUID userId, Consumer<CampaignEvent> publish) {
        return changeMember(userId, false, publish);
    }

    /** The user's participants, given their account's name if asked, and published, one campaign at a time. */
    private List<CampaignEvent> changeMember(UUID userId, boolean rename, Consumer<CampaignEvent> publish) {
        List<CampaignEvent> events = new ArrayList<>();
        for (Participant member : participants.findAlsoInTrashByUserId(userId)) {
            state.inCampaignTurn(member.getSessionId(), () -> changed(member, userId, rename),
                    changed -> changed.ifPresent(event -> {
                        publish.accept(event);
                        events.add(event);
                    }));
        }
        return events;
    }

    /**
     * The participant as they are now, given the name the user's account has now if asked; empty when they or their
     * campaign are gone.
     */
    private Optional<CampaignEvent> changed(Participant member, UUID userId, boolean rename) {
        return participants.findByIdAndSessionId(member.getId(), member.getSessionId())
                .flatMap(participant -> sessions.findAlsoInTrash(participant.getSessionId()).map(session -> {
                    if (rename) {
                        userService.displayNameOf(userId).ifPresent(participant::setDisplayName);
                    }
                    return new CampaignEvent(session.getId(), updated(participant, session));
                }));
    }

    /**
     * The campaigns the user is in, the newest membership first: as committed, from the database, without reading them
     * into memory.
     */
    @Transactional(readOnly = true)
    public List<SessionInfo> campaignsOf(UUID userId) {
        Map<UUID, GameSession> campaigns = new HashMap<>();
        return withGameMasters(memberships(userId, campaigns), campaigns);
    }

    /** {@link #campaignsOf}, without the game masters' names; adds the campaigns read to {@code campaigns}. */
    private @NonNull List<SessionInfo> memberships(UUID userId, Map<UUID, GameSession> campaigns) {
        List<Participant> memberships = participants.findByUserIdOrderByCreatedAtDesc(userId);
        Map<UUID, GameSession> found = sessions.findCommitted(memberships.stream()
                .map(Participant::getSessionId).collect(Collectors.toSet()));
        campaigns.putAll(found);
        return memberships.stream().filter(participant -> found.containsKey(participant.getSessionId()))
                .map(participant -> {
                    GameSession campaign = found.get(participant.getSessionId());
                    return withMay(SessionService.info(campaign, participant), campaign, participant,
                            Memberships.member(participant, userId, false));
                })
                .toList();
    }

    /**
     * The campaigns with the names of their game masters, read in one go: the owner's participant when they are a GM
     * of it, else the first GM to join. The only GM of a campaign may not leave it where the GMs own it
     * ({@link Authorization#gmsOwn}): nobody could run or delete it then.
     */
    private List<SessionInfo> withGameMasters(List<SessionInfo> infos, Map<UUID, GameSession> campaigns) {
        if (infos.isEmpty()) {
            return infos;
        }
        Map<UUID, String> names = new HashMap<>();
        List<Participant> gms = participants.findCommittedGms(campaigns.keySet());
        Map<UUID, Set<UUID>> gmsOf = gms.stream().collect(Collectors.groupingBy(Participant::getSessionId,
                Collectors.mapping(Participant::getId, Collectors.toSet())));
        gms.stream()
                .sorted(Comparator.comparing((Participant gm) ->
                        !campaigns.get(gm.getSessionId()).isOwnedBy(gm)))
                .forEach(gm -> names.putIfAbsent(gm.getSessionId(), gm.getDisplayName()));
        return infos.stream().map(info -> info.withGmName(names.get(info.sessionId())))
                .map(info -> info.withMay(info.mayRename(), info.mayDelete(), info.mayLeave()
                        && !(authorization.gmsOwn(campaigns.get(info.sessionId()).getOwnerUserId())
                        && Set.of(info.participantId()).equals(gmsOf.get(info.sessionId()))), info.mayArchive()))
                .toList();
    }

    /** The campaign's row on the home page, with what the member may do with it from there. */
    private @NonNull SessionInfo withMay(SessionInfo info, GameSession campaign, Participant participant,
                                         Memberships.Member member) {
        UUID owner = campaign.getOwnerUserId();
        boolean gmsOwn = authorization.gmsOwn(owner);
        return info.withMay(member.mayRename(), member.mayDelete(owner, gmsOwn),
                Memberships.mayLeave(campaign, participant, member), member.own())
                .withOffered(member.isOffered(campaign))
                .withOwnerless(owner == null && !gmsOwn);
    }

    /**
     * The campaigns of a browser's logins, in their order, then the other campaigns of the user signed in on it
     * ({@code userId}, null for none) as {@link #campaignsOf} gives them: as committed, from the database, without
     * reading them into memory. A login whose participant or campaign is gone, or whose user is blocked, is left out,
     * as the campaign logins filter refuses it.
     */
    @Transactional(readOnly = true)
    public List<SessionInfo> loginsOf(List<ParticipantPrincipal> logins, @Nullable UUID userId) {
        Map<UUID, Participant> found = participants.findCommitted(logins.stream()
                .map(ParticipantPrincipal::participantId).collect(Collectors.toSet()));
        Map<UUID, GameSession> campaigns = sessions.findCommitted(found.values().stream()
                .map(Participant::getSessionId).collect(Collectors.toSet()));
        List<SessionInfo> infos = new ArrayList<>();
        Map<UUID, GameSession> listedCampaigns = new HashMap<>(campaigns);
        Set<UUID> listed = new HashSet<>();
        for (ParticipantPrincipal login : logins) {
            Participant participant = found.get(login.participantId());
            if (participant == null || !participant.getSessionId().equals(login.sessionId())
                    || !campaigns.containsKey(login.sessionId())
                    || participant.getUserId() != null && userService.isBlocked(participant.getUserId())) {
                continue;
            }
            GameSession campaign = campaigns.get(login.sessionId());
            infos.add(withMay(SessionService.info(campaign, participant, login.asPlayer()), campaign, participant,
                    Memberships.member(participant, userId, login.visiting())));
            listed.add(participant.getId());
        }
        if (userId != null) {
            memberships(userId, listedCampaigns).stream().filter(info -> !listed.contains(info.participantId()))
                    .forEach(infos::add);
        }
        return withGameMasters(infos, listedCampaigns);
    }

    /** The participants the user is, in every campaign: e.g. to cut them off when the user is blocked. */
    @Transactional(readOnly = true)
    public @NonNull List<UUID> participantIdsOf(UUID userId) {
        return participants.findByUserIdOrderByCreatedAtDesc(userId).stream().map(Participant::getId).toList();
    }

    /** The user's own participant, to log in as from any device; 404 when it is not theirs. */
    @Transactional(readOnly = true)
    public @NonNull ParticipantPrincipal ownParticipant(@Nullable UUID userId, UUID participantId) {
        return participants.findByIdAside(participantId)
                .filter(participant -> userId != null && userId.equals(participant.getUserId()))
                .map(participant -> new ParticipantPrincipal(participant.getId(), participant.getSessionId(),
                        participant.getRole()))
                .orElseThrow(() -> Errors.notFound("Not your campaign"));
    }

    private Optional<Participant> rejoining(GameSession session, @Nullable String rejoinKey) {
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
     * owner may ask for a guest's (someone without an account), to send it to them; in a campaign nobody owns any game
     * master may, for a guest who is a player, as nobody else could let them back in. A co-GM of an owned one may not:
     * the key lets whoever holds it in as the guest until the guest signs in. Nor may an owner who waits for approval
     * ask for the key of a guest who is a GM, as whoever holds it could invite people. Someone with an account comes
     * back by signing in, so nobody else gets their key: it would let a co-GM come back as the owner. A superadmin's
     * switch to a place ({@link ParticipantPrincipal#visiting}) does not get its key, which is that person's own:
     * making it anew would end their rejoin link. {@code signedInUserId} is the user signed in on the browser (null for
     * nobody), who must be the owner (see {@link Authorization#requireOwner}).
     */
    public @NonNull RejoinKeyResponse rejoinKeyOf(ParticipantPrincipal actor, @Nullable UUID signedInUserId,
                                                  UUID sessionId, UUID participantId) {
        Authorization.requireMember(actor, sessionId);
        Participant participant = member(sessionId, participantId);
        GameSession session = sessions.require(sessionId);
        if (!actor.participantId().equals(participantId)) {
            Authorization.requireGm(actor, sessionId);
            if (participant.getUserId() != null) {
                throw Errors.forbidden("They have an account, and come back by signing in");
            }
            if (session.getOwnerUserId() != null || participant.getRole() != Role.PLAYER) {
                requireOwner(actor, signedInUserId, session);
            } else {
                requireGmNow(actor, session);
            }
            if (participant.getRole() == Role.GM) {
                requireApprovedIfOwner(actor, signedInUserId, session, "get another game master's rejoin key");
            }
        } else if (actor.visiting()) {
            throw Errors.forbidden("The rejoin key is theirs: only they get it");
        }
        return new RejoinKeyResponse(participant.newRejoinKey(), session.getJoinCode());
    }

    /**
     * Removes someone from the game (see AccessControl.md): a GM removes players, the owner removes GMs; the owner
     * cannot be removed. Every token they controlled is unassigned (its owner is cleared, so it becomes a
     * GM-controlled token). Returns the events to broadcast: a token update per freed token, then the removal itself.
     * {@code signedInUserId} is the user signed in on the browser (null for nobody): see
     * {@link Authorization#requireOwner}.
     */
    public List<BoardEvent> removeParticipant(ParticipantPrincipal actor, @Nullable UUID signedInUserId,
                                              UUID sessionId, UUID participantId) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        requireGmNow(actor, session); // may have lost the role while the request waited for its turn
        Participant member = member(sessionId, participantId);
        if (session.isOwnedBy(member) || member.getId().equals(actor.participantId())) {
            throw Errors.badRequest(session.isOwnedBy(member)
                    ? "The campaign's owner cannot be removed"
                    : "You cannot remove yourself");
        }
        if (member.getRole() == Role.GM) {
            requireOwner(actor, signedInUserId, session);
        }
        return remove(session, member);
    }

    /**
     * Takes the participant out of the campaign as {@link #removeParticipant} does, without asking who wants it: for
     * a user whose account is deleted ({@link AccountDeletion}), in the campaign's turn. Empty when they or the campaign
     * are gone already.
     */
    public List<BoardEvent> removeMember(UUID sessionId, UUID participantId) {
        return participants.findByIdAndSessionId(participantId, sessionId)
                .flatMap(member -> sessions.findAlsoInTrash(sessionId).map(session -> remove(session, member)))
                .orElse(List.of());
    }

    /**
     * Takes the member out of the campaign as they asked, from its row on the home page: anyone but its owner, and the
     * only GM of a campaign its GMs own ({@link Authorization#gmsOwn}; see {@link Memberships#mayLeave}). Their place
     * goes as {@link #removeParticipant} takes it, so coming back is joining anew. In a transaction of its own in the
     * campaign's turn, in which {@code publish} gets the events, the last telling the GMs that they left.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void leave(Memberships.Member member, Consumer<BoardEvent> publish) {
        UUID sessionId = member.sessionId();
        state.inCampaignTurn(sessionId, () -> {
            GameSession session = sessions.require(sessionId);
            Participant participant = member(sessionId, member.participantId());
            if (session.isOwnedBy(participant)) {
                throw Errors.badRequest("The campaign's owner cannot leave it: offer it to another GM first");
            }
            if (!Memberships.mayLeave(session, participant,
                    Memberships.member(participant, member.userId(), member.visiting()))) {
                throw Errors.forbidden("Sign in to leave the campaign");
            }
            if (authorization.gmsOwn(session.getOwnerUserId()) && participant.getRole() == Role.GM
                    && participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                            .filter(other -> other.getRole() == Role.GM).count() == 1) {
                throw Errors.badRequest("The campaign has no other GM: delete it instead");
            }
            List<BoardEvent> events = new ArrayList<>(remove(session, participant));
            events.add(BoardEvent.participantLeft(events.getLast().participant()));
            return events;
        }, events -> events.forEach(publish));
    }

    /**
     * Moves the campaign out of the way on the member's own home page, or back among their campaigns there. Changes
     * nothing else, and nobody else is told. Only for a place of their own, as leaving it.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void archive(Memberships.Member member, boolean archived) {
        state.inCampaignTurn(member.sessionId(), () -> {
            sessions.require(member.sessionId());
            Participant participant = member(member.sessionId(), member.participantId());
            if (!Memberships.member(participant, member.userId(), member.visiting()).own()) {
                throw Errors.forbidden("Sign in to archive the campaign");
            }
            participant.setArchivedAt(archived ? Instant.now() : null);
            return participant;
        }, _ -> {
        });
    }

    /**
     * Removes the member: their tokens become the GMs', and their calendar addresses go. When no game master is left,
     * the sessions planned are called off, so that no reminder calls the players to a board nobody runs. Returns the
     * events to broadcast, the removal last.
     */
    private List<BoardEvent> remove(GameSession session, Participant member) {
        UUID sessionId = session.getId();
        UUID participantId = member.getId();
        List<BoardEvent> events = new ArrayList<>();
        Runnable partyNews = partyPlayers.news(sessionId);
        for (Token token : tokens.findByOwnerParticipantId(participantId)) {
            token.setOwnerParticipantId(null);
            events.add(BoardEvent.tokenUpdated(token.getMapId(), tokenCache.dto(tokens.save(token))));
        }
        partyNews.run();
        ParticipantDto removed = participantDto(member, Presence.DISCONNECTED, session);
        events.addAll(endOfferTo(member, session));
        participants.delete(member);
        if (member.getRole() == Role.GM && participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .noneMatch(other -> other.getRole() == Role.GM)) {
            schedule.callOff(sessionId);
        }
        calendarFeeds.deleteByParticipantIds(List.of(participantId));
        // Their presence and the routes they suggested are forgotten once they are gone for good: when the removal
        // fails, they are still there.
        state.afterCommit(() -> {
            presence.remove(sessionId, participantId);
            suggestions.forgetParticipant(participantId);
        });
        events.add(BoardEvent.participantRemoved(removed));
        return events;
    }

    /**
     * Owner: makes a participant a GM or a player (see AccessControl.md). Only someone signed in can be a GM, and the
     * owner stays one. An owner who waits for approval makes no GMs, who could invite people for them. Returns the
     * events to broadcast; the caller ends the participant's connections, so they come back in their new role. {@code
     * signedInUserId} is the user signed in on the browser (null for nobody): see {@link Authorization#requireOwner}.
     */
    public List<BoardEvent> setRole(ParticipantPrincipal actor, @Nullable UUID signedInUserId, UUID sessionId,
                                    UUID participantId, Role role) {
        GameSession session = sessions.require(sessionId);
        requireOwner(actor, signedInUserId, session);
        if (role == null) {
            throw Errors.badRequest("A role is required");
        }
        if (role == Role.GM) {
            requireApprovedIfOwner(actor, signedInUserId, session, "make somebody a game master");
        }
        Participant member = member(sessionId, participantId);
        if (session.isOwnedBy(member) || member.getId().equals(actor.participantId())) {
            throw Errors.badRequest("You stay a game master of your own campaign");
        }
        if (role == Role.GM && member.getUserId() == null && session.getOwnerUserId() != null) {
            throw Errors.badRequest("Only someone signed in can be a game master");
        }
        List<BoardEvent> events = new ArrayList<>();
        if (role != Role.GM) {
            events.addAll(endOfferTo(member, session));
        }
        member.setRole(role);
        events.add(updated(member, session));
        return events;
    }

    /**
     * Owner: offers the campaign to another GM who has an account; it is theirs once they accept ({@link #acceptOffer}).
     * One offered to somebody else before is so no more. Returns the events for the owner and the GMs concerned.
     * {@code signedInUserId} is the user signed in on the browser (null for nobody): see
     * {@link Authorization#requireOwner}.
     */
    public @NonNull List<BoardEvent> offerOwnership(ParticipantPrincipal actor, @Nullable UUID signedInUserId,
                                                    UUID sessionId, UUID participantId) {
        GameSession session = sessions.require(sessionId);
        requireOwner(actor, signedInUserId, session);
        requireOwnOffer(actor);
        requireApprovedIfOwner(actor, signedInUserId, session, "offer the campaign to somebody");
        Participant next = member(sessionId, participantId);
        if (session.getOwnerUserId() == null || session.isOwnedBy(next) || next.getRole() != Role.GM
                || next.getUserId() == null) {
            throw Errors.badRequest("The campaign can only be offered to another game master who has an account");
        }
        // Nothing is said of an account that is blocked or being deleted: whose it is can't accept, nor sees the offer
        if (session.isOfferedTo(next)) {
            return List.of();
        }
        List<BoardEvent> events = new ArrayList<>(endOffer(session));
        session.setOfferedToUserId(next.getUserId());
        events.add(BoardEvent.ownerOffer(offersOf(session, true)));
        return events;
    }

    /** Owner: takes back the offer of the campaign that waits; returns the events for the two it concerns. */
    public @NonNull List<BoardEvent> withdrawOffer(ParticipantPrincipal actor, @Nullable UUID signedInUserId,
                                                   UUID sessionId) {
        GameSession session = sessions.require(sessionId);
        requireOwner(actor, signedInUserId, session);
        requireOwnOffer(actor);
        if (session.getOfferedToUserId() == null) {
            throw Errors.conflict("The campaign is offered to nobody now");
        }
        return endOffer(session);
    }

    /** Refuses a superadmin on a visit in the owner's place, who would offer in their name: an admin changes the owner. */
    private static void requireOwnOffer(ParticipantPrincipal actor) {
        if (actor.visiting()) {
            throw Errors.forbidden("Only the owner themselves can offer the campaign; "
                    + "an admin changes its owner on the All campaigns page");
        }
    }

    /**
     * The GM the campaign is offered to takes it: they own it from now on, and the one who offered it stays a GM. Only
     * signed in as themselves, and approved by an admin as for creating one. In a transaction of its own in the
     * campaign's turn, in which {@code publish} gets the events.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void acceptOffer(Memberships.Member member, Consumer<BoardEvent> publish) {
        state.inCampaignTurn(member.sessionId(), () -> {
            GameSession session = sessions.require(member.sessionId());
            requireOffered(member, session);
            if (!userService.mayHost(member.userId())) {
                throw Errors.forbidden("You can accept once an admin has approved your account");
            }
            // One whose account is being deleted would take the campaign with them
            userService.requireMayReceive(member.userId());
            Optional<Participant> previous = ownerOf(session);
            List<BoardEvent> events = new ArrayList<>(endOffer(session));
            session.setOwnerUserId(member.userId());
            previous.ifPresent(p -> events.add(updated(p, session)));
            events.add(updated(member(session.getId(), member.participantId()), session));
            return events;
        }, events -> events.forEach(publish));
    }

    /** The GM the campaign is offered to doesn't want it; as {@link #acceptOffer}, whoever may answer may say no. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void declineOffer(Memberships.Member member, Consumer<BoardEvent> publish) {
        state.inCampaignTurn(member.sessionId(), () -> {
            GameSession session = sessions.require(member.sessionId());
            requireOffered(member, session);
            return endOffer(session);
        }, events -> events.forEach(publish));
    }

    /**
     * Refuses whoever is not in the place as themselves (403, whether or not the campaign is offered there, which is
     * not theirs to know), and whom it is not offered to, or no longer (409).
     */
    private static void requireOffered(Memberships.Member member, GameSession session) {
        if (member.visiting() || member.userId() == null) {
            throw Errors.forbidden("Only the one it is offered to can answer, signed in as themselves");
        }
        if (!member.isOffered(session)) {
            throw Errors.conflict("The campaign is no longer offered to you");
        }
    }

    /**
     * The offer of the campaign the viewer is to see: its owner, or the GM it is offered to, each signed in as
     * themselves ({@code signedInUserId}: the browser's user, null for nobody); null for anybody else and for none.
     * Not a superadmin on a visit in their place, nor one who entered as a player. What is told live goes to the same
     * ({@link se.eris.rrpg.remoterpg.ws.ParticipantSockets#runningAs}).
     */
    @Nullable OwnerOffer offerFor(ParticipantPrincipal viewer, @Nullable UUID signedInUserId, GameSession session) {
        if (!viewer.isGm() || viewer.visiting() || signedInUserId == null) {
            return null;
        }
        return offersOf(session, true).stream()
                .filter(to -> to.participantId().equals(viewer.participantId())
                        && signedInUserId.equals(to.themselves()))
                .map(to -> to.event().offer()).findFirst().orElse(null);
    }

    /** Ends the offer of the campaign when it is to this member, who stops being a GM of it. */
    private List<BoardEvent> endOfferTo(Participant member, GameSession session) {
        return session.isOfferedTo(member) ? endOffer(session) : List.of();
    }

    /** Ends the offer that waits, if any; returns the events for the two it concerned. */
    List<BoardEvent> endOffer(GameSession session) {
        List<BoardEvent.Private> toTheTwo = offersOf(session, false);
        session.setOfferedToUserId(null);
        return toTheTwo.isEmpty() ? List.of() : List.of(BoardEvent.ownerOffer(toTheTwo));
    }

    /**
     * What the owner and the GM get of the offer that waits, or, when it is no longer {@code on}, of its end; none
     * while the campaign is offered to nobody. Only the GM is told that their account waits for approval.
     */
    private List<BoardEvent.Private> offersOf(GameSession session, boolean on) {
        return offeredGm(session).map(gm -> {
            List<BoardEvent.Private> toTheTwo = new ArrayList<>();
            ownerOf(session).ifPresent(owner -> toTheTwo.add(BoardEvent.ownerOfferTo(owner.getId(),
                    owner.getUserId(), on ? new OwnerOffer(gm.getId(), false) : null)));
            toTheTwo.add(BoardEvent.ownerOfferTo(gm.getId(), gm.getUserId(),
                    on ? new OwnerOffer(gm.getId(), !userService.mayHost(gm.getUserId())) : null));
            return toTheTwo;
        }).orElse(List.of());
    }

    private Optional<Participant> offeredGm(GameSession session) {
        return session.getOfferedToUserId() == null ? Optional.empty()
                : participants.findBySessionIdAndUserId(session.getId(), session.getOfferedToUserId())
                        .filter(session::isOfferedTo);
    }

    private Optional<Participant> ownerOf(GameSession session) {
        return session.getOwnerUserId() == null ? Optional.empty()
                : participants.findBySessionIdAndUserId(session.getId(), session.getOwnerUserId());
    }

    /** Refuses one more participant in a campaign that has as many as it can have now. */
    private void requireRoomFor(UUID sessionId) {
        long present = participants.countBySessionId(sessionId);
        Limits.requireRoom(limits.noRoom(Limit.MEMBERS_PER_CAMPAIGN, present, 1), "The GM can remove some");
    }

    /**
     * The owner leaves their campaign without one, as their account is deleted: an offer of it that waits ends, and
     * they go as {@link #removeMember} takes a member out. In the campaign's turn; returns the events to broadcast.
     */
    @NonNull List<BoardEvent> leaveWithoutOwner(GameSession session, Instant at) {
        List<BoardEvent> events = new ArrayList<>(endOffer(session));
        Optional<Participant> owner = ownerOf(session);
        session.leaveWithoutOwner(at);
        owner.ifPresent(member -> events.addAll(remove(session, member)));
        return events;
    }

    /**
     * GM: adds a user who has signed in (and is not blocked) as a player, by their email (see AccessControl.md); the
     * campaign is then in their list. Not for the campaign's owner while their account waits for approval
     * ({@code signedInUserId}: the user signed in on the browser, null for nobody). Returns the event to broadcast.
     */
    public BoardEvent addMember(ParticipantPrincipal actor, @Nullable UUID signedInUserId, UUID sessionId,
                                String email) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        requireApprovedIfOwner(actor, signedInUserId, session, "add people to the campaign");
        String normalized = Users.normalized(email);
        // Before the user is looked up: a full campaign answers the same whoever has the email
        requireRoomFor(sessionId);
        Set<UUID> askedBy = Stream.of(Optional.of(sessionId), asking(actor, signedInUserId, session))
                .flatMap(Optional::stream).collect(Collectors.toSet());
        // Counted before the user is looked up, and given back when there is one
        if (!unknownEmails.take(askedBy)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many emails nobody here has; try again in an hour");
        }
        boolean unknown = false;
        try {
            Optional<AppUser> user = toAdd(sessionId, normalized);
            unknown = user.isEmpty();
            Participant member = user.flatMap(found -> userService.nameForNewPlace(found.getId()).map(name -> {
                Participant added = new Participant(sessionId, name, Role.PLAYER);
                added.setUserId(found.getId());
                return participants.save(added);
            })).orElseThrow(() -> Errors.notFound("Nobody with that email has signed in here"));
            return BoardEvent.participantUpdated(participantDto(member, Presence.DISCONNECTED, session));
        } finally {
            if (!unknown) {
                unknownEmails.giveBack(askedBy);
            }
        }
    }

    /** The user with the email to add to the campaign, empty for nobody; refused when they are in it already. */
    private Optional<AppUser> toAdd(UUID sessionId, @Nullable String normalized) {
        List<AppUser> withEmail = normalized == null ? List.of()
                : users.findByEmailOrderByLastSignedInAtDesc(normalized);
        Optional<AppUser> user = withEmail.stream()
                .filter(u -> u.getStatus() != UserStatus.BLOCKED)
                .findFirst()
                .filter(u -> participants.findBySessionIdAndUserId(sessionId, u.getId()).isEmpty());
        // A blocked member gets the same answer as any other: that they are blocked is not said
        if (user.isEmpty() && withEmail.stream().anyMatch(u ->
                participants.findBySessionIdAndUserId(sessionId, u.getId()).isPresent())) {
            throw Errors.badRequest(normalized + " is in the campaign already");
        }
        return user;
    }

    /**
     * The user who asks: the one signed in on the browser, or with nobody signed in the one whose place it is. Not the
     * latter for anybody else in their place, a superadmin on a visit too, who would use up their tries. For a guest,
     * a key that all guests in the campaigns of the same owner share, which leaves the owner their own tries; none in
     * a campaign nobody owns.
     */
    private Optional<UUID> asking(ParticipantPrincipal actor, @Nullable UUID signedInUserId, GameSession session) {
        if (signedInUserId != null || actor.visiting()) {
            return Optional.ofNullable(signedInUserId);
        }
        return participants.findById(actor.participantId()).map(Participant::getUserId)
                .or(() -> Optional.ofNullable(session.getOwnerUserId()).map(owner ->
                        UUID.nameUUIDFromBytes(("guests of " + owner).getBytes(StandardCharsets.UTF_8))));
    }

    /**
     * Refuses the campaign's owner to do {@code what} while their account waits for approval
     * ({@link Users#requireApprovedOwner}). Its other GMs are not asked, who need no approval to be one, nor a
     * superadmin on a visit in the owner's place. {@code signedInUserId} is the user signed in on the browser (null
     * for nobody): one who is not the owner, on a browser that holds the owner's campaign login, is always refused, so
     * that the answer does not tell how it is with the owner's account.
     */
    void requireApprovedIfOwner(ParticipantPrincipal actor, @Nullable UUID signedInUserId, GameSession session,
                                String what) {
        UUID owner = session.getOwnerUserId();
        if (owner == null || actor.visiting() || !userService.approvalNeeded()
                || participants.findById(actor.participantId()).filter(session::isOwnedBy).isEmpty()) {
            return;
        }
        if (!owner.equals(signedInUserId)) {
            throw Errors.forbidden("Only the campaign's owner can do that, signed in as themselves");
        }
        userService.requireApprovedOwner(owner, what);
    }

    /**
     * Requires the campaign's owner, acting as a GM and signed in as themselves ({@code signedInUserId}, see
     * AccessControl.md). Without the sign-in gate, every GM of a campaign nobody owns may do what the owner does: one
     * who is a GM still, as another may have made them a player, or removed them, while they waited for the turn.
     */
    private void requireOwner(ParticipantPrincipal actor, @Nullable UUID signedInUserId, GameSession session) {
        UUID actorUserId = session.getOwnerUserId() == null ? null
                : participants.findById(actor.participantId()).map(Participant::getUserId).orElse(null);
        authorization.requireOwner(actor, session.getId(), session.getOwnerUserId(), actorUserId, signedInUserId);
        if (authorization.gmsOwn(session.getOwnerUserId())) {
            requireGmNow(actor, session);
        }
    }

    /** Requires that the place the actor asks from is a game master's in the campaign as it is in its turn. */
    private void requireGmNow(ParticipantPrincipal actor, GameSession session) {
        if (participants.findByIdAndSessionId(actor.participantId(), session.getId())
                .filter(asking -> asking.getRole() == Role.GM).isEmpty()) {
            throw Errors.forbidden("Only the game master can do that");
        }
    }

    /** The participant of the campaign; 404 when it has none of that id. */
    private @NonNull Participant member(UUID sessionId, UUID participantId) {
        return participants.findByIdAndSessionId(participantId, sessionId)
                .orElseThrow(() -> Errors.notFound("Participant not found"));
    }
}
