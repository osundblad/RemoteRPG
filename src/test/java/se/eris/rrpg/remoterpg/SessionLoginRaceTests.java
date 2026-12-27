package se.eris.rrpg.remoterpg;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.MockMvcCsrf.xsrfToken;

/**
 * Two requests of one browser at once, one of which logs in to a campaign (its second, which keeps its HTTP session):
 * the other, which read the session before and ends after, does not undo the login, nor lose the session. The first
 * is held up in a campaign's turn, which the test holds, once it has read the session. Each is handled on a thread of
 * its own, as the server does.
 */
@ApplicationTest
class SessionLoginRaceTests {

    @Autowired
    MockMvc mvc;
    @Autowired
    CampaignOrder order;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> sessionsInDatabase;

    private final ObjectMapper json = new ObjectMapper();

    /** A browser's cookies as the server last set them. */
    private final class Browser {
        private final List<Cookie> cookies = new ArrayList<>();

        MvcResult perform(MockHttpServletRequestBuilder request) throws Exception {
            if (!cookies.isEmpty()) {
                request.cookie(cookies.toArray(Cookie[]::new));
            }
            MvcResult result = mvc.perform(request.with(xsrfToken())).andReturn();
            for (Cookie set : result.getResponse().getCookies()) {
                cookies.removeIf(kept -> kept.getName().equals(set.getName()));
                cookies.add(set);
            }
            return result;
        }

        /** Creates a campaign, logged in as its game master; its id and join code. */
        JsonNode create(String name) throws Exception {
            MvcResult created = perform(post("/api/sessions",
                    "{\"sessionName\":\"" + name + "\",\"displayName\":\"GM\"}"));
            assertThat(created.getResponse().getStatus()).isEqualTo(200);
            return json.readTree(created.getResponse().getContentAsString());
        }

        /** The campaigns the browser is logged in to, by name. */
        List<String> loggedIn() throws Exception {
            MvcResult logins = perform(MockMvcRequestBuilders.get("/api/me/logins"));
            List<String> names = new ArrayList<>();
            json.readTree(logins.getResponse().getContentAsString())
                    .forEach(login -> names.add(login.get("sessionName").asString()));
            return names;
        }
    }

