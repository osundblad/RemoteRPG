package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.store.Kinds;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.ObjectFrame;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.StairsWay;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;


/** The undo stash keeps deletions a while, for their deleter only, and a campaign's newest few. */
class UndoStashTests {

    private final UUID session = UUID.randomUUID();
    private final UUID map = UUID.randomUUID();
    private final UUID gm = UUID.randomUUID();

    /** A clock that stands still until moved. */
    private static final class TestClock extends Clock {
        Instant now = Instant.parse("2026-01-01T00:00:00Z");

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    /** What an undo does with the stash: {@link UndoStash#peek} and {@link UndoStash#forget} in one. */
    private static UndoStash.Deleted take(UndoStash stash, UUID undoId, UUID sessionId, UUID actorId) {
        UndoStash.Deleted deleted = stash.peek(undoId, sessionId, actorId);
        stash.forget(undoId, deleted);
        return deleted;
    }

    private MapFloor floorWith(UUID sessionId, UUID imageId) {
        MapFloor floor = new MapFloor(sessionId, map, 1);
        floor.setImageId(imageId);
        return floor;
    }

    @Test
    void forgetsTheCampaignsDeletedFloorsWithADeletedTexture_andADeletionLeftWithNothing() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID texture = UUID.randomUUID();
        UUID onlyThose = UUID.randomUUID();
        UUID mixed = UUID.randomUUID();
        UUID otherCampaign = UUID.randomUUID();
        UUID beingFilled = UUID.randomUUID();
        stash.entry(onlyThose, session, map, gm).floors.add(floorWith(session, texture));
        UndoStash.Deleted both = stash.entry(mixed, session, map, gm);
        both.floors.add(floorWith(session, texture));
        MapFloor other = floorWith(session, UUID.randomUUID());
        both.floors.add(other);
        UUID elsewhere = UUID.randomUUID();
        stash.entry(otherCampaign, elsewhere, map, gm).floors.add(floorWith(elsewhere, texture));
        stash.entry(beingFilled, session, map, gm); // handed out, nothing added to it yet

        stash.forgetImage(session, texture);

        assertThatThrownBy(() -> stash.peek(onlyThose, session, gm)).hasMessageContaining("Too late");
        assertThat(stash.peek(mixed, session, gm).floors).containsExactly(other);
        assertThat(stash.peek(otherCampaign, elsewhere, gm).floors).hasSize(1);
        assertThat(stash.peek(beingFilled, session, gm).isEmpty()).isTrue();
    }

    @Test
    void aDeletedPicture_isTakenOffTheCampaignsDeletedTokensAndObjects_whichCanStillBePutBack() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID picture = UUID.randomUUID();
        UUID another = UUID.randomUUID();
        Token goblin = new Token(session, map, TokenType.NPC, "Goblin", 0, 0, "#00ff00", null, picture);
        MapObject chest = new MapObject(session, map, "Chest", picture, 0, 0, 1, 1, 1);
        MapObject tree = new MapObject(session, map, "Tree", another, 0, 0, 1, 1, 2);
        tree.setOverheadImageId(picture);
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted deleted = stash.entry(undoId, session, map, gm);
        deleted.tokens.add(goblin);
        deleted.objects.add(chest);
        deleted.objects.add(tree);
        UUID elsewhere = UUID.randomUUID();
        Token theirs = new Token(elsewhere, map, TokenType.NPC, "Orc", 0, 0, "#00ff00", null, picture);
        UUID theirUndo = UUID.randomUUID();
        stash.entry(theirUndo, elsewhere, map, gm).tokens.add(theirs);

        stash.forgetImage(session, picture);

