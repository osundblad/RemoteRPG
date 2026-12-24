package se.eris.rrpg.remoterpg;

import se.eris.rrpg.remoterpg.security.SessionLogin;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.session.Session;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.jspecify.annotations.Nullable;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.Cookie;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.LazyConnectionDataSourceProxy;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MeasureCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.PastSessionDto;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SafetyCardKind;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TemplateCommand;
import se.eris.rrpg.remoterpg.dto.TemplateShape;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.PastSessions;
import se.eris.rrpg.remoterpg.service.SafetyCards;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import javax.sql.DataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * What a board in play does all the time (moving tokens, drawing, notes, hit points, turns, the game time, rolls,
 * fights) needs no database: the changes are made in memory and written a while later, all of a campaign at once, or with a change that
 * is written as it commits (a new map). Nor does what only reads the play state (a measure, a ping, an area template,
 * a read of the board): its read-only transaction takes no connection from the pool.
 */
@Import({TestcontainersConfiguration.class, CountedSql.class})
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
@AutoConfigureMockMvc
class HotPathTests {

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    NoteCommands noteCommands;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    SafetyCards safetyCards;
    @Autowired
    TurnTracker turns;
    @Autowired
    TimeKeeper time;
    @Autowired
    MapService maps;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    GeneratorService generator;
    @Autowired
    CampaignMembers members;
    @Autowired
    AppUserRepository appUsers;
    @Autowired
    UserAccess access;
    @Autowired
    Users users;
    @Autowired
    ImageService images;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    GeneratorRolls generatorRolls;
    @Autowired
    DiceRolls dice;
    @Autowired
    CombatTracker combats;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    PastSessions pastSessions;
    @Autowired
    PlayState state;
    @Autowired
    DelayedWrites delayed;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    CountedSql.Counter sql;
    @Autowired
    DataSource dataSource;
    @Autowired
    MockMvc mvc;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> httpSessions;
    @Autowired
    SessionLogin logins;

