package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.WriteListener;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.io.IOException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A download (a campaign, a map, a table project) holds no transaction, nor so its database connection, while it is
 * sent: the archive is written whole first, and its first byte goes out once the transaction that wrote it has ended.
 */
@ApplicationTest
class DownloadsTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    GeneratorService generator;
    @Autowired
    AdminSessionController admin;
    @Autowired
    MapFileController mapFiles;
    @Autowired
    GeneratorController tables;

    private TestCampaign campaign;
    private final Sent response = new Sent();

    @BeforeEach
    void newCampaign() {
        campaign = TestCampaign.create(sessions, snapshots, "Downloaded");
    }

    @Test
    void aCampaignIsSentOnceItsTransactionHasEnded() throws Exception {
        UsernamePasswordAuthenticationToken principal = UsernamePasswordAuthenticationToken.authenticated(
                campaign.gm(), null, List.of(new SimpleGrantedAuthority("ROLE_GM")));

        admin.export(campaign.sessionId(), principal, Optional.of(campaign.gm()), new MockHttpServletRequest(),
                response);

        assertSentAfterTheTransaction();
    }

    @Test
    void aMapIsSentOnceItsTransactionHasEnded() throws Exception {
        mapFiles.exportMap(campaign.sessionId(), campaign.mapId(), true, true, campaign.gm(),
                new MockHttpServletRequest(), response);

        assertSentAfterTheTransaction();
    }

    @Test
    void aTableProjectIsSentOnceItsTransactionHasEnded() throws Exception {
        String owner = "downloads-" + UUID.randomUUID() + "@example.com";
        UUID project = generator.create(campaign.gm(), owner, new GeneratorProjectRequest("Loot", "", false)).id();

        tables.download(project, new GeneratorUser(campaign.gm(), owner), new MockHttpServletRequest(), response);

        assertSentAfterTheTransaction();
    }

    private void assertSentAfterTheTransaction() {
        assertThat(response.inTransaction).as("a transaction under way at the first byte").isFalse();
        assertThat(response.getContentType()).isEqualTo("application/zip");
        assertThat(response.getContentAsByteArray()).startsWith((byte) 'P', (byte) 'K')
                .hasSize(response.getContentLength());
    }

    /** A response that notes, when its first byte is written, whether a transaction is under way on the thread. */
    private static final class Sent extends MockHttpServletResponse {
        private Boolean inTransaction;

        @Override
        public ServletOutputStream getOutputStream() {
            ServletOutputStream out = super.getOutputStream();
            return new ServletOutputStream() {
                @Override
                public void write(int b) throws IOException {
                    firstByte();
                    out.write(b);
                }

                @Override
                public void write(byte[] bytes, int offset, int length) throws IOException {
                    firstByte();
                    out.write(bytes, offset, length);
                }

                @Override
                public boolean isReady() {
                    return true;
                }

                @Override
                public void setWriteListener(WriteListener listener) {
                    out.setWriteListener(listener);
                }
            };
        }

        private void firstByte() {
            if (inTransaction == null) {
                inTransaction = TransactionSynchronizationManager.isActualTransactionActive();
            }
        }
    }
}
