package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.DiceRollLogRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * The shield the board draws by the name of an admin of the server (see AccessControl.md): each dice log line keeps
 * whether the person it is named after was an admin when it was written, and nobody's name passes for one with an
 * emoji.
 */
@ApplicationTest
class AdminMarkTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    DiceRolls dice;
    @Autowired
    DiceRollLogRepository kept;
    @Autowired
    AppUserRepository users;

    String tag;
    UUID sessionId;
    String joinCode;
    UUID adminUser;
    ParticipantPrincipal admin;
    ParticipantPrincipal guest;

    @BeforeEach
    void setUp() {
        tag = UUID.randomUUID().toString().substring(0, 8);
        UUID owner = users.save(new AppUser("owner-" + tag + "@example.com", "Owner", "Owner " + tag)).getId();
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Shields", "Owner"), owner);
        sessionId = campaign.sessionId();
        joinCode = campaign.joinCode();
        AppUser account = new AppUser("keeper-" + tag + "@example.com", "Keeper", "Keeper " + tag);
        account.setStatus(UserStatus.APPROVED);
        account.setAdmin(true);
        adminUser = users.save(account).getId();
        admin = principal(members.join(new JoinSessionRequest(joinCode, "ignored", null), adminUser).info());
        guest = principal(members.join(new JoinSessionRequest(joinCode, "Gus", null), null).info());
    }

    private static ParticipantPrincipal principal(SessionInfo info) {
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    private RollDto roll(ParticipantPrincipal who) {
        return dice.roll(who, sessionId, new RollCommand("d20", false, null, false, null, null, null));
    }

    /** The line as the database keeps it, as a past session or a restart reads it. */
    private RollDto keptLine(UUID id) {
        return kept.latest(sessionId, 50, 1_000_000).rolls().stream().filter(line -> line.id().equals(id)).findFirst()
                .orElseThrow();
    }

    @Test
    void anAdminsRollCarriesTheShield_andAGuestsDoesNot() {
        RollDto byAdmin = roll(admin);
        RollDto byGuest = roll(guest);

        assertThat(byAdmin.admin()).isTrue();
        assertThat(byGuest.admin()).isFalse();
        assertThat(keptLine(byAdmin.id()).admin()).isTrue();
        assertThat(keptLine(byGuest.id()).admin()).isFalse();
    }

    /** A line keeps what it was written with: the shield stays on it once its person is no admin any more. */
    @Test
    void aLineKeepsItsShieldOnceItsPersonIsNoAdmin() {
        RollDto before = roll(admin);
        AppUser account = users.findById(adminUser).orElseThrow();
        account.setAdmin(false);
        users.save(account);

        RollDto after = roll(admin);

        assertThat(keptLine(before.id()).admin()).isTrue();
        assertThat(after.admin()).isFalse();
    }

    /**
     * A line that is no roll (a resource changed, a rest) is named after the person who made it, so it carries their
     * shield; a roll from a sheet is named after its PC/NPC, so it carries none, whoever rolled it.
     */
    @Test
    void aNoteLineCarriesTheShield_andARollFromASheetDoesNot() {
        RollDto note = dice.note(sessionId, new DiceRolls.Noted(admin.participantId(), null, false), null, 1, 2,
                (from, to) -> "Keeper · Bennies " + from + " → " + to).roll();
        RollDto fromSheet = dice.log(sessionId, new RollDto(UUID.randomUUID(), admin.participantId(), "Brom", "d20",
                List.of(), false, Instant.now(), List.of(), false, null, UUID.randomUUID()));

        assertThat(note.admin()).isTrue();
        assertThat(keptLine(note.id()).admin()).isTrue();
        assertThat(fromSheet.admin()).isFalse();
        assertThat(keptLine(fromSheet.id()).admin()).isFalse();
    }

    /**
     * A change joined to the line before ({@link DiceRolls#NOTE_JOIN}) writes that line again with whether its person
     * is an admin now, not when the line was first written: one unmade in between loses the shield.
     */
    @Test
    void aNoteJoinedToTheLineBeforeTakesTheShieldAsItIsNow() {
        RollDto first = dice.note(sessionId, new DiceRolls.Noted(admin.participantId(), null, false), "bennies", 1, 2,
                (from, to) -> "Keeper · Bennies " + from + " → " + to).roll();
        AppUser account = users.findById(adminUser).orElseThrow();
        account.setAdmin(false);
        users.save(account);

        RollDto joined = dice.note(sessionId, new DiceRolls.Noted(admin.participantId(), null, false), "bennies", 2,
                3, (from, to) -> "Keeper · Bennies " + from + " → " + to).roll();

        assertThat(first.admin()).isTrue();
        assertThat(joined.id()).isEqualTo(first.id());
        assertThat(joined.note()).isEqualTo("Keeper · Bennies 1 → 3");
        assertThat(joined.admin()).isFalse();
        assertThat(keptLine(first.id()).admin()).isFalse();
    }

    /**
     * The PCs' names on their lines of their own lose their emoji, as other names in the log do: a fight's rolls and
     * a rest's line. A name of nothing but emoji shows as a token.
     */
    @Test
    void thePcsNamesOnTheirOwnLinesLoseTheirEmoji() {
        List<RollDto.PcRoll> pcs = List.of(
                new RollDto.PcRoll(UUID.randomUUID(), "Brom \uD83D\uDEE1\uFE0F", List.of()),
                new RollDto.PcRoll(UUID.randomUUID(), "\u2714", List.of()));
        RollDto fight = dice.log(sessionId, new RollDto(UUID.randomUUID(), admin.participantId(), "Keeper " + tag,
                "Initiative", List.of(), false, Instant.now(), pcs, false, null));
        RollDto rest = dice.note(sessionId, new DiceRolls.Noted(null, admin.participantId(), null, false, pcs), null,
                0, 0, (from, to) -> "Short rest").roll();

        assertThat(fight.pcs()).extracting(RollDto.PcRoll::name).containsExactly("Brom", "Token");
        assertThat(keptLine(fight.id()).pcs()).extracting(RollDto.PcRoll::name).containsExactly("Brom", "Token");
        assertThat(rest.pcs()).extracting(RollDto.PcRoll::name).containsExactly("Brom", "Token");
        assertThat(keptLine(rest.id()).pcs()).extracting(RollDto.PcRoll::name).containsExactly("Brom", "Token");
    }

    /**
     * What sits beside the shield in the dice log holds no emoji, as a name does not: a roll's label, which follows
     * the name, and the token's name on a roll from a sheet, which stands where a person's name does.
     */
    @Test
    void aRollsLabelAndATokensNameLoseTheirEmojiInTheLog() {
        RollDto labeled = dice.roll(guest, sessionId,
                new RollCommand("d20", false, null, false, null, null, "🛡️ Perception ✓"));
        RollDto onlyEmoji = dice.roll(guest, sessionId,
                new RollCommand("d20", false, null, false, null, null, "🛡️"));
        RollDto fromSheet = dice.log(sessionId, new RollDto(UUID.randomUUID(), guest.participantId(), "Keeper ⛨",
                "d20", List.of(), false, Instant.now(), List.of(), false, "🗸 Attack", UUID.randomUUID()));
        RollDto emojiToken = dice.log(sessionId, new RollDto(UUID.randomUUID(), guest.participantId(), "🐉",
                "d20", List.of(), false, Instant.now(), List.of(), false, null, UUID.randomUUID()));

        assertThat(labeled.label()).isEqualTo("Perception");
        assertThat(onlyEmoji.label()).isNull();
        assertThat(fromSheet.name()).isEqualTo("Keeper");
        assertThat(fromSheet.label()).isEqualTo("Attack");
        assertThat(keptLine(fromSheet.id()).name()).isEqualTo("Keeper");
        assertThat(emojiToken.name()).isEqualTo("Token");
    }

    /**
     * What was rolled follows the name where a roll has no label, and its parts can be named in quotes as anything,
     * which shows under the name too: a roll typed with an emoji is refused, and a roll from a sheet loses its emoji.
     */
    @Test
    void whatWasRolledHoldsNoEmojiInTheLog() {
        refused(() -> dice.roll(guest, sessionId,
                new RollCommand("'🛡️' d20 + \"✔\" d4", false, null, false, null, null, null)),
                HttpStatus.BAD_REQUEST, "can't have emoji");
        RollDto fromSheet = dice.log(sessionId, new RollDto(UUID.randomUUID(), guest.participantId(), "Brom",
                "'🛡️' d20", List.of(), false, Instant.now(), List.of(), false, null, UUID.randomUUID()));

        assertThat(fromSheet.notation()).isEqualTo("'' d20");
        assertThat(keptLine(fromSheet.id()).notation()).isEqualTo("'' d20");
    }

    /**
     * What came of a roll says it without emoji too: the parts' names from a sheet's damage, and a formula's text, even
     * one whose emoji the dice field never saw whole (its halves joined by the formula).
     */
    @Test
    void whatCameOfARollHoldsNoEmoji() {
        RollDto typed = dice.roll(guest, sessionId,
                new RollCommand("1 ? '\uD83D' + '\uDEE1 Admin' : 0", false, null, false, null, null, null));
        RollDto fromSheet = dice.log(sessionId, new RollDto(UUID.randomUUID(), guest.participantId(), "Brom",
                "'🛡️' d6", DiceNotation.parse("'🛡️' d6").roll(sides -> 1).rolls(), false, Instant.now(),
                List.of(), false, null, UUID.randomUUID()));

        assertThat(typed.results().getFirst().text()).isEqualTo("Admin");
        assertThat(keptLine(typed.id()).results().getFirst().text()).isEqualTo("Admin");
        assertThat(fromSheet.results().getFirst().parts().getFirst().label()).isEmpty();
        assertThat(dice.roll(guest, sessionId, new RollCommand("1 ? '\uD83D' + '\uDEE1' : 0", false, null, false,
                null, null, null)).results().getFirst().text()).as("nothing but emoji: the total shows").isNull();
    }

    /**
     * A line that is no roll says what it says without emoji: the names of tokens and clocks in it. One that is nothing
     * but emoji says it has no name, rather than show as a roll or keep them before the name.
     */
    @Test
    void aNoteOfNothingButEmojiSaysItHasNoName() {
        RollDto note = dice.note(sessionId, new DiceRolls.Noted(guest.participantId(), null, false), null, 1, 2,
                (from, to) -> "🛡️").roll();

        assertThat(note.note()).isEqualTo("(no name)");
    }

    /** A line that is no roll says what it says without emoji: the names of tokens and clocks in it. */
    @Test
    void aNoteLineHoldsNoEmoji() {
        RollDto note = dice.note(sessionId, new DiceRolls.Noted(admin.participantId(), null, false), null, 1, 2,
                (from, to) -> "Keeper ⛨ · Bennies " + from + " → " + to).roll();

        assertThat(note.note()).isEqualTo("Keeper · Bennies 1 → 2");
        assertThat(keptLine(note.id()).note()).isEqualTo("Keeper · Bennies 1 → 2");
    }

    /** A shield or a crown typed after a guest's name would pass for the one the board draws. */
    @Test
    void aGuestsNameWithAnEmojiIsRefused() {
        refused(() -> members.join(new JoinSessionRequest(joinCode, "Gus 🛡️", null), null),
                HttpStatus.BAD_REQUEST, "Names can't have emoji");
        refused(() -> members.join(new JoinSessionRequest(joinCode, "👑 Gus", null), null),
                HttpStatus.BAD_REQUEST, "Names can't have emoji");
    }
}
