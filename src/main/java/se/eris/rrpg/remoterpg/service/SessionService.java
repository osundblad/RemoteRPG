package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.NewOwnerChoices;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.CalendarFeedRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.stream.Collectors;

/**
 * A campaign's life: creating it, renaming it, its join code, its owner, and deleting it, and the list of every
 * campaign for the admin page. Its members, who join and leave and change roles, are {@link CampaignMembers}'.
 */
@Service
@Transactional
public class SessionService {

    /** No 0/O/1/I/L so codes are easy to read out loud. */
    private static final String CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final int CODE_LENGTH = 8;
    /** The longest campaign name (the column is VARCHAR(100)). */
    public static final int MAX_NAME_LENGTH = 100;

    private final SecureRandom random = new SecureRandom();
    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final GameMapRepository maps;
    private final StoredImageRepository images;
    private final ImageDataRepository imageData;
    private final PresenceTracker presence;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final DiceRolls diceRolls;
    /** The rests the GM can take back, forgotten with the campaign. */
    private final Rests rests;
    /** The safety cards no GM got yet, forgotten with the campaign. */
    private final SafetyCards safetyCards;
    /** The moves of the in-game time the GM can take back, forgotten with the campaign. */
    private final TimeKeeper time;
    private final UndoStash undo;
    private final LightService lights;
    /** Where tokens on walls came from, forgotten with the campaign's maps. */
    private final TokenApproaches approaches;
    /** The fights as the players last got them, forgotten with the campaign. */
    private final PlayersFights fights;
    /** What is kept of the fights, forgotten with the campaign's maps. */
    private final CombatTracker combats;
    private final Journeys journeys;
    private final TravelSuggestions suggestions;
    private final SitesHiddenByMoves hiddenByMoves;
    /** What drags showed the players, forgotten with the campaign's maps. */
    private final ShownDrags shownDrags;
    private final PlayState state;
    private final DiscordChannels discordChannels;
    private final KnownPictures pictures;
    private final CalendarFeedRepository calendarFeeds;
    private final AppUserRepository users;
    private final Users accounts;
    /** The campaign's game master is one of its members, named and shown as they are. */
    private final CampaignMembers members;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public SessionService(GameSessionRepository sessions, ParticipantRepository participants, GameMapRepository maps,
                          StoredImageRepository images, ImageDataRepository imageData, PresenceTracker presence,
                          CampaignStates campaignStates,
                          HitLocations hitLocations, CampaignStats campaignStats, DiceRolls diceRolls,
                          AppUserRepository users, CampaignMembers members, UndoStash undo, LightService lights,
                          PlayState state, Rests rests, SafetyCards safetyCards, TimeKeeper time,
                          CalendarFeedRepository calendarFeeds, TokenApproaches approaches, PlayersFights fights,
                          ShownDrags shownDrags, Users accounts, DiscordChannels discordChannels,
                          CombatTracker combats, KnownPictures pictures, Journeys journeys,
                          TravelSuggestions suggestions, SitesHiddenByMoves hiddenByMoves, Limits limits) {
        this.limits = limits;
        this.journeys = journeys;
        this.suggestions = suggestions;
        this.hiddenByMoves = hiddenByMoves;
        this.pictures = pictures;
        this.combats = combats;
        this.accounts = accounts;
        this.discordChannels = discordChannels;
        this.shownDrags = shownDrags;
        this.approaches = approaches;
        this.fights = fights;
        this.calendarFeeds = calendarFeeds;
        this.members = members;
        this.time = time;
        this.rests = rests;
        this.safetyCards = safetyCards;
        this.undo = undo;
        this.lights = lights;
        this.state = state;
        this.diceRolls = diceRolls;
        this.users = users;
        this.campaignStates = campaignStates;
        this.campaignStats = campaignStats;
        this.hitLocations = hitLocations;
        this.images = images;
        this.imageData = imageData;
        this.presence = presence;
        this.sessions = sessions;
        this.participants = participants;
        this.maps = maps;
    }

    /** Whether the caller may do something with a campaign, from its id and its owner (null for nobody). */
    @FunctionalInterface
    public interface OwnerCheck {
        boolean may(UUID sessionId, @Nullable UUID ownerUserId);
    }