    ParticipantPrincipal gm;
    UUID sessionId;
    private String joinCode;
    UUID mapId;
    UUID orc;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Busy board");
        sessionId = campaign.sessionId();
        joinCode = campaign.joinCode();
        gm = campaign.gm();
        mapId = campaign.mapId();
        orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 35, 35,
                "#00ff00", null, null)).token().id();
        sheets.replace(gm, sessionId, orc, Dtos.sheetInput(Map.of(), Map.of(), new SheetInput.Hp(15, Map.of())));
        StoreProbe.writeNow(state, sessionId);
    }

    /** Runs the work, which must take no connection and send no statement. */
    private void withoutTheDatabase(Runnable work) {
        sql.clear();
        work.run();
        assertThat(sql.statements()).isEmpty();
        assertThat(sql.connections()).isZero();
    }

    /** The campaign's map as the GM gets it, to see that the work was done. */
    private MapBoardDto map() {
        return board(snapshots, gm, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void aMoveThatEndsADrag() {
        withoutTheDatabase(() -> tokenCommands.moveToken(gm, sessionId, mapId,
                new MoveTokenCommand(orc, 140, 70, null, true)));

        assertThat(map().tokens()).filteredOn(t -> t.id().equals(orc)).singleElement()
                .extracting(TokenDto::x, TokenDto::y).containsExactly(140.0, 70.0);
    }

    @Test
    void aDrawing() {
        withoutTheDatabase(() -> drawingCommands.addStroke(gm, sessionId, mapId,
                new AddStrokeCommand("#123456", 3, List.of(10.0, 10.0, 50.0, 60.0), null, null)));

        assertThat(map().strokes()).singleElement().satisfies(stroke -> {
            assertThat(stroke.color()).isEqualTo("#123456");
            assertThat(stroke.points()).containsExactly(10.0, 10.0, 50.0, 60.0);
        });
    }

    @Test
    void aNoteMadeAndMoved() {
        UUID note = UUID.randomUUID();
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(note, "Trap", 70, 70)); // checks its id is new
        withoutTheDatabase(() -> noteCommands.moveNote(gm, sessionId, mapId,
                new MoveNoteCommand(note, 140, 140, true)));

        assertThat(map().notes()).singleElement().extracting(NoteDto::id, NoteDto::title, NoteDto::x, NoteDto::y)
                .containsExactly(note, "Trap", 140.0, 140.0);
    }

    @Test
    void aChangeOfHitPoints() {
        withoutTheDatabase(() -> sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 10)));

        assertThat(sheets.get(gm, sessionId, orc).total().current()).isEqualTo(10);
    }

    /** Otherwise a connection counted would be one asked for, not one taken (see {@link CountedSql}). */
    @Test
    void theApplicationsDataSourceIsTheLazyOne_aroundTheCountedPool() {
        assertThat(dataSource).isInstanceOfSatisfying(LazyConnectionDataSourceProxy.class,
                lazy -> assertThat(lazy.getTargetDataSource()).isNotInstanceOf(HikariDataSource.class));
    }

    @Test
    void aMeasureWithTheRuler() {
        withoutTheDatabase(() -> assertThat(drawingCommands.measure(gm, sessionId, mapId,
                new MeasureCommand(35.0, 35.0, 140.0, 70.0, false, true, null, null))).isNotNull());
    }

    @Test
    void anAreaTemplate() {
        withoutTheDatabase(() -> assertThat(drawingCommands.template(gm, sessionId, mapId,
                new TemplateCommand(TemplateShape.CIRCLE, 70.0, 70.0, null, null, 140.0, 70.0, 2.0, false, true, null,
                        null))).isNotNull());
    }

    @Test
    void aPing() {
        withoutTheDatabase(() -> assertThat(drawingCommands.ping(gm, sessionId, mapId, new PingCommand(70, 70, false)))
                .isNotNull());
    }

    @Test
    void aSafetyCard() {
        withoutTheDatabase(() -> assertThat(safetyCards.play(gm, sessionId, SafetyCardKind.PAUSE)).isPresent());
    }

    @Test
    void aReadOfTheBoard() {
        map(); // the first read after a start reads the campaign's dice log

        withoutTheDatabase(() -> assertThat(map().tokens()).extracting(TokenDto::id).containsExactly(orc));
    }

    @Test
    void aLookAtTheMapAsThePlayersSeeIt() {
        withoutTheDatabase(() -> assertThat(snapshots.previewMap(gm, sessionId, mapId, 35, 35)).isNotNull());
    }

    @Test
    void theNextTurn_andATurnSetByHand() {
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));

        withoutTheDatabase(() -> turns.nextTurn(gm, sessionId, mapId));
        withoutTheDatabase(() -> turns.setTurn(gm, sessionId, mapId, new SetTurnCommand(7)));

        assertThat(map().turn()).isEqualTo(7);
        assertThat(jdbc.queryForObject("select turn from game_map where id = ?", Integer.class, mapId))
                .as("in the database, until it is written").isNotEqualTo(7);
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(jdbc.queryForObject("select turn from game_map where id = ?", Integer.class, mapId)).isEqualTo(7);
    }

    @Test
    void aMapHiddenFromThePlayers() {
        withoutTheDatabase(() -> maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false)));

        assertThat(map().revealed()).isFalse();
    }

    @Test
    void theGameTimeKept() {
        withoutTheDatabase(() -> time.update(gm, sessionId, GameTime.DEFAULT.withKept(true).withNow(3_600L)));

        assertThat(board(snapshots, gm, sessionId).settings().time().now()).isEqualTo(3_600L);
    }

    @Test
    void aNewMapIsWrittenAsItIsMade_withWhatWaitedOfTheCampaign() {
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 280, 70, null, true));
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        turns.setTurn(gm, sessionId, mapId, new SetTurnCommand(3));
        sql.clear();

        maps.addMap(gm, sessionId, new AddMapCommand("Cellar"));

        assertThat(sql.connections()).as("one transaction writes it all").isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from game_map where session_id = ?", Integer.class, sessionId))
                .isEqualTo(2);
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(280);
        assertThat(jdbc.queryForObject("select turn from game_map where id = ?", Integer.class, mapId)).isEqualTo(3);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void whoReadsTheCampaignsInTheDatabaseGetsWhatWaitedOfThem() {
        time.update(gm, sessionId, GameTime.DEFAULT.withKept(true).withNow(7_200L));
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();

        GameSession read = campaigns.findCommitted(List.of(sessionId)).get(sessionId);

        assertThat(read.getTime().now()).isEqualTo(7_200L);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void aRoll_andAHiddenOneShown() {
        map(); // the first read of the board reads the campaign's dice log
        withoutTheDatabase(() -> dice.roll(gm, sessionId, new RollCommand("d20", false, null, false, null, null,
                null)));
        RollDto hidden = dice.roll(gm, sessionId, new RollCommand("d6", true, null, false, null, null, null));

        withoutTheDatabase(() -> dice.reveal(gm, sessionId, hidden.id()));

        assertThat(delayed.hasUnwritten(sessionId)).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from dice_roll where session_id = ?", Integer.class,
                sessionId)).as("in the database, until the campaign is saved").isZero();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(jdbc.queryForList("select hidden from dice_roll where session_id = ? order by at, id",
                Boolean.class, sessionId)).containsExactly(false, false);
    }

    @Test
    void aFight_fromItsStartToItsEnd() {
        initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("d20").withWithoutSheet(""));
        map();
        CombatEntriesCommand theOrc = new CombatEntriesCommand(List.of(new CombatEntriesCommand.NewEntry(
                List.of(orc), null, null, null, null)));

        withoutTheDatabase(() -> combats.start(gm, sessionId, mapId, theOrc));
        withoutTheDatabase(() -> combats.next(gm, sessionId, mapId, new CombatEntryCommand(null)));
        withoutTheDatabase(this::map);
        withoutTheDatabase(() -> combats.end(gm, sessionId, mapId));

        assertThat(jdbc.queryForObject("select count(*) from fight where session_id = ?", Integer.class, sessionId))
                .isZero();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from fight where session_id = ? and ended_at is not null",
                Integer.class, sessionId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from fight_log_line l join fight f on f.id = l.fight_id"
                + " where f.session_id = ?", Integer.class, sessionId)).isPositive();
    }

    @Test
    void whoReadsThePastSessionsGetsTheRollsAndFightsThatWaited() {
        initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("d20").withWithoutSheet(""));
        map();
        dice.roll(gm, sessionId, new RollCommand("d20", false, null, false, null, null, null));
        combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(new CombatEntriesCommand.NewEntry(
                List.of(orc), null, null, null, null))));
        combats.end(gm, sessionId, mapId);
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();

        PastSessionDto today = pastSessions.list(gm, sessionId).getFirst();

        assertThat(today.rolls()).isPositive();
        assertThat(today.fights()).isEqualTo(1);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void aNewDrawingNoteOrWallWithAnIdTheClientMade() {
        // The first of a kind reads the kind's ids, once per start of the server.
        drawingCommands.addStroke(gm, sessionId, mapId, stroke(UUID.randomUUID()));
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "Trap", 70, 70));
        wallCommands.addWall(gm, sessionId, mapId, wall(UUID.randomUUID(), 0));
        UUID note = UUID.randomUUID();

        withoutTheDatabase(() -> drawingCommands.addStroke(gm, sessionId, mapId, stroke(UUID.randomUUID())));
        withoutTheDatabase(() -> noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(note, "Pit", 140, 70)));
        withoutTheDatabase(() -> wallCommands.addWall(gm, sessionId, mapId, wall(UUID.randomUUID(), 70)));

        withoutTheDatabase(() -> assertThatThrownBy(() -> noteCommands.addNote(gm, sessionId, mapId,
                new AddNoteCommand(note, "Again", 210, 70))).hasMessageContaining("Note already exists"));
    }

    @Test
    void anIdTheClientMadeIsRefusedWhenAThingOfACampaignThatIsNotInMemoryHasIt() {
        UUID theirs = UUID.randomUUID();
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(theirs, "Secret door", 70, 70));
        TestCampaign another = TestCampaign.create(sessions, snapshots, "Another board");
        // The notes' ids are read now, the first campaign's among them, in memory still.
        noteCommands.addNote(another.gm(), another.sessionId(), another.mapId(),
                new AddNoteCommand(UUID.randomUUID(), "Mine", 1, 1));
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        StoreProbe.forget(state, sessionId);
        assertThat(StoreProbe.loaded(state, sessionId)).isFalse();

        assertThatThrownBy(() -> noteCommands.addNote(another.gm(), another.sessionId(), another.mapId(),
                new AddNoteCommand(theirs, "Mine now", 1, 1))).hasMessageContaining("Note already exists");

        assertThat(jdbc.queryForObject("select title from note where id = ?", String.class, theirs))
                .isEqualTo("Secret door");
    }

    @Test
    void theTablesAndFormsOfATablesProject_afterTheirFirstUse_untilTheProjectChanges() {
        String owner = "tables@example.com";
        UUID project = generator.create(gm, owner, new GeneratorProjectRequest("Monsters", "", false)).id();
        generator.upload(gm, owner, project, Map.of(
                "color.json5", "{table: {name: 'color', entries: [{result: 'brown'}]}}".getBytes(
                        StandardCharsets.UTF_8),
                "rat.txt", "A $[color] rat".getBytes(StandardCharsets.UTF_8)), false);
        assertThat(generatorRolls.rollLinkedForm(project, "rat.txt", null)).containsExactly("A brown rat");

        withoutTheDatabase(() -> assertThat(generatorRolls.tablesOf(project)).hasSize(1));
        withoutTheDatabase(() -> assertThat(generatorRolls.rollLinkedForm(project, "rat.txt", null))
                .containsExactly("A brown rat"));

        generator.saveForm(gm, owner, project, "rat.txt", new GeneratorFormRequest("rat.txt", "A big $[color] rat"));
        assertThat(generatorRolls.rollLinkedForm(project, "rat.txt", null)).containsExactly("A big brown rat");
        generator.upload(gm, owner, project, Map.of("color.json5",
                "{table: {name: 'color', entries: [{result: 'gray'}]}}".getBytes(StandardCharsets.UTF_8)), true);
        assertThat(generatorRolls.rollLinkedForm(project, "rat.txt", null)).containsExactly("A big gray rat");

        generator.delete(gm, owner, project);
        assertThatThrownBy(() -> generatorRolls.rollLinkedForm(project, "rat.txt", null))
                .hasMessageContaining("No such project");
        assertThatThrownBy(() -> generatorRolls.tablesOf(project)).isInstanceOf(IllegalArgumentException.class);
    }

    /** That a campaign has a picture is asked of the database once: the picture never changes while it is there. */
    @Test
    void aTokenAndAnObjectWithAPictureTheCampaignWasAskedForBefore_andThePicturesType() {
        UUID picture = images.store(gm, sessionId, TestImages.png("Table.png"), ImageType.OBJECT);
        assertThat(images.contentType(gm, sessionId, picture)).isEqualTo("image/png");

        withoutTheDatabase(() -> tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Guard", "", 0, 0, "#ff0000", null, picture)));
        withoutTheDatabase(() -> objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Table", picture, 0, 0, 0.5, 1.33, false, null, null)));
        withoutTheDatabase(() -> assertThat(images.contentType(gm, sessionId, picture)).isEqualTo("image/png"));

        // A picture that is none of the campaign's is asked about each time, and one deleted is gone at once.
        assertThatThrownBy(() -> tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Guard", "", 0, 0, "#ff0000", null, UUID.randomUUID())))
                .hasMessageContaining("Unknown image");
        UUID unused = images.store(gm, sessionId, TestImages.png("Chair.png"), ImageType.OBJECT);
        assertThat(images.contentType(gm, sessionId, unused)).isEqualTo("image/png");
        images.delete(sessionId, unused);
        assertThatThrownBy(() -> images.contentType(gm, sessionId, unused)).hasMessageContaining("Image not found");
        assertThatThrownBy(() -> objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Chair", unused, 0, 0, 0.5, 1.33, false, null, null)))
                .hasMessageContaining("Unknown image");
    }

    /** A member who is signed in: an approved user who joins the campaign as a player. */
    private ParticipantPrincipal signedInMember(boolean admin) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser user = new AppUser("member-" + tag + "@example.com", "Member", "Member " + tag);
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(admin);
        appUsers.save(user);
        ParticipantDto joined = members.join(new JoinSessionRequest(joinCode, null, null), user.getId())
                .participant();
        return new ParticipantPrincipal(joined.id(), sessionId, joined.role());
    }

    /**
     * What every frame of a signed-in player's socket asks, a heartbeat too, and every request of theirs: whether
     * their campaign login still counts, which goes by their user as it is now.
     */
    @Test
    void whetherASignedInPlayersLoginStillCounts_asEveryFrameAndRequestAsks() {
        ParticipantPrincipal member = signedInMember(false);
        UUID userId = access.participantNow(member.participantId()).orElseThrow().participant().getUserId();

        withoutTheDatabase(() -> assertThat(access.activeParticipant(member.participantId(),
                new UserAccess.KeptWith(userId, 0))).isPresent());
        withoutTheDatabase(() -> assertThat(users.timesBlocked(Set.of(userId))).containsEntry(userId, 0));
    }

    /** A roll says whether an admin made it, and the board which of its people are admins. */
    @Test
    void aRollByASignedInPlayer_andABoardReadWithSignedInMembers() {
        ParticipantPrincipal member = signedInMember(false);
        signedInMember(true);
        map(); // the first read of the board reads the campaign's dice log

        withoutTheDatabase(() -> dice.roll(member, sessionId, new RollCommand("d20", false, null, false, null, null,
                null)));
        withoutTheDatabase(() -> assertThat(board(snapshots, gm, sessionId).participants())
                .filteredOn(ParticipantDto::admin).hasSize(1));
    }

    /** A browser's HTTP session as saved when the request that logged it in ended; the cookie that names it. */
    private Cookie browserOf(@Nullable SecurityContext signIn, ParticipantPrincipal... loggedInAs) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(httpSessions).doFilter(new MockHttpServletRequest(), response, (request, _) -> {
            HttpServletRequest http = (HttpServletRequest) request;
            if (signIn != null) {
                http.getSession().setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                        signIn);
            }
            for (ParticipantPrincipal login : loggedInAs) {
                logins.login(login, http);
            }
        });
        Cookie made = response.getCookie("SESSION");
        assertThat(made).isNotNull();
        return new Cookie("SESSION", made.getValue());
    }

    /** Sets the orc's hit points over HTTP, as the browser logged in as the GM; the answer's status. */
    private int hpOverHttp(Cookie browser, int hp) {
        try {
            return mvc.perform(MockMvcRequestBuilders.put("/api/sessions/{campaign}/tokens/{token}/sheet/hp",
                            sessionId, orc).cookie(browser).header("X-Participant-Id", gm.participantId())
                    .contentType(MediaType.APPLICATION_JSON).content("{\"locationId\":null,\"current\":" + hp + "}")
                    .with(MockMvcCsrf.xsrfToken())).andReturn().getResponse().getStatus();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private int getOverHttp(Cookie browser, ParticipantPrincipal as, String path) {
        try {
            return mvc.perform(MockMvcRequestBuilders.get(path).cookie(browser)
                    .header("X-Participant-Id", as.participantId())).andReturn().getResponse().getStatus();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * A request of a browser in play, from its HTTP session to its answer: the session, with its campaign login, was
     * read by the browser's first request after the server started, and when it was used waits to be written.
     */
    @Test
    void aRequestOfABrowserLoggedInToTheCampaign_afterItsFirst() throws Exception {
        Cookie browser = browserOf(null, gm);
        assertThat(hpOverHttp(browser, 12)).as("the first request, which reads the session").isEqualTo(200);

        withoutTheDatabase(() -> assertThat(hpOverHttp(browser, 9)).isEqualTo(200));
        withoutTheDatabase(() -> assertThat(getOverHttp(browser, gm, "/api/me")).isEqualTo(200));

        assertThat(sheets.get(gm, sessionId, orc).total().current()).isEqualTo(9);
    }

    /** As above, of a browser that is signed in too: who is signed in is read from the session on every request. */
    @Test
    void aRequestOfASignedInBrowser_afterItsFirst() throws Exception {
        String subject = UUID.randomUUID().toString();
        String email = "hot-" + subject + "@example.com";
        Users.Account account = Users.Account.google(subject, email, true, "Hot");
        users.signedIn(account, null);
        AppUser user = users.userOf(account).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        appUsers.save(user);
        ParticipantDto joined = members.join(new JoinSessionRequest(joinCode, null, null), user.getId())
                .participant();
        ParticipantPrincipal player = new ParticipantPrincipal(joined.id(), sessionId, joined.role());
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", subject, "email", email, "email_verified", true, "name", "Hot"), "sub");
        Cookie browser = browserOf(new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(), "google")),
                player, gm);
        assertThat(getOverHttp(browser, player, "/api/me")).as("the first request").isEqualTo(200);

        withoutTheDatabase(() -> assertThat(getOverHttp(browser, player, "/api/me")).isEqualTo(200));
        withoutTheDatabase(() -> assertThat(hpOverHttp(browser, 8)).as("as the GM, logged in there too")
                .isEqualTo(200));
    }

    private static AddStrokeCommand stroke(UUID id) {
        return new AddStrokeCommand("#123456", 3, List.of(10.0, 10.0, 50.0, 60.0), null, id);
    }

    private static AddWallCommand wall(UUID id, double y) {
        return new AddWallCommand(0, y, 140, y, WallKind.WALL, null, id, null, null, null);
    }

    @Test
    void aPlannedStopWritesWhatWaits() {
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 280, 70, null, true));
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(35);

        delayed.stop();
        try {
            assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(280);
        } finally {
            delayed.start();
        }
    }

    @Test
    void whatWaitsIsWrittenLater_eachThingOnce() {
        for (int x = 70; x <= 210; x += 35) {
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, x, 70, null, true));
        }
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(35);

        sql.clear();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();

        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(210);
        assertThat(sql.statements()).filteredOn(statement -> statement.startsWith("insert into token ")).hasSize(1);
    }
}
