package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.BrokerMessageRecorder;
import se.eris.rrpg.remoterpg.FakeDiscord;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.domain.DiscordOptions;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand.NewEntry;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.DiscordPostResult;
import se.eris.rrpg.remoterpg.dto.DiscordSettingsDto;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.OpenHandoutCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RollInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.repository.DiscordLinkRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.PresenceService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A campaign's Discord channel, posted to through a stand-in for Discord ({@link FakeDiscord}): the GM connects a
 * webhook's link (never told back, nor in the campaign file), tests it, announces the session (mentioning the players
 * on Discord who are not on the board), and handouts for all the players and away players' turns are posted by
 * themselves. A webhook deleted in Discord stops the posting, and the GMs are told.
 */
@ApplicationTest
class DiscordTests {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    /** AGI is each one's value; the players roll their own. */
    private static final InitiativeRules RULES = InitiativeRules.DEFAULT.withFormula("$AGI").withWithoutSheet("");

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    CampaignDiscord discord;
    @Autowired
    DiscordTurns turns;
    @Autowired
    FakeDiscord fake;
    @Autowired
    DiscordLinkRepository links;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    BoardEventPublisher publisher;
    @Autowired
    PresenceService presence;
    @Autowired
    TableSignals signals;
    @Autowired
    Users users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CombatTracker combats;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    MapService maps;
    @Autowired
    ArchiveService archives;
    @Autowired
    BrokerMessageRecorder broker;
    @Autowired
    ParticipantRepository participants;

