package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignCreature;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.repository.CampaignCreatureRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.JsonColumn;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * The campaign's creature library: NPCs the GM keeps to add to maps again, each a sheet and the look of its tokens.
 * Only the GM sees it, so it is neither in the board snapshot nor in board events; the GM's pages read it when they
 * need it. Tokens made from a creature get copies of its sheet and look.
 */
@Service
@Transactional
public class CampaignCreatures {

    public static final int MAX_CREATURES = 200;
    public static final int MAX_NAME = 40;
    /** The most a creature's sheet may take as JSON; a bundled monster takes about 1 KB. */
    static final int MAX_SHEET_JSON = 64 * 1024;
    /** A name ending in a number, as the tokens made from a creature are numbered ("Orc 3"). */
    private static final Pattern NUMBERED = Pattern.compile(".*\\S\\s+\\d+");
    private static final SheetInput NO_SHEET = new SheetInput(null, null, null, null, null, null, null, null, null);

    private final CampaignCreatureRepository creatures;
    private final BoardAccess access;

    public CampaignCreatures(CampaignCreatureRepository creatures, BoardAccess access) {
        this.creatures = creatures;
        this.access = access;
    }

    /** The campaign's creatures, by name (GM). */
    @Transactional(readOnly = true)
    public List<CreatureDto> list(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        return list(sessionId);
    }

    /** The campaign's creatures, by name, for a campaign file. */
    @Transactional(readOnly = true)
    public List<CreatureDto> list(UUID sessionId) {
        return creatures.findBySessionId(sessionId).stream().map(CreatureDto::from).toList();
    }

    /**
     * Adds and changes the creatures saved, removes those removed, and returns the library (GM). Creatures neither
     * saved nor removed stay as they are; a removed one that is gone already is left at that.
     */
    public List<CreatureDto> update(ParticipantPrincipal actor, UUID sessionId, UpdateCreaturesRequest request) {
        Authorization.requireGm(actor, sessionId);
        if (request == null) {
            throw Errors.badRequest("The changes are required");
        }
        Map<UUID, CampaignCreature> library = new LinkedHashMap<>();
        for (CampaignCreature creature : creatures.findBySessionId(sessionId)) {
            library.put(creature.getId(), creature);
        }
        List<UUID> removed = request.removed() == null ? List.of() : request.removed();
        removed.forEach(library::remove);
        List<CampaignCreature> saved = new ArrayList<>();
        for (CreatureDto dto : request.saved() == null ? List.<CreatureDto>of() : request.saved()) {
            if (dto == null) {
                throw Errors.badRequest("Every creature needs a name");
            }
            CampaignCreature creature;
            if (dto.id() == null) {
                creature = new CampaignCreature(sessionId);
            } else {
                creature = library.get(dto.id());
                if (creature == null) {
                    throw Errors.badRequest("Unknown creature");
                }
            }
            set(sessionId, creature, dto);
            library.put(creature.getId(), creature);
            saved.add(creature);
        }
        requireUniqueNames(library.values());
        creatures.deleteAllById(removed);
        creatures.saveAll(saved);
        return list(sessionId);
    }

    /** Adds creatures to a new (imported) campaign, after checking them like an edit; their pictures are the copies. */
    public void addAll(UUID sessionId, List<CreatureDto> list) {
        List<CampaignCreature> added = new ArrayList<>();
        for (CreatureDto dto : list) {
            if (dto == null) {
                throw Errors.badRequest("Every creature needs a name");
            }
            CampaignCreature creature = new CampaignCreature(sessionId);
            set(sessionId, creature, dto);
            added.add(creature);
        }
        requireUniqueNames(added);
        creatures.saveAll(added);
    }

    /** Checks a creature as given and sets it on {@code creature}. */
    private void set(UUID sessionId, CampaignCreature creature, CreatureDto dto) {
        String name = ListNoun.CREATURE.checked(dto.name(), MAX_NAME, null);
        if (NUMBERED.matcher(name).matches()) {
            throw Errors.badRequest("A creature's name can't end in a number (" + name
                    + "): the PCs and NPCs made from it are numbered");
        }
        SheetInput sheet = dto.sheet() == null ? NO_SHEET : dto.sheet();
        SheetImporter.requireSize(sheet);
        if (JsonColumn.SHEET_INPUT.write(sheet).length() > MAX_SHEET_JSON) {
            throw Errors.badRequest("The sheet of " + name + " is too large for the creature library");
        }
        double size = BoardValidation.tokenSize(dto.size(), creature.getSize());
        BoardValidation.requireColor(dto.color());
        access.requireImageOrNone(sessionId, dto.imageId());
        creature.setName(name);
        creature.setSheet(sheet);
        creature.setSize(size);
        creature.setColor(dto.color());
        creature.setImageId(dto.imageId());
    }

    /** At most {@link #MAX_CREATURES}, no two with the same name (ignoring case). */
    private static void requireUniqueNames(Iterable<CampaignCreature> library) {
        Set<String> names = new HashSet<>();
        int count = 0;
        for (CampaignCreature creature : library) {
            ListNoun.CREATURE.checked(creature.getName(), MAX_NAME, names);
            count++;
        }
        if (count > MAX_CREATURES) {
            throw Errors.badRequest("The creature library can hold at most " + MAX_CREATURES + " creatures");
        }
    }
}
