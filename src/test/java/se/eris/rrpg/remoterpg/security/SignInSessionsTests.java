package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.jdbc.core.JdbcOperations;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.MapSession;
import org.springframework.transaction.support.TransactionOperations;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.sql.SQLTransientConnectionException;
import java.time.Clock;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Ending the sessions of a user's sign-ins, also when the database fails at some of them. */
@SuppressWarnings("unchecked")
class SignInSessionsTests {

    private final FindByIndexNameSessionRepository<MapSession> sessions = mock(FindByIndexNameSessionRepository.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final SignInSessions signIns = new SignInSessions(sessions, new SignedInRequests(), sockets);
    private final Consumer<String> ended = mock(Consumer.class);

    /** One of a user's ways to sign in, and the sessions signed in with it. */
    private UserIdentity way(SignInProvider provider, String subject, String... ids) {
        UserIdentity way = mock(UserIdentity.class);
        when(way.getProvider()).thenReturn(provider);
        when(way.getSubject()).thenReturn(subject);
        Map<String, MapSession> found = new LinkedHashMap<>();
        for (String id : ids) {
            found.put(id, signedIn(id, provider, subject));
        }
        when(sessions.findByPrincipalName(subject)).thenReturn(found);
        when(sessions.findByIndexNameAndIndexValue(FindByIndexNameSessionRepository.PRINCIPAL_NAME_INDEX_NAME,
                subject)).thenReturn(found);
        return way;
    }

    private static MapSession signedIn(String id, SignInProvider provider, String subject) {
        MapSession session = new MapSession(id);
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(
                        new DefaultOAuth2User(List.of(), Map.of("sub", subject), "sub"), List.of(),
                        provider.registrationId())));
        return session;
    }

    @Test
    void everySessionEndsBeforeAnyBoardCloses_andWhyIsToldBeforeThatToo() {
        UserIdentity way = way(SignInProvider.TELEGRAM, "1", "a", "b");

        signIns.endAll(List.of(way), ended);

        InOrder order = inOrder(sessions, ended, sockets);
        order.verify(sessions).deleteById("a");
        order.verify(sessions).deleteById("b");
        order.verify(ended).accept("a");
        order.verify(ended).accept("b");
        order.verify(sockets).closeBrowser("a");
        order.verify(sockets).closeBrowser("b");
    }

    @Test
    void oneThatCannotBeEndedKeepsNoneOfTheOthers_andTheFailureIsThrownOnceAllIsDone() {
        UserIdentity first = way(SignInProvider.TELEGRAM, "1", "a", "b");
        UserIdentity second = way(SignInProvider.GOOGLE, "2", "c");
        RuntimeException away = new IllegalStateException("The database is away");
        RuntimeException still = new IllegalStateException("The database is still away");
        doThrow(away).when(sessions).deleteById("a");
        doThrow(still).when(sessions).deleteById("b");

        assertThatThrownBy(() -> signIns.endAll(List.of(first, second), ended)).isSameAs(away);

        assertThat(away.getSuppressed()).containsExactly(still);
        verify(sessions).deleteById("c");
        for (String id : List.of("a", "b", "c")) {
            verify(ended).accept(id);
            verify(sockets).closeBrowser(id);
        }
    }

    @Test
    void sessionsThatCannotBeListedKeepNoneOfAnotherWaysOpen() {
        UserIdentity first = way(SignInProvider.TELEGRAM, "1");
        UserIdentity second = way(SignInProvider.GOOGLE, "2", "c");
        RuntimeException away = new IllegalStateException("The database is away");
        when(sessions.findByPrincipalName("1")).thenThrow(away);

        assertThatThrownBy(() -> signIns.endAll(List.of(first, second))).isSameAs(away);

        verify(sessions).deleteById("c");
        verify(sockets).closeBrowser("c");
    }

    @Test
    void theSameSubjectAtAnotherProviderIsLeftAlone() {
        UserIdentity way = way(SignInProvider.TELEGRAM, "1");
        when(sessions.findByPrincipalName("1")).thenReturn(Map.of("d", signedIn("d", SignInProvider.DISCORD, "1")));

        signIns.endAll(List.of(way));

        verify(sessions, never()).deleteById(any());
        verify(sockets, never()).closeBrowser(any());
    }

    /** The sessions kept in memory, in front of the mocked ones of the database. */
    private KeptSessionRepository<MapSession> inMemory() {
        return new KeptSessionRepository<>(sessions, new KeptSessions(mock(JdbcOperations.class),
                TransactionOperations.withoutTransaction(), true, 10, Duration.ofSeconds(30), Clock.systemUTC()),
                new NextSessionId(), _ -> new byte[0], _ -> "", new SignedInRequests());
    }

    @Test
    void keptInMemory_theBoardsCloseBeforeTheDatabaseIsAsked_andTheSessionsHaveEndedThen() {
        KeptSessionRepository<MapSession> kept = inMemory();
        UserIdentity way = way(SignInProvider.TELEGRAM, "1", "a", "b");
        when(sessions.findById(any())).thenAnswer(call -> new MapSession(call.<String>getArgument(0)));
        doAnswer(_ -> {
            assertThat(kept.findById("a")).isNull();
            assertThat(kept.findById("b")).isNull();
            return null;
        }).when(sockets).closeBrowser(any());

        new SignInSessions(kept, new SignedInRequests(), sockets).endAll(List.of(way));

        InOrder order = inOrder(sessions, sockets);
        order.verify(sockets).closeBrowser("a");
        order.verify(sockets).closeBrowser("b");
        order.verify(sessions).deleteById("a");
        order.verify(sessions).deleteById("b");
    }

    /** Each deletion would wait for a connection as long: the rest are left for when the database gives one. */
    @Test
    void aDatabaseThatGivesNoConnectionIsAskedOnce_andTheRowsAreDeletedLater() {
        KeptSessionRepository<MapSession> kept = inMemory();
        SignInSessions ending = new SignInSessions(kept, new SignedInRequests(), sockets);
        UserIdentity way = way(SignInProvider.TELEGRAM, "1", "a", "b");
        when(sessions.findById(any())).thenAnswer(call -> new MapSession(call.<String>getArgument(0)));
        RuntimeException away = new TransientDataAccessResourceException("No connection",
                new SQLTransientConnectionException("The pool gave none in time")); // as the app's lazy pool fails;
        doThrow(away).when(sessions).deleteById(any());

        assertThatThrownBy(() -> ending.endAll(List.of(way))).isSameAs(away);
        ending.deleteLeft();

        verify(sessions, times(2)).deleteById(any()); // once each time
        verify(sockets).closeBrowser("a");
        verify(sockets).closeBrowser("b");
        assertThat(kept.findById("b")).as("ended all the same").isNull();
        assertThat(kept.findByPrincipalName("1")).isEmpty();

        doNothing().when(sessions).deleteById(any());
        ending.deleteLeft();
        verify(sessions, atLeastOnce()).deleteById("a");
        verify(sessions, atLeastOnce()).deleteById("b");
        clearInvocations(sessions);
        ending.deleteLeft();
        verifyNoInteractions(sessions);
    }

    /** What a request read of the session before it ended is not written back, while its row is still there. */
    @Test
    void nothingIsWrittenOfASessionThatHasEnded_whileItsRowIsLeft() {
        KeptSessionRepository<MapSession> kept = inMemory();
        MapSession stored = signedIn("a", SignInProvider.TELEGRAM, "1");
        when(sessions.findById("a")).thenReturn(stored);
        when(sessions.findById("b")).thenReturn(new MapSession("b"));
        KeptSessionRepository.Copy signedIn = kept.findById("a");
        KeptSessionRepository.Copy nobodys = kept.findById("b");
        doThrow(new IllegalStateException("The database is away")).when(sessions).deleteById(any());

        assertThatThrownBy(() -> kept.endForGood("a")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> kept.endForGood("b")).isInstanceOf(IllegalStateException.class);
        signedIn.setAttribute("late", "a change");
        nobodys.setAttribute("late", "a change");
        kept.save(signedIn);
        kept.save(nobodys);

        verify(sessions, never()).save(any());
    }
}
