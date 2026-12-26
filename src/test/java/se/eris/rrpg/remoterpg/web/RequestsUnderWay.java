package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.ServletException;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ValveBase;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.tomcat.ConfigurableTomcatWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;

import java.io.IOException;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import static se.eris.rrpg.remoterpg.QuickWaits.await;

/**
 * Tells how far the server has come with the requests under way, for tests that hold some of a request's body back, or
 * that go on once a request has ended on the server too: rather than giving the server some time to get there, which
 * takes that long however quick the server is, and is not enough when it is slow. Import it into the test's application.
 */
public class RequestsUnderWay implements WebServerFactoryCustomizer<ConfigurableTomcatWebServerFactory> {

    private record UnderWay(String path, org.apache.coyote.Request request) {
    }

    private final Set<UnderWay> underWay = ConcurrentHashMap.newKeySet();
    private final ObjectProvider<RequestsInFlight> inFlight;

    public RequestsUnderWay(ObjectProvider<RequestsInFlight> inFlight) {
        this.inFlight = inFlight;
    }

    @Override
    public void customize(ConfigurableTomcatWebServerFactory server) {
        server.addEngineValves(new ValveBase(true) {
            @Override
            public void invoke(Request request, Response response) throws IOException, ServletException {
                UnderWay entry = new UnderWay(request.getRequestURI(), request.getCoyoteRequest());
                underWay.add(entry);
                try {
                    getNext().invoke(request, response);
                } finally {
                    underWay.remove(entry);
                }
            }
        });
    }

    /**
     * Waits until so many requests for the path (its query aside) have had {@code bytes} of their body read: all that
     * was sent of it, so that the server waits for the rest. As the server itself counts them, whoever reads the body
     * (a filter, a handler, or the server for a form's fields or an upload's parts). No body is read before the
     * filters have let the request in, so {@code bytes} is at least 1: none would be met before that.
     */
    public void awaitRead(String path, long bytes, int requests) {
        if (bytes < 1) {
            throw new IllegalArgumentException("A wait for no bytes read is met before the request is let in");
        }
        String plain = withoutQuery(path);
        await().alias("the server to read what was sent of " + plain).until(() -> underWay.stream()
                .filter(entry -> entry.path().equals(plain) && entry.request().getBytesRead() >= bytes)
                .count() >= requests);
    }

    /**
     * Waits until the server is done with every request for the path (its query aside). A browser has the whole of an
     * answer that gives its size before that: a download still counts as its caller's one under way for a moment more,
     * and the next one from the same address, another test's too, would be refused (429).
     */
    public void awaitEnded(String path) {
        String plain = withoutQuery(path);
        await().alias("the server to be done with " + plain)
                .until(() -> underWay.stream().noneMatch(entry -> entry.path().equals(plain)));
    }

    private static String withoutQuery(String path) {
        int query = path.indexOf('?');
        return query < 0 ? path : path.substring(0, query);
    }

    /** Waits until so many requests wait for one of their caller's others to end (see {@link RequestsInFlight}). */
    public void awaitWaiting(int requests) {
        await().alias("requests waiting for their caller's others")
                .until(() -> inFlight.getObject().waiting() == requests);
    }
}