    /**
     * Every campaign in the installation, those without an owner first and then newest first, for the admin page: the
     * caller has checked who may. Each says whether the caller may switch to it ({@code canOpen}) and download it
     * ({@code canDownload}), as those answer from its owner. Without a GM only its owner switches to it, the
     * caller's user ({@code userId}, null for none): they are made one ({@link #gameMasterToEnter}).
     */
    @Transactional(readOnly = true)
    public @NonNull List<AdminSessionDto> listAll(@Nullable UUID userId, OwnerCheck canOpen, OwnerCheck canDownload) {
        List<GameSession> all = sessions.findAllByOrderByCreatedAtDesc();
        Map<UUID, String> ownerEmails = users.findAllById(all.stream().map(GameSession::getOwnerUserId)
                        .filter(Objects::nonNull).collect(Collectors.toSet())).stream()
                .collect(Collectors.toMap(AppUser::getId, AppUser::label));
        // As committed, from the database: the list does not read every campaign into memory.
        Map<UUID, List<Participant>> membersOf = participants.findAllCommitted().stream()
                .collect(Collectors.groupingBy(Participant::getSessionId));
        Map<UUID, Long> mapsOf = maps.countCommittedBySession();
        Map<UUID, Long> imagesOf = images.countBySession();
        return all.stream().sorted(Comparator.comparing(session -> session.getOwnerUserId() != null)).map(session -> {
            List<Participant> inIt = membersOf.getOrDefault(session.getId(), List.of());
            String gameMaster = inIt.stream()
                    .filter(member -> member.getRole() == Role.GM)
                    .map(Participant::getDisplayName)
                    .findFirst()
                    .orElse(null);
            return new AdminSessionDto(
                    session.getId(),
                    session.getName(),
                    session.getJoinCode(),
                    gameMaster,
                    inIt.size(),
                    mapsOf.getOrDefault(session.getId(), 0L),
                    imagesOf.getOrDefault(session.getId(), 0L),
                    session.getCreatedAt(),
                    session.getOwnerUserId() == null ? null : ownerEmails.get(session.getOwnerUserId()),
                    session.getOwnerLeftAt(),
                    (gameMaster != null || isOwner(session, userId))
                            && canOpen.may(session.getId(), session.getOwnerUserId()),
                    canDownload.may(session.getId(), session.getOwnerUserId()));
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
    public @NonNull OwnerChange setOwner(UUID sessionId, UUID ownerUserId) {
        GameSession session = sessions.require(sessionId);
        Optional<Participant> previous = session.getOwnerUserId() == null ? Optional.empty()
                : participants.findBySessionIdAndUserId(sessionId, session.getOwnerUserId());
        // Again in the campaign's turn: one whose account is being deleted would take the campaign with them
        accounts.requireMayReceive(ownerUserId);
        List<BoardEvent> offerEnded = members.endOffer(session);
        session.setOwnerUserId(ownerUserId);
        OwnerChange change = ownersGameMaster(session);
        List<BoardEvent> events = new ArrayList<>(change.events());
        events.addAll(offerEnded);
        if (change.events().isEmpty()) {
            // a game master already: only whether they are the owner changed
            events.add(updated(change.gameMaster().participantId(), session));
        }
        previous.filter(p -> !p.getId().equals(change.gameMaster().participantId()))
                .ifPresent(p -> events.add(updated(p.getId(), session)));
        return new OwnerChange(change.gameMaster(), events, change.promoted());
    }

    /**
     * Who the campaign can be given to ({@link #setOwner}), of the {@code approved} users: all but its owner, those in it
     * first (its GMs, then its players), else in the order given; and what becomes of its owner. When nobody owns it
     * the admin {@code asking} comes before them, as taking it over is one way to look after it. For a caller who has
     * checked that the actor is an admin.
     */
    @Transactional(readOnly = true)
    public @NonNull NewOwnerChoices newOwnerChoices(UUID sessionId, List<AdminUserDto> approved,
                                                    @Nullable UUID asking) {
        UUID owner = sessions.require(sessionId).getOwnerUserId();
        List<Participant> inIt = participants.findBySessionIdOrderByCreatedAt(sessionId);
        Map<UUID, Role> places = inIt.stream().filter(member -> member.getUserId() != null)
                .collect(Collectors.toMap(Participant::getUserId, Participant::getRole, (first, _) -> first));
        List<NewOwnerChoices.Choice> choices = approved.stream()
                .filter(user -> !user.id().equals(owner))
                .map(user -> new NewOwnerChoices.Choice(user.id(), user.displayName(), user.email(), user.methods(),
                        user.createdAt(), places.get(user.id())))
                .sorted(Comparator.comparing((NewOwnerChoices.Choice choice) ->
                                owner != null || !choice.id().equals(asking))
                        .thenComparing(NewOwnerChoices.Choice::place,
                                Comparator.nullsLast(Comparator.comparing((Role place) -> place != Role.GM))))
                .toList();
        return new NewOwnerChoices(
                owner == null ? null : users.findById(owner).map(AppUser::getDisplayName).orElse(null),
                owner != null && places.get(owner) == Role.GM,
                choices.stream().anyMatch(choice -> choice.id().equals(asking)) ? asking : null,
                choices);
    }

    /**
     * The owner's own game master of the campaign, for its owner switching to it: their participant, made a GM if it
     * is not, or a new one when they are not in it (as for a campaign given to them before owners were always its
     * GMs). They never switch in as another person.
     */
    private @NonNull OwnerChange ownersGameMaster(GameSession session) {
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
        String name = accounts.nameForNewPlace(userId).orElseThrow(() -> Errors.notFound("User not found"));
        Participant gm = new Participant(session.getId(), name, Role.GM);
        gm.setUserId(userId);
        gm = participants.save(gm);
        return new OwnerChange(info(session, gm),
                List.of(BoardEvent.participantJoined(members.participantDto(gm, Presence.DISCONNECTED, session))),
                null);
    }

    private BoardEvent updated(UUID participantId, GameSession session) {
        return members.updated(participants.findById(participantId).orElseThrow(), session);
    }

    /**
     * Deletes a campaign and all of its data, without asking who wants it: for the server's own housekeeping. Returns
     * who was in it, whose connections the caller closes once it is gone.
     */
    public List<UUID> deleteCampaign(UUID sessionId) {
        GameSession session = sessions.findAlsoInTrash(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        List<UUID> inIt = participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .map(Participant::getId).toList();
        List<UUID> mapIds = maps.findBySessionIdOrderBySortOrder(sessionId).stream().map(GameMap::getId).toList();
        images.deleteBySessionId(sessionId); // images predate the foreign-key cascades and have no session FK
        imageData.deleteBySessionId(sessionId); // after the pictures that show them
        sessions.delete(session); // with everything of it (its sheet layouts are columns of its row)
        calendarFeeds.deleteByParticipantIds(inIt); // the guests' calendar addresses, which no foreign key takes
        // What the server keeps of it in memory goes once it is gone for good: when the deletion fails, it is kept.
        state.afterCommit(() -> {
            presence.removeSession(sessionId);
            diceRolls.forget(sessionId);
            rests.forget(sessionId);
            journeys.forget(sessionId);
            time.forget(sessionId);
            safetyCards.forgetCampaign(sessionId);
            undo.forgetCampaign(sessionId);
            lights.forget(mapIds);
            approaches.forgetMaps(mapIds);
            fights.forget(mapIds);
            combats.forgetMaps(mapIds);
            suggestions.forgetMaps(mapIds);
            hiddenByMoves.forgetMaps(mapIds);
            shownDrags.forget(mapIds);
            discordChannels.forget(sessionId);
            pictures.deleted(sessionId);
        });
        return inIt;
    }

    /**
     * The game master of any campaign, with their rejoin key, for a superadmin switching to it (see AccessControl.md):
     * the owner's own participant when they are in it, else the first GM, such as the guest who ran a campaign from
     * before user accounts. Nobody else switches in as another person (see {@link #ownersGameMaster(GameSession)}).
     */
    @Transactional(readOnly = true)
    public SessionInfo gameMasterOf(UUID sessionId) {
        GameSession session = sessions.require(sessionId);
        Participant gm = participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .filter(member -> member.getRole() == Role.GM)
                .min(Comparator.comparing((Participant member) -> !session.isOwnedBy(member)))
                .orElseThrow(() -> Errors.notFound("The campaign has no game master now: give it to somebody first"));
        return info(session, gm);
    }

    /**
     * The game master someone who may open the campaign switches in as (see AccessControl.md): a superadmin as its
     * game master ({@link #gameMasterOf}), changing nothing about them; its owner ({@code userId}), a superadmin too
     * when it has no GM, as their own participant, made one of its GMs when they are not
     * ({@link #ownersGameMaster(GameSession)}); in a campaign nobody owns, a GM of it ({@code login}) as themselves.
     */
    public @NonNull OwnerChange gameMasterToEnter(UUID sessionId, boolean superadmin, @Nullable UUID userId,
                                                  Optional<ParticipantPrincipal> login) {
        GameSession session = sessions.require(sessionId);
        if (superadmin && (hasGameMaster(sessionId) || !isOwner(session, userId))) {
            return new OwnerChange(gameMasterOf(sessionId), List.of(), null);
        }
        if (session.getOwnerUserId() != null) {
            return ownersGameMaster(session);
        }
        return new OwnerChange(me(login.orElseThrow()), List.of(), null);
    }

    private boolean hasGameMaster(UUID sessionId) {
        return participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .anyMatch(member -> member.getRole() == Role.GM);
    }

    private static boolean isOwner(GameSession session, @Nullable UUID userId) {
        return userId != null && userId.equals(session.getOwnerUserId());
    }

    /**
     * A new campaign with the caller as its game master. A signed-in {@code userId} owns it and is its GM (see
     * AccessControl.md); null creates it for a guest GM, as without the sign-in gate.
     */
    public SessionInfo create(CreateSessionRequest request, UUID userId) {
        return withNameNow(createToFill(request, userId), userId);
    }

    /**
     * A new campaign as {@link #create} makes it, for who then fills it in the same transaction, which may take a
     * while, and calls {@link #withNameNow} last.
     */
    SessionInfo createToFill(CreateSessionRequest request, @Nullable UUID userId) {
        String gmName = userId == null ? members.nameFor(null, request.displayName()) : members.nameOf(userId);
        if (userId == null) {
            limits.requireLength(Limit.DISPLAY_NAME_LENGTH, "Name", gmName, null);
        }
        String name = validName(request.sessionName());
        limits.requireLength(Limit.CAMPAIGN_NAME_LENGTH, "Campaign name", name, null);
        GameSession newSession = new GameSession(name, newJoinCode());
        newSession.setOwnerUserId(userId);
        newSession.setRules(newSession.getRules().withTools(toolsForNew(request, userId)));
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

    /**
     * The campaign just made, its game master called what the signed-in user (null: a guest, who keeps the name they
     * typed) is called now. The last thing done for it, as a new display name of theirs waits from here until the
     * campaign is saved (see {@link Users#nameForNewPlace}).
     */
    SessionInfo withNameNow(SessionInfo made, @Nullable UUID userId) {
        if (userId == null) {
            return made;
        }
        String name = accounts.nameForNewPlace(userId).orElseThrow(() -> Errors.notFound("No such user"));
        participants.findById(made.participantId()).orElseThrow().setDisplayName(name);
        return made.withDisplayName(name);
    }

    /**
     * The tools a new campaign starts with: a signed-in creator's from their account (so a tab left open with older
     * ones cannot start it with those), a guest's those they sent from their browser, else the first defaults.
     */
    private Set<BoardTool> toolsForNew(CreateSessionRequest request, @Nullable UUID userId) {
        if (userId == null) {
            return BoardTool.setOf(BoardTool.named(request.tools()), BoardTool.FIRST_DEFAULTS);
        }
        return users.findById(userId)
                .map(user -> user.getSettings().toolsForNewCampaigns())
                .orElse(BoardTool.FIRST_DEFAULTS);
    }

    /** GM: gives the campaign a new name (stripped), for everybody in it. */
    public BoardEvent rename(ParticipantPrincipal actor, UUID sessionId, String name) {
        Authorization.requireGm(actor, sessionId);
        return rename(sessionId, name);
    }

    /**
     * Gives the member's campaign a new name, from its row on the home page: for any GM of it, asked again in the
     * campaign's turn, as one may have been made a player a moment before. In a transaction of its own in that turn, in
     * which {@code publish} gets the event for everybody in it. Returns the name as stored.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public @NonNull String rename(Memberships.Member member, String name, Consumer<BoardEvent> publish) {
        AtomicReference<String> stored = new AtomicReference<>();
        state.inCampaignTurn(member.sessionId(), () -> {
            boolean stillGm = participants.findByIdAndSessionId(member.participantId(), member.sessionId())
                    .map(now -> now.getRole() == Role.GM).orElse(false);
            if (!stillGm || !member.mayRename()) {
                throw Errors.forbidden("Only a game master can rename the campaign");
            }
            return rename(member.sessionId(), name);
        }, event -> {
            stored.set(event.sessionName());
            publish.accept(event);
        });
        return stored.get();
    }

    /**
     * Gives the campaign a new name (stripped), for a caller who has checked who may: a GM of it, or an admin of the
     * server. Returns the event for everybody in it.
     */
    public @NonNull BoardEvent rename(UUID sessionId, String name) {
        GameSession session = sessions.require(sessionId);
        String valid = validName(name);
        limits.requireLength(Limit.CAMPAIGN_NAME_LENGTH, "Campaign name", valid, session.getName());
        session.setName(valid);
        return BoardEvent.sessionRenamed(session.getName());
    }

    /** The name stripped; 1-{@link #MAX_NAME_LENGTH} characters. */
    static String validName(String name) {
        return BoardValidation.name(name, MAX_NAME_LENGTH, "Campaign name");
    }

    /**
     * GM: a new join code; the old one no longer lets anyone join. Not for the campaign's owner while their account
     * waits for approval ({@code signedInUserId}: the user signed in on the browser, null for nobody). Returns the new
     * code.
     */
    public String newJoinCode(ParticipantPrincipal actor, @Nullable UUID signedInUserId, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        members.requireApprovedIfOwner(actor, signedInUserId, session, "make a new invitation code");
        session.setJoinCode(newJoinCode());
        return session.getJoinCode();
    }

    /** How many campaigns nobody owns, but those in the trash. */
    @Transactional(readOnly = true)
    public long countOwnerless() {
        return sessions.countOwnerless();
    }

    /** Whether there is a campaign of the id, not in the trash. */
    @Transactional(readOnly = true)
    public boolean exists(UUID sessionId) {
        return sessions.findById(sessionId).isPresent();
    }

    /** The user who owns the campaign, or null when nobody does; 404 when there is no such campaign. */
    @Transactional(readOnly = true)
    public UUID ownerOf(UUID sessionId) {
        return sessions.require(sessionId)
                .getOwnerUserId();
    }

    /**
     * Whether the caller owns the campaign, or (for a campaign nobody owns) is one of its GMs, as the campaign is now;
     * not a superadmin who switched to such a place.
     */
    @Transactional(readOnly = true)
    public boolean ownsOrRuns(ParticipantPrincipal actor, UUID sessionId) {
        return actor.isGm() && !actor.visiting() && actor.sessionId().equals(sessionId) && sessions.findById(sessionId)
                .flatMap(session -> participants.findByIdAndSessionId(actor.participantId(), sessionId)
                        .filter(asking -> session.getOwnerUserId() == null ? asking.getRole() == Role.GM
                                : session.isOwnedBy(asking)))
                .isPresent();
    }

    @Transactional(readOnly = true)
    public SessionInfo me(ParticipantPrincipal actor) {
        GameSession session = sessions.findById(actor.sessionId())
                .orElseThrow(() -> Errors.notFound("Session no longer exists"));
        Participant participant = participants.findByIdAndSessionId(actor.participantId(), actor.sessionId())
                .orElseThrow(() -> Errors.notFound("Participant no longer exists"));
        return info(session, participant, actor.asPlayer());
    }

    static SessionInfo info(GameSession session, Participant participant) {
        return info(session, participant, false);
    }

    /** The participant as they act: as a player, for a GM who entered as one ({@code asPlayer}). */
    static @NonNull SessionInfo info(GameSession session, Participant participant, boolean asPlayer) {
        Role role = asPlayer ? Role.PLAYER : participant.getRole();
        return new SessionInfo(
                session.getId(),
                session.getName(),
                role == Role.GM ? session.getJoinCode() : null,
                participant.getId(),
                participant.getDisplayName(),
                role,
                participant.getRejoinKey(),
                session.isOwnedBy(participant),
                asPlayer && participant.getRole() == Role.GM,
                session.getRules().campaignImageId(),
                null,
                false,
                false,
                false,
                false,
                participant.getArchivedAt() != null,
                false,
                false);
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
