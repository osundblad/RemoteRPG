package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.TravelEncounter;
import se.eris.rrpg.remoterpg.dto.EncounterDto;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.IntSupplier;

/**
 * What the party meets on its way over a travel map: rolled for the whole route before anybody moves, so that the GM
 * alone knows of it and decides, and the players see one journey that ends where it ends. Rolling changes nothing.
 */
@Service
public class TravelEncounters {

    /** How many are rolled for one route at most: the GM is asked about each, and stops at one of the first. */
    static final int MAX_MET = 10;
    /** The most characters told of one; a table may say much more. */
    static final int MAX_LENGTH = 500;

    private final TravelMaps travelMaps;
    private final CampaignTables tables;
    /** A roll from 1 to 100. */
    private final IntSupplier d100;

    @Autowired
    public TravelEncounters(TravelMaps travelMaps, CampaignTables tables) {
        this(travelMaps, tables, () -> ThreadLocalRandom.current().nextInt(1, 101));
    }

    TravelEncounters(TravelMaps travelMaps, CampaignTables tables, IntSupplier d100) {
        this.travelMaps = travelMaps;
        this.tables = tables;
        this.d100 = d100;
    }

    /**
     * Rolls once for each hex of the route (GM), and on the tables of what is met, the first {@value #MAX_MET} of them;
     * where a table says nothing there is nothing. Once the time for it is up, no more are rolled. No transaction is held while the tables are rolled.
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 for a route that cannot be gone; 409 on a map
     *                                                                hidden from the players
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public @NonNull List<EncounterDto> roll(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                            TravelCommand route) {
        List<@Nullable TravelEncounter> hexes = travelMaps.encountersOn(actor, sessionId, mapId, route);
        RollBudget.Output output = new RollBudget.Output(); // one for the whole route, which bounds the request
        Map<UUID, List<Table>> read = new HashMap<>();
        List<EncounterDto> met = new ArrayList<>();
        for (int i = 0; i < hexes.size() && met.size() < MAX_MET && !output.exhausted(); i++) {
            TravelEncounter encounter = hexes.get(i);
            if (encounter == null || d100.getAsInt() > encounter.percent()) {
                continue;
            }
            EncounterDto found = rolled(actor, sessionId, encounter, i + 1, output, read);
            if (found != null) {
                met.add(found);
            }
        }
        return met;
    }

    /** What is met after {@code hexes} hexes; null when the table says nothing. */
    private @Nullable EncounterDto rolled(ParticipantPrincipal actor, UUID sessionId, TravelEncounter encounter,
                                          int hexes, RollBudget.Output output, Map<UUID, List<Table>> read) {
        if (encounter.projectId() == null || encounter.table() == null) {
            return new EncounterDto(hexes, null, null);
        }
        try {
            String what = tables.rollTable(actor, sessionId, encounter.projectId(), encounter.table(), output, read)
                    .strip();
            return what.isEmpty() ? null : new EncounterDto(hexes, shortened(what), null);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return new EncounterDto(hexes, null, shortened("The table " + encounter.table() + " could not be rolled: "
                    + e.getMessage()));
        }
    }

    private static String shortened(String text) {
        if (text.length() <= MAX_LENGTH) {
            return text;
        }
        // Not between the two halves of a character outside the basic plane.
        int end = Character.isHighSurrogate(text.charAt(MAX_LENGTH - 2)) ? MAX_LENGTH - 2 : MAX_LENGTH - 1;
        return text.substring(0, end) + "…";
    }

    /** What was rolled, as the GMs read it in the Dice log. */
    public static @NonNull String line(List<EncounterDto> met, int of) {
        List<String> each = met.stream().map(one -> "after " + one.hexes() + " of " + of + " hexes: "
                + (one.what() != null ? one.what() : one.problem() != null ? one.problem() : "something")).toList();
        return "Encounters rolled, " + String.join("; ", each);
    }
}