        UndoStash.Deleted kept = stash.peek(undoId, session, gm);
        assertThat(kept.tokens).singleElement().extracting(Token::getImageId).isNull();
        assertThat(kept.objects).extracting(MapObject::getImageId).containsExactly(null, another);
        assertThat(kept.objects).extracting(MapObject::getOverheadImageId).containsExactly(null, null);
        assertThat(stash.peek(theirUndo, elsewhere, gm).tokens).singleElement()
                .extracting(Token::getImageId).isEqualTo(picture);
    }

    @Test
    void mergedPictures_areThoseTheCampaignsDeletedThingsShowWhenPutBack() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID duplicate = UUID.randomUUID();
        UUID kept = UUID.randomUUID();
        UUID untouched = UUID.randomUUID();
        Token goblin = new Token(session, map, TokenType.NPC, "Goblin", 0, 0, "#00ff00", null, duplicate);
        Token bare = new Token(session, map, TokenType.NPC, "Bare", 0, 0, "#00ff00", null, null);
        MapObject tree = new MapObject(session, map, "Tree", untouched, 0, 0, 1, 1, 1);
        tree.setOverheadImageId(duplicate);
        MapFloor floor = floorWith(session, duplicate);
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted deleted = stash.entry(undoId, session, map, gm);
        deleted.tokens.add(goblin);
        deleted.tokens.add(bare);
        deleted.objects.add(tree);
        deleted.floors.add(floor);
        UUID elsewhere = UUID.randomUUID();
        Token theirs = new Token(elsewhere, map, TokenType.NPC, "Orc", 0, 0, "#00ff00", null, duplicate);
        UUID theirUndo = UUID.randomUUID();
        stash.entry(theirUndo, elsewhere, map, gm).tokens.add(theirs);

        stash.replaceImages(session, Map.of(duplicate, kept), Map.of());

        assertThat(goblin.getImageId()).isEqualTo(kept);
        assertThat(bare.getImageId()).isNull();
        assertThat(tree.getImageId()).isEqualTo(untouched);
        assertThat(tree.getOverheadImageId()).isEqualTo(kept);
        assertThat(floor.getImageId()).isEqualTo(kept);
        assertThat(theirs.getImageId()).isEqualTo(duplicate);
    }

    @Test
    void aMapsPictureKept_showsNoneOnceDeleted_orTheOneItWasMergedInto_andStaysToBePutBack() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID deletedPicture = UUID.randomUUID();
        UUID duplicate = UUID.randomUUID();
        UUID kept = UUID.randomUUID();
        UndoStash.Board board = new UndoStash.Board(-70, 0, 2100, 1400, null, null);
        UUID replaced = UUID.randomUUID();
        stash.entry(replaced, session, map, gm).picture = new UndoStash.Picture(deletedPicture, 1.5, 3, 4, board);
        UUID merged = UUID.randomUUID();
        UndoStash.Board leftDuplicate = new UndoStash.Board(0, 0, 700, 700, null,
                new UndoStash.Left(duplicate, 1400, 1050, "shown"));
        stash.entry(merged, session, map, gm).picture = new UndoStash.Picture(duplicate, 1, 0, 0, leftDuplicate);
        UUID none = UUID.randomUUID();
        stash.entry(none, session, map, gm).picture = new UndoStash.Picture(null, 1, 0, 0, null);

        stash.forgetImage(session, deletedPicture);
        stash.replaceImages(session, Map.of(duplicate, kept), Map.of());

        assertThat(stash.peek(replaced, session, gm).picture)
                .isEqualTo(new UndoStash.Picture(null, 1.5, 3, 4, board));
        assertThat(stash.peek(merged, session, gm).picture.imageId()).isEqualTo(kept);
        // the map shows the one kept now, so what the PCs explored still fits it
        assertThat(stash.peek(merged, session, gm).picture.board().left())
                .isEqualTo(new UndoStash.Left(kept, 1400, 1050, "shown"));
        assertThat(stash.peek(none, session, gm).picture.imageId()).isNull();
    }

    /** What explored land shows is worked out of these only: a campaign may have many large maps. */
    @Test
    void theMapsOfBoards_areThoseABoardIsKeptOfWithItsFog() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UndoStash.Left left = new UndoStash.Left(UUID.randomUUID(), 700, 700, "shown");
        UndoStash.Board board = new UndoStash.Board(0, 0, 2100, 1400, null, left);
        stash.entry(UUID.randomUUID(), session, map, gm).picture = new UndoStash.Picture(null, 1, 0, 0, board);
        stash.entry(UUID.randomUUID(), session, map, gm).picture = new UndoStash.Picture(null, 1, 0, 0, board);
        stash.entry(UUID.randomUUID(), session, UUID.randomUUID(), gm).picture =
                new UndoStash.Picture(null, 1, 0, 0, null);
        stash.entry(UUID.randomUUID(), session, UUID.randomUUID(), gm).picture =
                new UndoStash.Picture(null, 1, 0, 0, board.leaving(null));
        stash.entry(UUID.randomUUID(), session, UUID.randomUUID(), gm);
        stash.entry(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), gm).picture =
                new UndoStash.Picture(null, 1, 0, 0, board);

        assertThat(stash.mapsOfBoards(session)).containsExactly(map);
    }

    @Test
    void aMapsFogStartedOver_isForgottenFromItsPicturesKept_butTheBoardStaysToBePutBack() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        FogService.Bitmaps fog = new FogService.Bitmaps(new byte[4], new byte[4], null, new byte[1]);
        UndoStash.Left left = new UndoStash.Left(UUID.randomUUID(), 700, 700, "shown");
        UUID onThisMap = UUID.randomUUID();
        stash.entry(onThisMap, session, map, gm).picture =
                new UndoStash.Picture(null, 1, 0, 0, new UndoStash.Board(0, 0, 2100, 1400, fog, left));
        UUID removal = UUID.randomUUID();
        stash.entry(removal, session, map, gm).picture = new UndoStash.Picture(null, 1, 0, 0, null);
        UUID onAnotherMap = UUID.randomUUID();
        UUID otherMap = UUID.randomUUID();
        stash.entry(onAnotherMap, session, otherMap, gm).picture =
                new UndoStash.Picture(null, 1, 0, 0, new UndoStash.Board(0, 0, 2100, 1400, fog, left));
        UUID inAnotherCampaign = UUID.randomUUID();
        UUID otherSession = UUID.randomUUID();
        stash.entry(inAnotherCampaign, otherSession, map, gm).picture =
                new UndoStash.Picture(null, 1, 0, 0, new UndoStash.Board(0, 0, 2100, 1400, fog, left));

        stash.forgetFog(session, map);

        assertThat(stash.peek(onThisMap, session, gm).picture.board())
                .isEqualTo(new UndoStash.Board(0, 0, 2100, 1400, null, left));
        assertThat(stash.peek(removal, session, gm).picture.board()).isNull();
        assertThat(stash.peek(onAnotherMap, session, gm).picture.board().fog()).isSameAs(fog);
        assertThat(stash.peek(inAnotherCampaign, otherSession, gm).picture.board().fog()).isSameAs(fog);
    }

    @Test
    void aMapsPictureKept_isMeasuredAtOnce_makingRoomInItsCampaign() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, 2_900, 1_000_000, clock);
        UUID older = UUID.randomUUID();
        stash.entry(older, session, map, gm).strokes.add(strokeOf(400));
        clock.now = clock.now.plusSeconds(1);
        FogService.Bitmaps fog = new FogService.Bitmaps(new byte[300], new byte[300], null, null);
        UndoStash.Picture picture = new UndoStash.Picture(null, 1, 0, 0,
                new UndoStash.Board(0, 0, 2100, 1400, fog,
                        new UndoStash.Left(UUID.randomUUID(), 700, 700, "shown")));
        UUID undoId = UUID.randomUUID();
        ParticipantPrincipal actor = new ParticipantPrincipal(gm, session, Role.GM);

        stash.keepPicture(undoId, actor, session, map, picture);

        // 1000 + 300 + 600 for the picture and its fog, with the older deletion over the campaign's: that one goes now
        assertThatThrownBy(() -> stash.peek(older, session, gm)).hasMessageContaining("Too late");
        assertThat(stash.peek(undoId, session, gm).picture).isEqualTo(picture);
        stash.keepPicture(null, actor, session, map, picture); // without an undo id nothing is kept
    }

    /**
     * A map picture's change is undone on its own: its undo id is refused for a deletion, and one in use for a deletion
     * is refused for a picture change.
     */
    @Test
    void aPictureChangeKeepsAnUndoIdOfItsOwn() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        ParticipantPrincipal actor = new ParticipantPrincipal(gm, session, Role.GM);
        UndoStash.Picture picture = new UndoStash.Picture(null, 1, 0, 0, null);
        UUID deletion = UUID.randomUUID();
        stash.keep(deletion, actor, session, map, kept -> kept.strokes.add(strokeOf(10)));
        UUID pictureChange = UUID.randomUUID();
        stash.keepPicture(pictureChange, actor, session, map, picture);

        assertThatThrownBy(() -> stash.keepPicture(deletion, actor, session, map, picture))
                .hasMessageContaining("undo id is in use");
        assertThatThrownBy(() -> stash.keep(pictureChange, actor, session, map, kept -> kept.strokes.add(strokeOf(10))))
                .hasMessageContaining("undo id is in use");
        assertThatThrownBy(() -> stash.entry(pictureChange, session, map, gm))
                .hasMessageContaining("undo id is in use");
        assertThat(stash.peek(deletion, session, gm).picture).isNull();
        assertThat(stash.peek(pictureChange, session, gm).strokes).isEmpty();
    }

    @Test
    void aMapsPictureKept_isSomethingToPutBack_measuredWithTheFogItKeeps() {
        UndoStash.Deleted deleted = new UndoStash(Duration.ofMinutes(30), 50, new TestClock())
                .entry(UUID.randomUUID(), session, map, gm);
        assertThat(deleted.isEmpty()).isTrue();

        deleted.picture = new UndoStash.Picture(null, 1, 0, 0, null);
        assertThat(deleted.isEmpty()).isFalse();
        assertThat(deleted.size()).isEqualTo(UndoStash.ENTRY_SIZE + 300);

        FogService.Bitmaps fog = new FogService.Bitmaps(new byte[100], new byte[100], null, null);
        deleted.picture = new UndoStash.Picture(null, 1, 0, 0, new UndoStash.Board(0, 0, 700, 700, fog, null));
        assertThat(deleted.size()).isEqualTo(UndoStash.ENTRY_SIZE + 300 + 200);
        deleted.picture = new UndoStash.Picture(null, 1, 0, 0, new UndoStash.Board(0, 0, 700, 700, null, null));
        assertThat(deleted.size()).isEqualTo(UndoStash.ENTRY_SIZE + 300);
    }

    @Test
    void keptFogBitmaps_areACopyOfThoseTheyWereTakenFrom() {
        byte[] explored = {1, 2, 3};
        FogService.Bitmaps original = new FogService.Bitmaps(new byte[2], explored, null, null);

        FogService.Bitmaps copy = original.copy();
        explored[0] = 9;

        assertThat(copy.explored()).containsExactly(1, 2, 3);
        assertThat(copy.seenWalls()).isNull();
        assertThat(copy.sameAs(original.copy())).isFalse();
        assertThat(copy.size()).isEqualTo(2 + 3);
    }

    @Test
    void keepsNothingWithoutAnUndoId() {
        assertThat(new UndoStash(Duration.ofMinutes(30), 50, new TestClock()).entry(null, session, map, gm)).isNull();
    }

    @Test
    void gathersDeletionsWithTheSameUndoIdAndRefusesItForAnythingElse() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted first = stash.entry(undoId, session, map, gm);

        assertThat(stash.entry(undoId, session, map, gm)).isSameAs(first);
        refused(() -> stash.entry(undoId, session, map, UUID.randomUUID()),
                HttpStatus.BAD_REQUEST, "That undo id is in use");
        refused(() -> stash.entry(undoId, session, UUID.randomUUID(), gm),
                HttpStatus.BAD_REQUEST, "That undo id is in use");
    }

    @Test
    void forgetsWhatHasBeenKeptTooLong() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, clock);
        UUID undoId = UUID.randomUUID();
        stash.entry(undoId, session, map, gm);

        clock.now = clock.now.plus(Duration.ofMinutes(31));

        refused(() -> take(stash, undoId, session, gm), HttpStatus.NOT_FOUND, "Too late to bring that back");
    }

    @Test
    void keepsTheNewestOfACampaign() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 2, clock);
        UUID oldest = UUID.randomUUID();
        UUID middle = UUID.randomUUID();
        UUID newest = UUID.randomUUID();
        UUID otherCampaigns = UUID.randomUUID();
        for (UUID id : new UUID[]{oldest, middle, newest}) {
            stash.entry(id, session, map, gm);
            clock.now = clock.now.plusSeconds(1);
        }
        stash.entry(otherCampaigns, UUID.randomUUID(), map, gm);

        refused(() -> take(stash, oldest, session, gm), HttpStatus.NOT_FOUND, "Too late to bring that back");
        assertThat(take(stash, middle, session, gm)).isNotNull();
        assertThat(take(stash, newest, session, gm)).isNotNull();
    }

    @Test
    void givesItOnlyToItsDeleterOnceAndKeepsItForThemWhenSomebodyElseAsks() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID undoId = UUID.randomUUID();
        stash.entry(undoId, session, map, gm);

        refused(() -> take(stash, undoId, session, UUID.randomUUID()),
                HttpStatus.FORBIDDEN, "Only the one who deleted it");
        assertThat(take(stash, undoId, session, gm)).isNotNull();
        refused(() -> take(stash, undoId, session, gm), HttpStatus.NOT_FOUND, "Too late to bring that back");
    }

    @Test
    void lookingDoesNotTakeIt_andOnceForgottenItIsGone() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted kept = stash.entry(undoId, session, map, gm);

        assertThat(stash.peek(undoId, session, gm)).isSameAs(kept);
        assertThat(stash.peek(undoId, session, gm)).isSameAs(kept);
        stash.forget(undoId, kept);
        stash.forget(undoId, kept);
        assertThatThrownBy(() -> stash.peek(undoId, session, gm)).hasMessageContaining("Too late");
    }

    @Test
    void whatIsBeingPutBackIsKeptUntilThatIsOver() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 1, 1_000, 1_000, clock);
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted kept = stash.entry(undoId, session, map, gm);
        Stroke stroke = strokeOf(2_000);
        kept.strokes.add(stroke);

        assertThat(stash.takeUp(undoId, session, gm)).isSameAs(kept);
        clock.now = clock.now.plus(Duration.ofMinutes(31));
        stash.sweep();
        stash.entry(UUID.randomUUID(), session, map, gm);
        stash.entry(UUID.randomUUID(), session, map, gm);
        assertThat(stash.isFree(Kinds.STROKE, stroke.getId(), () -> false)).isFalse();

        stash.release(kept);
        stash.sweep();
        assertThat(stash.isFree(Kinds.STROKE, stroke.getId(), () -> false)).isTrue();
        assertThatThrownBy(() -> stash.takeUp(undoId, session, gm)).hasMessageContaining("Too late");
    }

    @Test
    void anIdIsFreeOnceNothingHasItAndNothingWithItIsKept() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted kept = stash.entry(undoId, session, map, gm);
        Stroke stroke = strokeOf(1);
        kept.strokes.addAll(List.of(stroke));
        assertThat(stash.isFree(Kinds.STROKE, stroke.getId(), () -> false)).isFalse();
        assertThat(stash.isFree(Kinds.STROKE, UUID.randomUUID(), () -> true)).isFalse();
        assertThat(stash.isFree(Kinds.STROKE, UUID.randomUUID(), () -> false)).isTrue();

        AtomicBoolean back = new AtomicBoolean();
        assertThat(stash.isFree(Kinds.STROKE, stroke.getId(), () -> {
            boolean was = back.getAndSet(true);
            stash.forget(undoId, kept); // put back just after it was looked for
            return was;
        })).isFalse();
    }

    @Test
    void anIdIsKeptForItsKindOnly_andForAsLongAsTheThingIsKept() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID image = UUID.randomUUID();
        MapFloor floor = floorWith(session, image);
        UndoStash.Deleted kept = stash.entry(UUID.randomUUID(), session, map, gm);
        kept.floors.add(floor);
        kept.strokes.add(strokeOf(1));

        assertThat(stash.isFree(Kinds.STROKE, floor.getId(), () -> false)).isTrue();
        assertThat(stash.isFree(Kinds.TOKEN, floor.getId(), () -> false)).isTrue();
        assertThat(stash.isFree(Kinds.MAP_FLOOR, floor.getId(), () -> false)).isFalse();

        stash.forgetImage(session, image);
        assertThat(kept.floors).isEmpty();
        assertThat(stash.isFree(Kinds.MAP_FLOOR, floor.getId(), () -> false)).isTrue();
    }

    @Test
    void nobodyPushesOutWhatAnotherParticipantKeeps() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 3, 3_000, 1_000_000, clock);
        UUID player = UUID.randomUUID();
        UUID gms = UUID.randomUUID();
        stash.entry(gms, session, map, gm).strokes.add(strokeOf(300));
        List<UUID> players = Stream.generate(UUID::randomUUID).limit(6).toList();
        for (UUID undoId : players) {
            clock.now = clock.now.plusSeconds(1);
            stash.entry(undoId, session, map, player).strokes.add(strokeOf(300));
        }
        stash.sweep();

        assertThat(stash.peek(gms, session, gm)).isNotNull();
        assertThatThrownBy(() -> stash.peek(players.get(4), session, player)).hasMessageContaining("Too late");
        assertThat(stash.peek(players.get(5), session, player)).isNotNull();

        for (int i = 0; i < 6; i++) {
            clock.now = clock.now.plusSeconds(1);
            stash.entry(UUID.randomUUID(), session, map, player); // of nothing
        }
        assertThat(stash.peek(gms, session, gm)).isNotNull();
        assertThatThrownBy(() -> stash.peek(players.get(5), session, player)).hasMessageContaining("Too late");
    }

    @Test
    void eachParticipantKeepsTheirOwnNewest() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 3, clock);
        UUID player = UUID.randomUUID();
        UUID gms = UUID.randomUUID();
        stash.entry(gms, session, map, gm);
        List<UUID> players = Stream.generate(UUID::randomUUID).limit(5).toList();
        for (UUID undoId : players) {
            clock.now = clock.now.plusSeconds(1);
            stash.entry(undoId, session, map, player);
        }

        assertThat(stash.peek(gms, session, gm)).isNotNull();
        assertThatThrownBy(() -> stash.peek(players.get(1), session, player)).hasMessageContaining("Too late");
        assertThat(players.subList(2, 5)).allSatisfy(undoId ->
                assertThat(stash.peek(undoId, session, player)).isNotNull());
    }

    /** It is too much until it may go itself. */
    @Test
    void whatIsTooLargeAndStillInUsePushesOutNothingOfOthers() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, 5_000, 8_000, clock);
        UUID player = UUID.randomUUID();
        UUID gms = UUID.randomUUID();
        UUID others = UUID.randomUUID();
        UUID elsewhere = UUID.randomUUID();
        UUID large = UUID.randomUUID();
        stash.entry(gms, session, map, gm).strokes.add(strokeOf(300));
        stash.entry(others, elsewhere, map, gm).strokes.add(strokeOf(300));
        clock.now = clock.now.plusSeconds(1);
        stash.entry(large, session, map, player).strokes.add(strokeOf(10_000));

        stash.entry(large, session, map, player);
        UndoStash.Deleted taken = stash.takeUp(large, session, player);
        stash.sweep();
        assertThat(stash.peek(large, session, player)).isNotNull();
        assertThat(stash.peek(gms, session, gm)).isNotNull();
        assertThat(stash.peek(others, elsewhere, gm)).isNotNull();

        stash.release(taken);
        stash.sweep();
        assertThatThrownBy(() -> stash.peek(large, session, player)).hasMessageContaining("Too late");
        assertThat(stash.peek(gms, session, gm)).isNotNull();
        assertThat(stash.peek(others, elsewhere, gm)).isNotNull();
    }

    @Test
    void deletionsOfNothingAreLimitedTogetherToo() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, 10_000, 1_000_000, new TestClock());
        List<UUID> participants = Stream.generate(UUID::randomUUID).limit(20).toList();
        Map<UUID, UUID> undoIds = new HashMap<>();
        participants.forEach(who -> {
            undoIds.put(who, UUID.randomUUID());
            stash.entry(undoIds.get(who), session, map, who);
        });
        stash.sweep();

        assertThat(participants.stream().filter(who -> {
            try {
                return stash.peek(undoIds.get(who), session, who) != null;
            } catch (ResponseStatusException e) {
                return false;
            }
        })).hasSize(10);
    }

    @Test
    void forgettingWhatWasForgottenForItsAgeLeavesANewerOneUnderTheSameId() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, clock);
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted old = stash.entry(undoId, session, map, gm);
        clock.now = clock.now.plus(Duration.ofMinutes(31));
        stash.sweep();
        UndoStash.Deleted newer = stash.entry(undoId, session, map, gm);

        stash.forget(undoId, old);

        assertThat(stash.peek(undoId, session, gm)).isSameAs(newer);
    }

    private static Stroke strokeOf(int characters) {
        return new Stroke(UUID.randomUUID(), UUID.randomUUID(), "#000000", 1, "1".repeat(characters), false);
    }

    @Test
    void aCampaignKeepsItsNewestDeletionsUpToItsSize() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, 3_000, 1_000_000, clock);
        UUID first = UUID.randomUUID();
        stash.entry(first, session, map, gm).strokes.add(strokeOf(600));
        clock.now = clock.now.plusSeconds(1);
        UUID second = UUID.randomUUID();
        stash.entry(second, session, map, gm).strokes.add(strokeOf(600));
        clock.now = clock.now.plusSeconds(1);
        UUID other = UUID.randomUUID();
        UUID otherSession = UUID.randomUUID();
        stash.entry(other, otherSession, map, gm).strokes.add(strokeOf(600));

        // the next deletion makes room: the first one goes, the campaign's newest and the other campaign's stay
        stash.entry(UUID.randomUUID(), session, map, gm);

        assertThatThrownBy(() -> stash.peek(first, session, gm)).hasMessageContaining("Too late");
        assertThat(stash.peek(second, session, gm)).isNotNull();
        assertThat(stash.peek(other, otherSession, gm)).isNotNull();
    }

    @Test
    void allCampaignsTogetherKeepUpToTheTotalSize_andTheSweepTrimsWhatGrewMeanwhile() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, 1_000_000, 2_000, clock);
        UUID old = UUID.randomUUID();
        UUID oldSession = UUID.randomUUID();
        stash.entry(old, oldSession, map, gm).strokes.add(strokeOf(600));
        clock.now = clock.now.plusSeconds(1);
        UUID recent = UUID.randomUUID();
        stash.entry(recent, session, map, gm).strokes.add(strokeOf(600));

        stash.sweep();

        assertThatThrownBy(() -> stash.peek(old, oldSession, gm)).hasMessageContaining("Too late");
        assertThat(stash.peek(recent, session, gm)).isNotNull();
    }

    /**
     * Over the total, the campaign keeping the most loses its oldest first: a few campaigns that keep much (one GM's,
     * say) do not push out an older deletion of a campaign that keeps little.
     */
    @Test
    void overTheTotalSize_theCampaignKeepingTheMostLosesItsOldestFirst() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, 1_000_000, 3_000, clock);
        UUID small = UUID.randomUUID();
        UUID smallSession = UUID.randomUUID();
        stash.entry(small, smallSession, map, gm).strokes.add(strokeOf(300));
        clock.now = clock.now.plusSeconds(1);
        UUID bigFirst = UUID.randomUUID();
        stash.entry(bigFirst, session, map, gm).strokes.add(strokeOf(400));
        clock.now = clock.now.plusSeconds(1);
        UUID bigSecond = UUID.randomUUID();
        stash.entry(bigSecond, session, map, gm).strokes.add(strokeOf(400));

        stash.sweep();

        assertThat(stash.peek(small, smallSession, gm)).isNotNull();
        assertThatThrownBy(() -> stash.peek(bigFirst, session, gm)).hasMessageContaining("Too late");
        assertThat(stash.peek(bigSecond, session, gm)).isNotNull();
    }

    /**
     * A deletion fills its entry after it was handed out, outside the stash's lock, while another campaign's deletion
     * or the sweep measures every entry: measuring never fails, and nothing added is lost.
     */
    @Test
    void anEntryGrowingWhileOtherCampaignsDeleteAndTheSweepRuns_isMeasuredWithoutFailing() throws Exception {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UUID undoId = UUID.randomUUID();
        UndoStash.Deleted growing = stash.entry(undoId, session, map, gm);
        int added = 20_000;
        AtomicBoolean done = new AtomicBoolean();
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread trimming = new Thread(() -> {
            try {
                while (!done.get()) {
                    stash.entry(UUID.randomUUID(), UUID.randomUUID(), map, gm);
                    stash.sweep();
                }
            } catch (Throwable t) {
                failure.set(t);
            }
        });
        trimming.start();
        for (int i = 0; i < added && failure.get() == null; i++) {
            growing.strokes.add(strokeOf(10));
            growing.addedWalls.add(UUID.randomUUID());
        }
        done.set(true);
        trimming.join();

        assertThat(failure.get()).isNull();
        assertThat(stash.peek(undoId, session, gm).strokes).hasSize(added);
        assertThat(growing.addedWalls).hasSize(added);
    }

    @Test
    void theDeletionBeingKeptNowIsNeverDropped_evenWhenItIsLarge() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, 1_000, 1_000, new TestClock());
        UUID undoId = UUID.randomUUID();
        stash.entry(undoId, session, map, gm).strokes.add(strokeOf(5_000));

        // a further deletion with the same undo id adds to it
        stash.entry(undoId, session, map, gm).strokes.add(strokeOf(10));

        assertThat(stash.peek(undoId, session, gm).strokes).hasSize(2);
    }

    @Test
    void puttingBackChangesWhatThePcsSee_onlyWithPcsLightsWallsOrObjectsThatBlockTheView() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        UndoStash.Deleted npcAndChest = stash.entry(UUID.randomUUID(), session, map, gm);
        npcAndChest.tokens.add(new Token(session, map, TokenType.NPC, "Goblin", 0, 0, "#00ff00", null, null));
        npcAndChest.objects.add(new MapObject(session, map, "Chest", null, 0, 0, 1, 1, 1));
        npcAndChest.strokes.add(strokeOf(10));
        UndoStash.Deleted pc = stash.entry(UUID.randomUUID(), session, map, gm);
        pc.tokens.add(new Token(session, map, TokenType.PC, "Hero", 0, 0, "#00ff00", null, null));
        UndoStash.Deleted wall = stash.entry(UUID.randomUUID(), session, map, gm);
        wall.walls.add(new Wall(session, map, 0, 0, 100, 0, WallKind.WALL));
        UndoStash.Deleted erasedInPart = stash.entry(UUID.randomUUID(), session, map, gm);
        erasedInPart.addedWalls.add(UUID.randomUUID());
        UndoStash.Deleted boulder = stash.entry(UUID.randomUUID(), session, map, gm);
        MapObject blocking = new MapObject(session, map, "Boulder", null, 0, 0, 1, 1, 1);
        blocking.setBlocksVision(true);
        boulder.objects.add(blocking);

        assertThat(npcAndChest.affectsVision()).isFalse();
        assertThat(pc.affectsVision()).isTrue();
        assertThat(wall.affectsVision()).isTrue();
        assertThat(erasedInPart.affectsVision()).isTrue();
        assertThat(boulder.affectsVision()).isTrue();
    }

    @Test
    void ofTheStairsAParticipantTookOnlyTheLatestAreKept_andTheyPushOutNothingElse() {
        TestClock clock = new TestClock();
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, clock);
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), session, Role.PLAYER);
        List<UUID> deletedByTheGm = Stream.generate(UUID::randomUUID).limit(50).toList();
        deletedByTheGm.forEach(undoId -> stash.entry(undoId, session, map, gm).strokes.add(strokeOf(10)));
        List<UUID> undoIds = Stream.generate(UUID::randomUUID).limit(60).toList();

        for (UUID undoId : undoIds) {
            clock.now = clock.now.plusMillis(100);
            stash.keepStairsTaken(undoId, player, session, map, tookStairs());
        }

        assertThat(deletedByTheGm).allSatisfy(undoId ->
                assertThat(stash.peek(undoId, session, gm).strokes).hasSize(1));
        assertThat(stash.peek(undoIds.get(50), session, player.participantId()).stairsTaken).isNotNull();
        refused(() -> stash.peek(undoIds.get(49), session, player.participantId()), HttpStatus.NOT_FOUND, "Too late");
    }

    @Test
    void stairsTakenPushOutNothingElse_whereTheCampaignKeepsAsMuchAsItMay() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, 2_000, 10_000, new TestClock());
        UUID deletedByTheGm = UUID.randomUUID();
        stash.entry(deletedByTheGm, session, map, gm).strokes.add(strokeOf(890));
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), session, Role.PLAYER);

        for (int i = 0; i < 20; i++) {
            stash.keepStairsTaken(UUID.randomUUID(), player, session, map, tookStairs());
        }
        stash.sweep();

        assertThat(stash.peek(deletedByTheGm, session, gm).strokes).hasSize(1);
    }

    @Test
    void stairsTakenAreUndoneOnTheirOwn_underAnUndoIdNothingElseHas() {
        UndoStash stash = new UndoStash(Duration.ofMinutes(30), 50, new TestClock());
        ParticipantPrincipal actor = new ParticipantPrincipal(gm, session, Role.GM);
        UUID undoId = UUID.randomUUID();
        stash.keepStairsTaken(undoId, actor, session, map, tookStairs());

        refused(() -> stash.keepStairsTaken(undoId, actor, session, map, tookStairs()), HttpStatus.BAD_REQUEST,
                "in use");
        refused(() -> stash.keepStairsMade(undoId, actor, session, map, List.of()), HttpStatus.BAD_REQUEST, "in use");
        refused(() -> stash.entry(undoId, session, map, gm), HttpStatus.BAD_REQUEST, "in use");
        stash.keepStairsTaken(null, actor, session, map, tookStairs()); // nothing to undo it by: not kept
    }

    private static UndoStash.StairsTaken tookStairs() {
        return new UndoStash.StairsTaken(UUID.randomUUID(), UUID.randomUUID(),
                new ObjectFrame(0, 0, 0, 1, 1), StairsWay.UP, UUID.randomUUID(),
                new ObjectFrame(700, 0, 0, 1, 1), true, new BoardPoint(0, 0), new BoardPoint(700, 0));
    }
}