    TestCampaign campaign;
    UUID sessionId;
    ParticipantPrincipal gm;
    /** A guest. */
    ParticipantPrincipal alice;
    /** Signs in with Discord. */
    ParticipantPrincipal carol;
    String carolsDiscordId;
    /** Her account's name, which she has in every campaign she joins. */
    String carolsName;
    String webhookId;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "The Haunted Keep", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        alice = campaign.player();
        carolsDiscordId = String.valueOf(System.nanoTime());
        users.signedIn(new Users.Account(SignInProvider.DISCORD, carolsDiscordId, null, false, "carol_d"), null);
        UUID carolsUser = identities.findByProviderAndSubject(SignInProvider.DISCORD, carolsDiscordId).orElseThrow()
                .getUserId();
        UUID carolsId = members.join(new JoinSessionRequest(campaign.joinCode(), "Carol", null), carolsUser).info()
                .participantId();
        carol = new ParticipantPrincipal(carolsId, sessionId, Role.PLAYER);
        carolsName = participants.findByIdAndSessionId(carolsId, sessionId).orElseThrow().getDisplayName();
        webhookId = FakeDiscord.newWebhookId();
    }

    private DiscordSettingsDto connect(String link) throws Exception {
        return discord.connect(gm, sessionId, link).get(10, TimeUnit.SECONDS);
    }

    private DiscordSettingsDto connect() throws Exception {
        return connect(FakeDiscord.link(webhookId));
    }

    private DiscordPostResult test() throws Exception {
        return discord.test(gm, sessionId).get(10, TimeUnit.SECONDS);
    }

    private List<String> posted() {
        return fake.posted(webhookId).stream().map(body -> body.get("content").asString()).toList();
    }

    /** What was posted, once the campaign's messages given so far are through: a test message comes after them. */
    private List<String> postedBeforeATest() throws Exception {
        assertThat(test().posted()).isTrue();
        List<String> all = posted();
        assertThat(all.getLast()).startsWith("👋");
        return all.subList(0, all.size() - 1);
    }

    /** The reason the future failed with, as the GM is told it. */
    private static String refusal(CompletableFuture<?> future) {
        assertThatThrownBy(() -> future.get(10, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class)
                .cause().isInstanceOf(ResponseStatusException.class);
        try {
            future.get();
            return null;
        } catch (ExecutionException e) {
            return ((ResponseStatusException) e.getCause()).getReason();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    @Nested
    class Connecting {

        @Test
        void aWebhookDiscordKnowsIsConnected_andTheGmIsToldItsNameNeverItsLink() throws Exception {
            DiscordSettingsDto settings = connect();

            assertThat(settings.available()).isTrue();
            assertThat(settings.connected()).isTrue();
            assertThat(settings.webhookName()).isEqualTo(FakeDiscord.NAME);
            assertThat(settings.inThread()).isFalse();
            assertThat(settings.connectedAt()).isNotNull();
            assertThat(settings.stoppedAt()).isNull();
            assertThat(JSON.writeValueAsString(settings)).doesNotContain("tok3n").doesNotContain(webhookId);
            assertThat(discord.settings(gm, sessionId)).isEqualTo(settings);
            // Discord was asked about it, and nothing was posted.
            assertThat(fake.requestsTo(webhookId)).extracting(FakeDiscord.Request::method).containsExactly("GET");
        }

        @Test
        void theGmsAreToldOfIt() throws Exception {
            try (BrokerMessageRecorder.Watch gms = broker.watch(BoardEventPublisher.gmTopic(sessionId));
                 BrokerMessageRecorder.Watch players = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                connect();

                assertThat(gms.payloads()).anySatisfy(payload -> assertThat(payload).contains("DISCORD_CHANGED"));
                assertThat(players.payloads()).noneSatisfy(payload ->
                        assertThat(payload).contains("DISCORD_CHANGED"));
            }
        }

        @Test
        void aLinkToAThreadPostsInTheThread() throws Exception {
            assertThat(connect(FakeDiscord.link(webhookId) + "?thread_id=4242").inThread()).isTrue();

            test();

            assertThat(fake.requestsTo(webhookId).getLast().query()).isEqualTo("thread_id=4242");
        }

        @ParameterizedTest
        @ValueSource(strings = {"", "https://example.com/api/webhooks/1/abcdefghijklmnopqrstuvwxyz",
                "https://discord.com/channels/1/2"})
        void aLinkThatIsNoDiscordWebhookIsRefused(String link) {
            refused(() -> discord.connect(gm, sessionId, link), HttpStatus.BAD_REQUEST,
                    CampaignDiscord.NOT_A_LINK);
        }

        @Test
        void aWebhookDiscordDoesNotKnowIsRefused() {
            fake.answerNext(webhookId, 404, "{\"message\":\"Unknown Webhook\",\"code\":10015}");

            assertThat(refusal(discord.connect(gm, sessionId, FakeDiscord.link(webhookId))))
                    .isEqualTo(CampaignDiscord.UNKNOWN_WEBHOOK);
            assertThat(discord.settings(gm, sessionId).connected()).isFalse();
        }

        /** Discord down, or asking to wait: the GM tries again in a moment. */
        @ParameterizedTest
        @CsvSource(delimiter = '|', value = {"503 |", "429 | {\"retry_after\":1.5}"})
        void whenDiscordDoesNotAnswerTheGmTriesAgain(int status, String body) {
            fake.answerNext(webhookId, status, body);

            assertThat(refusal(discord.connect(gm, sessionId, FakeDiscord.link(webhookId))))
                    .isEqualTo(CampaignDiscord.NO_ANSWER);
            assertThat(discord.settings(gm, sessionId).connected()).isFalse();
        }

        @Test
        void aWebhookThatMayNotPostIsRefused_sayingWhy() {
            fake.answerNext(webhookId, 403, "{\"message\":\"Missing Permissions\",\"code\":50013}");

            assertThat(refusal(discord.connect(gm, sessionId, FakeDiscord.link(webhookId))))
                    .isEqualTo("Discord says the webhook may not post in its channel.");
            assertThat(discord.settings(gm, sessionId).connected()).isFalse();
        }

        @Test
        void aLongWebhookNameIsCutToWhatIsKept() throws Exception {
            String name = "Hook of the Haunted Keep ".repeat(5);
            fake.answerNext(webhookId, 200, "{\"type\":1,\"id\":\"" + webhookId + "\",\"name\":\"" + name + "\"}");

            assertThat(connect().webhookName()).isEqualTo(name.strip().substring(0, 100));
        }

        @Test
        void disconnectingWithNothingConnectedTellsNobody() {
            try (BrokerMessageRecorder.Watch gms = broker.watch(BoardEventPublisher.gmTopic(sessionId))) {
                assertThat(discord.disconnect(gm, sessionId).connected()).isFalse();

                assertThat(gms.payloads()).noneSatisfy(payload -> assertThat(payload).contains("DISCORD_CHANGED"));
            }
        }

        @Test
        void optionsLeftOutAreTheDefaults() {
            discord.options(gm, sessionId, new DiscordOptions(false, false));

            assertThat(discord.options(gm, sessionId, null).options()).isEqualTo(DiscordOptions.DEFAULT);
        }

        @Test
        void anotherLinkTakesThePlaceOfTheFirst_withNothingOfItsPosting() throws Exception {
            connect();
            fake.answerNext(webhookId, 400, "{\"code\":50035}");
            assertThat(test().posted()).isFalse();
            assertThat(discord.settings(gm, sessionId).lastFailure()).isNotNull();
            String other = FakeDiscord.newWebhookId();

            DiscordSettingsDto settings = connect(FakeDiscord.link(other));

            assertThat(settings.lastFailure()).isNull();
            assertThat(settings.lastFailedAt()).isNull();
            assertThat(links.findById(sessionId).orElseThrow().getWebhookId()).isEqualTo(other);
        }

        @Test
        void disconnectingForgetsTheLink() throws Exception {
            connect();

            DiscordSettingsDto settings = discord.disconnect(gm, sessionId);

            assertThat(settings.connected()).isFalse();
            assertThat(settings.webhookName()).isNull();
            assertThat(links.findById(sessionId)).isEmpty();
            refused(() -> discord.test(gm, sessionId), HttpStatus.NOT_FOUND, CampaignDiscord.NOT_CONNECTED);
        }

        @Test
        void onlyTheGmSeesAndChangesIt() {
            refused(() -> discord.settings(alice, sessionId), HttpStatus.FORBIDDEN, "");
            refused(() -> discord.connect(alice, sessionId, FakeDiscord.link(webhookId)), HttpStatus.FORBIDDEN, "");
            refused(() -> discord.disconnect(alice, sessionId), HttpStatus.FORBIDDEN, "");
            refused(() -> discord.options(alice, sessionId, DiscordOptions.DEFAULT), HttpStatus.FORBIDDEN, "");
            refused(() -> discord.test(alice, sessionId), HttpStatus.FORBIDDEN, "");
            refused(() -> discord.announce(alice, sessionId), HttpStatus.FORBIDDEN, "");
            assertThat(fake.requestsTo(webhookId)).isEmpty();
        }

        @Test
        void theLinkIsNotInTheCampaignFile_norItsOptions() throws Exception {
            connect();
            discord.options(gm, sessionId, new DiscordOptions(false, false));

            String archive = archiveText(sessionId);

            assertThat(archive).doesNotContain("tok3n").doesNotContain(webhookId).doesNotContain("turnPings");
        }

        private String archiveText(UUID session) throws IOException {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            archives.export(session, out);
            StringBuilder text = new StringBuilder();
            try (ZipInputStream zip = new ZipInputStream(new java.io.ByteArrayInputStream(out.toByteArray()))) {
                for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                    text.append(new String(zip.readAllBytes(), StandardCharsets.UTF_8));
                }
            }
            return text.toString();
        }

        @Test
        void thePlayersWhomMessagesMentionAreThoseOnDiscord() throws Exception {
            DiscordSettingsDto settings = connect();

            assertThat(settings.mentioned()).containsExactly(carolsName);
            assertThat(settings.written()).containsExactly("Alice");
        }
    }

    @Nested
    class Posting {

        @BeforeEach
        void connected() throws Exception {
            connect();
        }

        @Test
        void aTestMessageSaysWhatWillBePosted_underTheCampaignsName() throws Exception {
            DiscordPostResult result = test();

            assertThat(result.posted()).isTrue();
            assertThat(result.why()).isNull();
            assertThat(result.settings().lastPostedAt()).isNotNull();
            JsonNode message = fake.posted(webhookId).getFirst();
            assertThat(message.get("content").asString()).isEqualTo(DiscordTexts.test("The Haunted Keep",
                    DiscordOptions.DEFAULT));
            assertThat(message.get("username").asString()).isEqualTo("The Haunted Keep");
            assertThat(message.get("allowed_mentions").get("users").isEmpty()).isTrue();
        }

        @Test
        void theSessionsStartMentionsThePlayersOnDiscordNotOnTheBoardYet() throws Exception {
            DiscordPostResult result = discord.announce(gm, sessionId).get(10, TimeUnit.SECONDS);

            assertThat(result.posted()).isTrue();
            JsonNode message = fake.posted(webhookId).getFirst();
            assertThat(message.get("content").asString())
                    .isEqualTo("🎲 **The Haunted Keep** is starting. <@" + carolsDiscordId + ">");
            assertThat(message.get("allowed_mentions").get("users").get(0).asString()).isEqualTo(carolsDiscordId);
        }

        @Test
        void aPlayerOnTheBoardIsNotMentioned() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);

            discord.announce(gm, sessionId).get(10, TimeUnit.SECONDS);

            assertThat(posted()).containsExactly("🎲 **The Haunted Keep** is starting.");
        }

        @Test
        void aHandoutOpenedForAllThePlayersIsPostedByItsTitle() throws Exception {
            publisher.publish(sessionId, open(handout("Letter from the duke")));

            assertThat(postedBeforeATest()).containsExactly("📜 New handout: **Letter from the duke**.");
        }

        @Test
        void aHandoutForChosenPlayersIsNot_norOneOnlyRevealed() throws Exception {
            UUID chosen = handout("For Alice");
            handouts.update(gm, sessionId, new UpdateHandoutCommand(chosen, "For Alice", "", "", null, false, false,
                    List.of(alice.participantId())));
            publisher.publish(sessionId, open(chosen));
            publisher.publish(sessionId, handouts.update(gm, sessionId, new UpdateHandoutCommand(handout("Map"),
                    "Map", "", "", null, true, true, List.of())));

            assertThat(postedBeforeATest()).isEmpty();
        }

        @Test
        void withHandoutsOffNoneIsPosted() throws Exception {
            discord.options(gm, sessionId, new DiscordOptions(false, true));

            publisher.publish(sessionId, open(handout("Letter")));

            assertThat(postedBeforeATest()).isEmpty();
            assertThat(discord.settings(gm, sessionId).options()).isEqualTo(new DiscordOptions(false, true));
        }

        @Test
        void aRecapIsPostedWithItsTextWhenFirstShownToEveryPlayer_once() throws Exception {
            UUID recap = recap(true);

            showRecap(recap, true);
            showRecap(recap, false);
            showRecap(recap, true);
            publisher.publish(sessionId, open(recap));

            assertThat(postedBeforeATest()).containsExactly("📜 **Recap of Sun 20 Dec**\n\nWe found the **crypt**.");
        }

        @Test
        void aRecapIsNotPostedWhenTheGmUntickedIt_norWhenOpened() throws Exception {
            UUID recap = recap(true);
            handouts.update(gm, sessionId, new UpdateHandoutCommand(recap, "Recap of Sun 20 Dec", "Text", "", null,
                    false, true, List.of(), false));

            publisher.publish(sessionId, open(recap));
            showRecap(recap(false), true);

            assertThat(postedBeforeATest()).isEmpty();
        }

        private UUID recap(boolean post) {
            return handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), "Recap of Sun 20 Dec",
                    Instant.parse("2026-12-20T18:00:00Z"), post)).handout().id();
        }

        private void showRecap(UUID recap, boolean revealed) {
            publisher.publish(sessionId, handouts.update(gm, sessionId, new UpdateHandoutCommand(recap,
                    "Recap of Sun 20 Dec", "We found the **crypt**.", "", null, revealed, true, List.of())));
        }

        private UUID handout(String title) {
            return handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), title)).handout().id();
        }

        private BoardEvent open(UUID handout) {
            return handouts.open(gm, sessionId, new OpenHandoutCommand(handout));
        }

        @Test
        void aWebhookDeletedInDiscordStopsThePosting_andTheGmsAreTold() throws Exception {
            fake.answerNext(webhookId, 404, "{\"message\":\"Unknown Webhook\",\"code\":10015}");
            try (BrokerMessageRecorder.Watch gms = broker.watch(BoardEventPublisher.gmTopic(sessionId))) {
                DiscordPostResult result = test();

                assertThat(result.posted()).isFalse();
                assertThat(result.why()).isEqualTo(DiscordPosts.GONE);
                assertThat(result.settings().stoppedAt()).isNotNull();
                assertThat(result.settings().lastFailure()).isEqualTo(DiscordPosts.GONE);
                assertThat(gms.payloads()).anySatisfy(payload -> assertThat(payload).contains("DISCORD_CHANGED"));
            }
            refused(() -> discord.announce(gm, sessionId), HttpStatus.NOT_FOUND, CampaignDiscord.NOT_CONNECTED);

            assertThat(connect().stoppedAt()).isNull();
        }

        @Test
        void aHandoutOpenedOnceTheWebhookWasDeletedIsNotPosted() throws Exception {
            fake.answerNext(webhookId, 404, "{\"message\":\"Unknown Webhook\",\"code\":10015}");
            assertThat(test().posted()).isFalse();

            publisher.publish(sessionId, open(handout("Letter")));

            // A test message to a new webhook comes after anything the campaign gave before it.
            String other = FakeDiscord.newWebhookId();
            connect(FakeDiscord.link(other));
            assertThat(test().posted()).isTrue();
            assertThat(fake.posted(webhookId)).hasSize(1);
            assertThat(fake.posted(other)).hasSize(1);
        }

        @Test
        void aRefusalIsToldTheGm() throws Exception {
            fake.answerNext(webhookId, 400, "{\"code\":220001}");

            DiscordPostResult result = test();

            assertThat(result.posted()).isFalse();
            assertThat(result.why()).startsWith("The channel is a forum");
            assertThat(result.settings().lastFailure()).startsWith("The channel is a forum");
            assertThat(result.settings().lastFailedAt()).isNotNull();
            assertThat(result.settings().stoppedAt()).isNull();
        }
    }

    @Nested
    class Turns {

        UUID mapId;
        UUID hero;
        UUID carolsPc;
        UUID orc;

        @BeforeEach
        void aFight() throws Exception {
            connect();
            mapId = campaign.mapId();
            initiative.update(gm, sessionId, RULES);
            hero = add(TokenType.PC, "Hero", 14, alice.participantId());
            carolsPc = add(TokenType.PC, "Vasana", 13, carol.participantId());
            orc = add(TokenType.NPC, "Orc", 12, null);
            combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(of(hero), of(carolsPc), of(orc))));
            combats.roll(alice, sessionId, mapId, new RollInitiativeCommand(List.of(entryOf(hero)), null));
            combats.roll(carol, sessionId, mapId, new RollInitiativeCommand(List.of(entryOf(carolsPc)), null));
            assertThat(current()).isEqualTo(entryOf(hero));
        }

        private UUID add(TokenType type, String label, int agi, UUID owner) {
            return tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(type, label, null, 35, 35,
                    "#ff0000", owner, null, Dtos.sheetInput(Map.of("AGI", agi), null, null), null)).token().id();
        }

        private static NewEntry of(UUID token) {
            return new NewEntry(List.of(token), null, null, null, null);
        }

        private CombatDto combat() {
            return board(snapshots, gm, sessionId).maps().getFirst().combat();
        }

        private UUID entryOf(UUID token) {
            return combat().entries().stream().filter(e -> e.tokenIds().contains(token)).findFirst().orElseThrow()
                    .id();
        }

        private UUID current() {
            return combat().current();
        }

        private void stood() {
            turns.stood(sessionId, mapId, current());
        }

        private void next() {
            combats.next(gm, sessionId, mapId, new CombatEntryCommand(null));
        }

        @Test
        void anAwayPlayerIsPingedWhenTheirPcsTurnHasStood_whileASessionIsOn() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);

            stood();

            assertThat(postedBeforeATest()).containsExactly("⚔️ **Hero**'s turn (round 1): Alice.");
        }

        @Test
        void aPlayerOnDiscordIsMentioned() throws Exception {
            presence.ping(sessionId, alice.participantId(), false);
            next();

            stood();

            assertThat(postedBeforeATest()).containsExactly(
                    "⚔️ **Vasana**'s turn (round 1): " + DiscordTexts.plain(carolsName) + " <@" + carolsDiscordId
                            + ">.");
            assertThat(fake.posted(webhookId).getFirst().get("allowed_mentions").get("users").get(0).asString())
                    .isEqualTo(carolsDiscordId);
        }

        /** Their board behind another tab or window: they may not see that it is their turn. */
        @Test
        void aPlayerWhoseBoardIsHiddenIsPinged() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);
            presence.ping(sessionId, alice.participantId(), true);

            stood();

            assertThat(postedBeforeATest()).containsExactly("⚔️ **Hero**'s turn (round 1): Alice.");
        }

        @Test
        void aPlayerWhoSaidTheyAreAwayIsPinged() throws Exception {
            presence.ping(sessionId, alice.participantId(), false);
            signals.setAway(alice, sessionId, true);

            stood();

            assertThat(postedBeforeATest()).containsExactly("⚔️ **Hero**'s turn (round 1): Alice.");
        }

        @Test
        void aTurnIsPingedOnce() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);

            stood();
            stood();

            assertThat(postedBeforeATest()).hasSize(1);
        }

        @Test
        void aPlayerOnTheBoardIsNotPinged() throws Exception {
            presence.ping(sessionId, alice.participantId(), false);

            stood();

            assertThat(postedBeforeATest()).isEmpty();
        }

        @Test
        void withNobodyOnTheBoardNoSessionIsOn() throws Exception {
            stood();

            assertThat(postedBeforeATest()).isEmpty();
        }

        @Test
        void anNpcsTurnIsNotPosted() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);
            next();
            next();
            assertThat(current()).isEqualTo(entryOf(orc));

            stood();

            assertThat(postedBeforeATest()).isEmpty();
        }

        @Test
        void aTurnThatHasPassedOnIsNotPosted() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);
            UUID herosTurn = current();
            next();

            turns.stood(sessionId, mapId, herosTurn);

            assertThat(postedBeforeATest()).isEmpty();
        }

        @Test
        void aFightEndedBeforeTheTurnStoodIsNotPosted() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);
            UUID herosTurn = current();
            combats.end(gm, sessionId, mapId);

            turns.stood(sessionId, mapId, herosTurn);

            assertThat(postedBeforeATest()).isEmpty();
        }

        @Test
        void theTurnOfAPcNobodyControlsIsNotPosted() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);
            combats.end(gm, sessionId, mapId);
            UUID stray = add(TokenType.PC, "Stray", 20, null);
            combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(of(stray), of(carolsPc))));
            combats.roll(gm, sessionId, mapId, new RollInitiativeCommand(List.of(entryOf(stray)), null));
            combats.roll(carol, sessionId, mapId, new RollInitiativeCommand(List.of(entryOf(carolsPc)), null));
            assertThat(current()).isEqualTo(entryOf(stray));

            stood();

            assertThat(postedBeforeATest()).isEmpty();
        }

        @Test
        void withNoChannelConnectedNoTurnIsPosted() {
            discord.disconnect(gm, sessionId);

            assertThat(discord.postsTurns(sessionId)).isFalse();
            discord.turn(sessionId, List.of("Vasana"), 1, List.of(carolsParticipant()));

            assertThat(fake.posted(webhookId)).isEmpty();
        }

        @Test
        void withTurnPingsOffATurnAskedForIsNotPosted() throws Exception {
            discord.options(gm, sessionId, new DiscordOptions(true, false));

            discord.turn(sessionId, List.of("Vasana"), 1, List.of(carolsParticipant()));

            assertThat(postedBeforeATest()).isEmpty();
        }

        private Participant carolsParticipant() {
            return participants.findByIdAndSessionId(carol.participantId(), sessionId).orElseThrow();
        }

        @Test
        void withTurnPingsOffNoTurnIsPosted() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);
            discord.options(gm, sessionId, new DiscordOptions(true, false));

            stood();

            assertThat(postedBeforeATest()).isEmpty();
        }

        @Test
        void aTurnOnAMapHiddenFromThePlayersIsNotPosted() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);
            maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false));
            stood();
            assertThat(postedBeforeATest()).isEmpty();
        }

        /** The wait itself, ten seconds and what follows it, is {@code DiscordTurnsTests}'. */
        @Test
        void aFightsEventWaitsForItsTurnToStand() throws Exception {
            presence.ping(sessionId, carol.participantId(), false);
            assertThat(turns.waits(mapId, current())).isFalse();

            publisher.publish(sessionId, BoardEvent.combatUpdated(mapId, combat()));

            assertThat(turns.waits(mapId, current())).isTrue();
            assertThat(fake.posted(webhookId)).isEmpty();
            stood();
            assertThat(turns.waits(mapId, current())).isFalse();
            assertThat(postedBeforeATest()).containsExactly("⚔️ **Hero**'s turn (round 1): Alice.");
        }
    }
}
