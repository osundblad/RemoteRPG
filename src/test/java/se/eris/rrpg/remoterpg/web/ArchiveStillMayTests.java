package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.util.unit.DataSize;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.HeavyWorkProbe;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPictures;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SampleTables;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TableRefreshesProbe;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.VttCampaigns;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.io.OutputStream;
import java.nio.file.Path;
import java.security.Principal;
import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * An archive the caller may no longer have once it is written is not sent: a campaign handed to another owner, a table
 * project made private meanwhile. The controllers ask again what they asked before it was written.
 */
class ArchiveStillMayTests {

    @TempDir
    Path folder;

    private final UUID id = UUID.randomUUID();
    private final HttpServletRequest request = new MockHttpServletRequest();
    private final MockHttpServletResponse response = new MockHttpServletResponse();
    private final UserAccess users = mock(UserAccess.class);

    @Test
    void aCampaignHandedToAnotherOwnerIsNotSent() throws Exception {
        Principal principal = () -> "someone";
        SessionService sessions = mock(SessionService.class);
        when(sessions.exists(id)).thenReturn(true);
        ArchiveService archives = mock(ArchiveService.class);
        Authorization authorization = mock(Authorization.class);
        when(archives.exportName(id)).thenReturn("Campaign");
        boolean[] handedOver = new boolean[1];
        doAnswer(_ -> {
            if (handedOver[0]) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            return null;
        }).when(authorization).requireCanDownload(eq(principal), any(), any(), any(), eq(id));
        doAnswer(call -> write(call.getArgument(1), handedOver)).when(archives).export(eq(id), any());
        AdminSessionController controller = new AdminSessionController(sessions, mock(CampaignMembers.class),
                mock(ImageService.class), mock(CampaignPictures.class), archives, mock(VttCampaigns.class),
                mock(ImageResponses.class), authorization, users, mock(Users.class), mock(SessionLogin.class),
                mock(BoardEventPublisher.class), mock(ParticipantSockets.class), downloads(),
                mock(CampaignDeletion.class), mock(CampaignTrash.class));

        assertThatThrownBy(() -> controller.export(id, principal, Optional.empty(), request, response))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));

        nothingSent(handedOver);
    }

    @Test
    void aTableProjectMadePrivateIsNotSent() throws Exception {
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        GeneratorUser user = new GeneratorUser(gm, "someone");
        GeneratorService generator = mock(GeneratorService.class);
        boolean[] madePrivate = new boolean[1];
        when(generator.projectName(gm, "someone", id)).thenAnswer(_ -> {
            if (madePrivate[0]) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            return "Tables";
        });
        doAnswer(call -> write(call.getArgument(3), madePrivate)).when(generator)
                .download(any(), eq("someone"), eq(id), any());
        GeneratorController controller = new GeneratorController(generator, mock(GeneratorRolls.class),
                mock(CharacterSheets.class), mock(BoardEventPublisher.class), mock(SampleTables.class), downloads(),
                HeavyWorkProbe.heavyWork(Duration.ofSeconds(10)), TableRefreshesProbe.atOnce(), mock(LargeAnswers.class));

        assertThatThrownBy(() -> controller.download(id, user, request, response))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));

        nothingSent(madePrivate);
    }

    /** Writes an archive, during which the caller loses the right to it. */
    private static Void write(OutputStream out, boolean[] lost) throws Exception {
        out.write(new byte[]{1, 2, 3});
        lost[0] = true;
        return null;
    }

    private void nothingSent(boolean[] written) {
        assertThat(written[0]).as("the archive was written").isTrue();
        assertThat(response.isCommitted()).isFalse();
        assertThat(response.getContentAsByteArray()).isEmpty();
        assertThat(folder).isEmptyDirectory();
    }

    private ExportDownloads downloads() {
        when(users.currentUserId(request)).thenReturn(Optional.of(UUID.randomUUID()));
        LetIn letIn = mock(LetIn.class);
        when(letIn.stillHolds(request)).thenReturn(true);
        return new ExportDownloads(1, Duration.ofMinutes(1), DataSize.ofBytes(1), DataSize.ofMegabytes(1), Set.of(),
                users, letIn, folder, System::nanoTime, Clock.systemUTC());
    }
}
