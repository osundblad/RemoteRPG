package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.service.Users;

import java.io.Serial;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * What a sign-in (Google, Discord or Telegram) may do right now: its role is worked out on every request (see
 * {@link Users}), so the authorities kept with the sign-in never go stale.
 * <p>
 * A sign-in and a campaign login are each kept with how many times their user had been blocked when they were made
 * ({@link AppUser#getTimesBlocked}), and count only while that is still so: blocking a user ends every sign-in and
 * login of theirs made before, on every browser, also those made at the very moment of the block and those on a
 * browser signed in as somebody else, and letting them back in does not bring any of them back. A campaign login is
 * kept with whose place it was too ({@link KeptWith}), and counts only while the place is still that user's: those
 * made while a place was a guest's work no more once a user has taken it over.
 */
@Component
public class UserAccess {

    /**
     * The sign-in on a browser as its user is now: the account it signed in with, its user (null when the account has
     * none, which a sign-in records), and what it may do now.
     */
    public record SignedIn(Users.Account account, AppUser user, Users.ServerRole role) {
    }

    /**
     * The request attribute that keeps the request's sign-in as it is now (see {@link #keep}).
     */
    private static final String SIGNED_IN = UserAccess.class.getName() + ".signedIn";

    /**
     * The session attribute that keeps how many times the user of the browser's sign-in had been blocked then.
     */
    static final String SIGN_IN_KEPT = UserAccess.class.getName() + ".signInKept";

    /**
     * A sign-in's account, and how many times its user had been blocked when it was made.
     */
    record SignInKept(SignInProvider provider, String subject, int timesBlocked) {
    }

    private final Users users;
    private final ParticipantRepository participants;

    public UserAccess(Users users, ParticipantRepository participants) {
        this.users = users;
        this.participants = participants;
    }

    /**
     * The account of a sign-in kept with a request (see {@link #accountOf(SignInProvider, OAuth2User)}).
     */
    public static Optional<Users.Account> accountOf(Authentication authentication) {
        if (!(authentication instanceof OAuth2AuthenticationToken token)) {
            return Optional.empty();
        } else {
            token.getPrincipal().getName();
        }
        return SignInProvider.ofRegistration(token.getAuthorizedClientRegistrationId())
                .map(provider -> accountOf(provider, token.getPrincipal()));
    }

    /**
     * The account of a sign-in, from what its provider gave: Google ({@code sub}, {@code email},
     * {@code email_verified}, {@code name}), Discord ({@code id}, {@code email}, {@code verified},
     * {@code global_name} or {@code username}) or Telegram ({@code id}, names, no email). Used both when the user
     * signs in and for every request after. An email counts as verified when the provider says true, as a boolean or
     * as the text "true".
     */
    public static Users.Account accountOf(SignInProvider provider, OAuth2User user) {
        String subject = user.getName();
        return switch (provider) {
            case GOOGLE -> Users.Account.google(text(user, "sub", subject), text(user, "email"),
                    yes(user, "email_verified"), text(user, "name"));
            case DISCORD -> new Users.Account(SignInProvider.DISCORD, subject, text(user, "email"),
                    yes(user, "verified"), text(user, "global_name", text(user, "username")));
            case TELEGRAM -> new Users.Account(SignInProvider.TELEGRAM, subject, null, false,
                    TelegramLogin.displayName(user.getAttributes()));
        };
    }

    private static String text(OAuth2User user, String attribute) {
        return text(user, attribute, null);
    }

    private static String text(OAuth2User user, String attribute, String otherwise) {
        Object value = user.getAttribute(attribute);
        return value == null ? otherwise : value.toString();
    }

    private static boolean yes(OAuth2User user, String attribute) {
        Object value = user.getAttribute(attribute);
        return Boolean.TRUE.equals(value) || "true".equals(String.valueOf(value));
    }

    /**
     * The sign-in (Google, Discord or Telegram) kept in the request's HTTP session. {@link CampaignLoginFilter} makes
     * each request the tab's campaign login, so the sign-in is read from the session, not from the request's
     * authentication.
     */
    public static @NonNull Optional<OAuth2AuthenticationToken> signIn(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return Optional.empty();
        }
        Object stored = session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        return stored instanceof SecurityContext context
                && context.getAuthentication() instanceof OAuth2AuthenticationToken token
                ? Optional.of(token)
                : Optional.empty();
    }

    /**
     * The sign-in on this browser with its user and role, read once for a request that needs more than one of them;
     * empty for none, a blocked user, or one made before their user was last blocked. Read once for a request at all
     * when {@link CampaignLoginFilter} read it already (see {@link #keep}).
     */
    @SuppressWarnings("unchecked")
    public Optional<SignedIn> currentSignIn(HttpServletRequest request) {
        if (request.getAttribute(SIGNED_IN) instanceof Optional<?> kept) {
            return (Optional<SignedIn>) kept;
        }
        return signedIn(signIn(request).orElse(null), request.getSession(false));
    }

    /**
     * The sign-in (as kept with a request: see {@link #accountOf(Authentication)}) in the browser's HTTP session
     * ({@code session}; null for none) with its user and role as they are now; empty for none, a blocked user, or one
     * made before their user was last blocked (see {@link #keepSignIn}).
     */
    public Optional<SignedIn> signedIn(Authentication signIn, HttpSession session) {
        return accountOf(signIn).flatMap(account -> signedInAs(account, session));
    }

    /**
     * The account's sign-in in the HTTP session ({@code session}; null for none) as it is now: see {@link #signedIn}.
     */
    private Optional<SignedIn> signedInAs(Users.Account account, HttpSession session) {
        Users.SignIn now = users.signInOf(account);
        return Optional.of(new SignedIn(account, now.user(), now.role()))
                .filter(signedIn -> signedIn.role() != Users.ServerRole.BLOCKED)
                .filter(signedIn -> signedIn.user() == null
                        || signedIn.user().getTimesBlocked() == timesBlockedKept(session, signedIn.account()));
    }

    /**
     * Keeps with the browser's sign-in how many times its user had been blocked when it was made, as read with the
     * status that let it in ({@link Users#record}): it counts only while that is still so.
     */
    public static void keepSignIn(HttpSession session, Users.Account account, int timesBlocked) {
        session.setAttribute(SIGN_IN_KEPT, new SignInKept(account.provider(), account.subject(), timesBlocked));
    }

    /**
     * How many times the user of the session's sign-in of the account had been blocked when it was made; 0 for a
     * sign-in from before that was kept, as for one of another account.
     */
    private static int timesBlockedKept(@Nullable HttpSession session, Users.Account account) {
        return session != null
                && session.getAttribute(SIGN_IN_KEPT) instanceof SignInKept(SignInProvider provider, String subject, int timesBlocked)
                && provider == account.provider() && Objects.equals(subject, account.subject())
                ? timesBlocked : 0;
    }

    /**
     * Keeps the request's sign-in as {@link CampaignLoginFilter} read it at the start of the request, so that
     * {@link #currentSignIn} does not read it again.
     */
    static void keep(HttpServletRequest request, Optional<SignedIn> signedIn) {
        request.setAttribute(SIGNED_IN, signedIn);
    }

    /**
     * Whether the sign-in the request was let in with (kept by {@link #keep} as {@link CampaignLoginFilter} read it, as
     * the request arrived) still counts as it did: its account of the same user, with at least the same role (one
     * gained meanwhile changes nothing, as the request has the roles it was let in with). True for a request let in
     * without one.
     */
    public boolean signInStillAsLetIn(HttpServletRequest request) {
        if (!(request.getAttribute(SIGNED_IN) instanceof Optional<?> kept) || kept.isEmpty()) {
            return true;
        }
        SignedIn then = (SignedIn) kept.get();
        return signedInAs(then.account(), request.getSession(false))
                .filter(now -> now.role().compareTo(then.role()) >= 0
                        && Objects.equals(idOf(now.user()), idOf(then.user())))
                .isPresent();
    }

    private static @Nullable UUID idOf(@Nullable AppUser user) {
        return user == null ? null : user.getId();
    }

    /**
     * The user signed in on this browser; empty for none, or a blocked one.
     */
    public Optional<AppUser> currentUser(HttpServletRequest request) {
        return currentSignIn(request).map(SignedIn::user);
    }

    /**
     * The id of the user signed in on this browser; empty for none, or a blocked one.
     */
    public Optional<UUID> currentUserId(HttpServletRequest request) {
        return currentUser(request).map(AppUser::getId);
    }

    /**
     * Whether the account is a superadmin's now: as the sign-in a switch to a campaign was let in with, for its
     * WebSocket connection, which no longer has the browser's session (see {@link LoginDetails#visitor}).
     */
    public boolean superadmin(Users.Account account) {
        return users.roleOf(account) == Users.ServerRole.SUPERADMIN;
    }

    /** Whether a superadmin is signed in on this browser: only then does a login of a switch to a campaign count. */
    public boolean superadmin(HttpServletRequest request) {
        return currentSignIn(request).filter(signedIn -> signedIn.role() == Users.ServerRole.SUPERADMIN).isPresent();
    }

    /**
     * A participant as they are now, and how many times their user has been blocked ({@link Users#timesBlocked}:
     * {@link Users#NEVER_COUNTS} while blocked; null for a guest, or a user who no longer exists, whose logins do not
     * count), and the ids of the ways that user signs in now (none for a guest).
     */
    public record ParticipantNow(Participant participant, @Nullable Integer timesBlocked, Set<UUID> ways) {

        /** A participant whose user's ways to sign in are none that a login was kept with. */
        public ParticipantNow(Participant participant, @Nullable Integer timesBlocked) {
            this(participant, timesBlocked, Set.of());
        }

        /**
         * Whether the participant's user is blocked now.
         */
        public boolean blocked() {
            return timesBlocked != null && timesBlocked == Users.NEVER_COUNTS;
        }

        /**
         * Whether a login of the participant kept with {@code kept} still works.
         */
        public boolean counts(KeptWith kept) {
            return UserAccess.counts(participant.getUserId(), timesBlocked, ways, kept);
        }
    }

    /**
     * What a campaign login is kept with, and counts only while it is still so: the user whose place it was when it was
     * made (null for a guest's place), how many times that user had been blocked then (0 for a guest's), and the id of
     * the way to sign in ({@link UserIdentity}) the browser was signed in with as that user, which must still be one of
     * theirs: removing a way to sign in ends the logins made with it, also on a browser signed in as somebody else by
     * then. A null {@code way} says nothing of it, and counts whichever ways they have: a guest's place, a superadmin's
     * switch, or a login kept before this was.
     */
    public record KeptWith(@Nullable UUID userId, int timesBlocked, @Nullable UUID way) implements Serializable {
        @Serial
        private static final long serialVersionUID = 1L;

        /** One that says nothing of the way to sign in. */
        public KeptWith(@Nullable UUID userId, int timesBlocked) {
            this(userId, timesBlocked, null);
        }

        /**
         * What a login of a guest's place is kept with.
         */
        public static final KeptWith GUEST = new KeptWith(null, 0);
    }

    /**
     * The participant as they are now (see {@link ParticipantNow}), while they still exist.
     */
    public Optional<ParticipantNow> participantNow(UUID participantId) {
        return participants.findById(participantId).map(this::now);
    }

    private ParticipantNow now(Participant participant) {
        Users.LoginsOf user = participant.getUserId() == null ? null
                : users.loginsOf(Set.of(participant.getUserId())).get(participant.getUserId());
        return user == null ? new ParticipantNow(participant, null)
                : new ParticipantNow(participant, user.timesBlocked(), user.ways());
    }

    /**
     * The participant of a campaign login as they are now, when the login still works: they still exist, are the
     * place of the user they were when the login was made, and are no user who is blocked now nor has been blocked
     * since ({@code kept}: see {@link #keptWithFor}). Empty otherwise. They are looked up in the login's campaign, so
     * that a check within a transaction keeps no connection while the campaign is read into memory.
     */
    public Optional<Participant> activeParticipant(ParticipantPrincipal login, KeptWith kept) {
        return participants.findOutOfTrash(login.participantId(), login.sessionId())
                .map(this::now).filter(now -> now.counts(kept)).map(ParticipantNow::participant);
    }

    /**
     * Which of a browser's campaign logins still work, as
     * {@link #activeParticipant(ParticipantPrincipal, KeptWith)}: the logins are given as the
     * participant's id and what the login was kept with; their participants as committed, which are not read into
     * memory for this.
     */
    public @NonNull Set<UUID> working(Map<UUID, KeptWith> logins) {
        return working(logins, participants.findCommitted(logins.keySet()));
    }

    /** {@link #working(Map)}, of the logins to campaigns in the trash, which let nobody in while they are there. */
    public @NonNull Set<UUID> workingInTrash(Map<UUID, KeptWith> logins) {
        return working(logins, participants.findCommittedInTrash(logins.keySet()));
    }

    private Set<UUID> working(Map<UUID, KeptWith> logins, Map<UUID, Participant> found) {
        Map<UUID, Users.LoginsOf> theirs = users.loginsOf(found.values().stream().map(Participant::getUserId)
                .filter(Objects::nonNull).collect(Collectors.toSet()));
        return found.values().stream()
                .filter(participant -> {
                    Users.LoginsOf user = participant.getUserId() == null ? null : theirs.get(participant.getUserId());
                    return counts(participant.getUserId(), user == null ? null : user.timesBlocked(),
                            user == null ? Set.of() : user.ways(), logins.get(participant.getId()));
                })
                .map(Participant::getId)
                .collect(Collectors.toSet());
    }

    /**
     * Whether a login kept with {@code kept} counts, given whose place the participant is now ({@code userNow}; null
     * for a guest's), how many times that user has been blocked now ({@code timesBlockedNow}; null for a guest, or a
     * user who no longer exists: a login of theirs ended with them) and the ids of the ways they sign in now.
     */
    public static boolean counts(@Nullable UUID userNow, @Nullable Integer timesBlockedNow, Set<UUID> waysNow,
                                 KeptWith kept) {
        return Objects.equals(userNow, kept.userId()) && (userNow == null || timesBlockedNow != null
                && timesBlockedNow != Users.NEVER_COUNTS && timesBlockedNow == kept.timesBlocked()
                && (kept.way() == null || waysNow.contains(kept.way())));
    }

    /**
     * What a login of a place of the user signed in on this browser is kept with now: the user, how many times they had
     * been blocked as the request was let in, and the way they are signed in with ({@link KeptWith#way}). Empty when
     * nobody is.
     */
    public Optional<KeptWith> keptWithSignIn(HttpServletRequest request) {
        return currentSignIn(request).filter(signedIn -> signedIn.user() != null)
                .map(signedIn -> users.wayOf(signedIn.account())
                        .map(way -> new KeptWith(signedIn.user().getId(), signedIn.user().getTimesBlocked(), way))
                        // Taken from them since the request was let in: a login made with it is none
                        .orElseGet(() -> new KeptWith(signedIn.user().getId(), Users.NEVER_COUNTS)));
    }

    /**
     * What a campaign login of the participant made now is kept with: their user, and how many times that user has been
     * blocked, read now ({@link Users#NEVER_COUNTS} while they are blocked); {@link KeptWith#GUEST} for a guest's
     * place, or a participant who no longer exists.
     */
    @NonNull
    public KeptWith keptWithFor(UUID participantId) {
        UUID userId = participants.findCommitted(Set.of(participantId)).values().stream()
                .map(Participant::getUserId).filter(Objects::nonNull).findFirst().orElse(null);
        return userId == null ? KeptWith.GUEST
                : new KeptWith(userId, users.timesBlocked(Set.of(userId)).getOrDefault(userId, 0));
    }

    /**
     * The authorities of a role: the host role for approved users, and the admin roles above.
     */
    public static List<GrantedAuthority> authoritiesOf(Users.ServerRole role) {
        List<GrantedAuthority> authorities = new ArrayList<>();
        if (role.canHost()) {
            authorities.add(new SimpleGrantedAuthority("ROLE_" + RrpgAuthProperties.HOST_ROLE));
        }
        if (role.isAdmin()) {
            authorities.add(new SimpleGrantedAuthority("ROLE_" + RrpgAuthProperties.ADMIN_ROLE));
        }
        if (role == Users.ServerRole.SUPERADMIN) {
            authorities.add(new SimpleGrantedAuthority("ROLE_" + RrpgAuthProperties.SUPERADMIN_ROLE));
        }
        return authorities;
    }
}