    private static MockHttpServletRequestBuilder post(String path, String body) {
        return MockMvcRequestBuilders.post(path).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private static MockHttpServletRequestBuilder put(String path, String body) {
        return MockMvcRequestBuilders.put(path).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /**
     * A change to a campaign that read the session, held up, while another tab of the browser creates a campaign
     * (logged in to it, in the same session); the change ends after.
     */
    @Test
    void aRequestEndingAfterALoginKeepsTheSession() throws Exception {
        Browser browser = new Browser();
        UUID first = UUID.fromString(browser.create("Race first").get("sessionId").asString());

        try (ExecutorService threads = Executors.newCachedThreadPool()) {
            AtomicReference<Thread> waiting = new AtomicReference<>();
            Future<MvcResult> renamed;
            order.lock(first);
            try {
                renamed = threads.submit(TurnWaits.noting(waiting, () -> browser.perform(put(
                        "/api/sessions/" + first + "/name", "{\"name\":\"Race renamed\"}"))));
                TurnWaits.awaitWaitingForTurn(waiting);

                threads.submit(() -> browser.create("Race second")).get(10, TimeUnit.SECONDS);
            } finally {
                order.unlock(first);
            }
            assertThat(renamed.get(10, TimeUnit.SECONDS).getResponse().getStatus()).isEqualTo(200);
        }

        assertThat(browser.loggedIn()).containsExactlyInAnyOrder("Race second", "Race renamed");
    }

    /** Two logins of the browser at once: joining a campaign, held up in its turn, and creating another. */
    @Test
    void twoLoginsAtOnceAreBothKept() throws Exception {
        JsonNode other = new Browser().create("Race joined");
        String code = other.get("joinCode").asString();
        UUID joining = UUID.fromString(other.get("sessionId").asString());
        Browser browser = new Browser();
        browser.create("Race own");

        try (ExecutorService threads = Executors.newCachedThreadPool()) {
            AtomicReference<Thread> waiting = new AtomicReference<>();
            Future<MvcResult> join;
            order.lock(joining);
            try {
                join = threads.submit(TurnWaits.noting(waiting, () -> browser.perform(post("/api/sessions/join",
                        "{\"joinCode\":\"" + code + "\",\"displayName\":\"Pat\"}"))));
                TurnWaits.awaitWaitingForTurn(waiting);

                threads.submit(() -> browser.create("Race created")).get(10, TimeUnit.SECONDS);
            } finally {
                order.unlock(joining);
            }
            assertThat(join.get(10, TimeUnit.SECONDS).getResponse().getStatus()).isEqualTo(200);
        }

        assertThat(browser.loggedIn()).containsExactlyInAnyOrder("Race own", "Race created", "Race joined");
    }

    /** The tab changes how it is logged in to a campaign, while another logs the browser out of it. */
    @Test
    void aLogoutStandsThoughAnotherRequestOfTheLoginEndsAfterIt() throws Exception {
        Browser browser = new Browser();
        browser.create("Race stays");
        String participant = browser.create("Race left").get("participantId").asString();
        AtomicReference<MvcResult> loggedOut = new AtomicReference<>();
        String path = "/api/me/logins/" + participant;

        MvcResult entered = mvc.perform(context -> {
            MockHttpServletRequest request = new MockHttpServletRequest(context, "POST", path) {
                /** Asked for by the handler, once the request has read the session. */
                @Override
                public String[] getParameterValues(String name) {
                    if (name.equals("asPlayer") && loggedOut.get() == null) {
                        loggedOut.set(CompletableFuture.supplyAsync(() -> loggedOutOf(browser, participant)).join());
                    }
                    return super.getParameterValues(name);
                }
            };
            request.setPathInfo(path);
            request.setCookies(browser.cookies.toArray(Cookie[]::new));
            request.addParameter("asPlayer", "true");
            return xsrfToken().postProcessRequest(request);
        }).andReturn();

        assertThat(loggedOut.get().getResponse().getStatus()).isEqualTo(200);
        assertThat(entered.getResponse().getStatus()).as("let in before the logout").isEqualTo(200);
        assertThat(browser.loggedIn()).containsExactly("Race stays");
    }

    private static MvcResult loggedOutOf(Browser browser, String participant) {
        try {
            return browser.perform(post("/api/logout", "").header("X-Participant-Id", participant));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * Two copies of one session that add the same attribute, as two requests of a browser entering the same campaign
     * at once would: the second is written over the first, rather than failing as a second row of the name.
     */
    @Test
    void anAttributeAddedByTwoCopiesOfASessionIsWrittenByBoth() {
        String id = savedSession(sessionsInDatabase);

        addTo(sessionsInDatabase, id, "both", "first");
        addTo(sessionsInDatabase, id, "both", "second");

        assertThat(attributeOf(sessionsInDatabase, id, "both")).isEqualTo("second");
    }

    /** The attribute of the session as saved. */
    private static <S extends Session> Object attributeOf(SessionRepository<S> repository, String id, String name) {
        return repository.findById(id).getAttribute(name);
    }

    /** A new session, saved; its id. */
    private static <S extends Session> String savedSession(SessionRepository<S> repository) {
        S session = repository.createSession();
        repository.save(session);
        return session.getId();
    }

    /** Reads the session twice, as two requests would, and saves each copy with the attribute added. */
    private static <S extends Session> void addTo(SessionRepository<S> repository, String id, String name,
                                                 String value) {
        S copy = repository.findById(id);
        copy.setAttribute(name, value);
        repository.save(copy);
    }
}
