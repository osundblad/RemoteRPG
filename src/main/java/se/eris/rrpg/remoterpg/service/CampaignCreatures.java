package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignCreature;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.CreatureForm;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.repository.CampaignCreatureRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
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
 * The campaign's creature library: NPCs the GM keeps to add to maps again, each a sheet (or a form of a table project
 * the campaign links to, filled in anew for each NPC) and the look of its tokens. Only the GM sees it, so it is neither
 * in the board snapshot nor in board events; the GM's pages read it when they need it. Tokens made from a creature get
 * copies of its sheet and look.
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
    /** The longest form name, as the table projects keep them. */
    private static final int MAX_FORM_NAME = 100;

    private final CampaignCreatureRepository creatures;
    private final GameSessionRepository sessions;
    private final BoardAccess access;

    public CampaignCreatures(CampaignCreatureRepository creatures, GameSessionRepository sessions,
                             BoardAccess access) {
        this.creatures = creatures;
        this.sessions = sessions;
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
     * saved nor removed stay as they are; a removed one that is gone already is left at that. A creature saved with a
     * form must name a table project the campaign links to; whether the project has the form is not asked, as it may
     * change any time (rolling it says).
     */
    public List<CreatureDto> update(ParticipantPrincipal actor, UUID sessionId, UpdateCreaturesRequest request) {
        Authorization.requireGm(actor, sessionId);
        if (request == null) {
            throw Errors.badRequest("The changes are required");
        }
        List<UUID> linked = sessions.require(sessionId).getRules().tablesProjectIds();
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
            set(sessionId, creature, dto, linked);
            library.put(creature.getId(), creature);
            saved.add(creature);
        }
        requireUniqueNames(library.values());
        creatures.deleteAllById(removed);
        creatures.saveAll(saved);
        return list(sessionId);
    }

    /**
     * Adds creatures to a new (imported) campaign, after checking them like an edit; their pictures are the copies. A
     * creature's form keeps its table project, which the new campaign does not link to (a campaign file leaves the
     * links out): the GM links it, or picks another, to roll the form again.
     */
    public void addAll(UUID sessionId, List<CreatureDto> list) {
        List<CampaignCreature> added = new ArrayList<>();
        for (CreatureDto dto : list) {
            if (dto == null) {
                throw Errors.badRequest("Every creature needs a name");
            }
            CampaignCreature creature = new CampaignCreature(sessionId);
            set(sessionId, creature, dto, null);
            added.add(creature);
        }
        requireUniqueNames(added);
        creatures.saveAll(added);
    }

    /**
     * Checks a creature as given and sets it on {@code creature}.
     *
     * @param linked the table projects the campaign links to, one of which a form must be of; null: any project
     */
    private void set(UUID sessionId, CampaignCreature creature, CreatureDto dto, List<UUID> linked) {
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
        CreatureForm form = form(name, dto.form(), linked);
        creature.setName(name);
        creature.setSheet(sheet);
        creature.setSize(size);
        creature.setColor(dto.color());
        creature.setImageId(dto.imageId());
        creature.setForm(form);
    }

    /**
     * The form of the creature called {@code name} as given, its name stripped: it needs a project, one of
     * {@code linked} unless that is null, and a name a form may have. Null for none.
     */
    private static CreatureForm form(String name, CreatureForm form, List<UUID> linked) {
        if (form == null) {
            return null;
        }
        if (form.projectId() == null) {
            throw Errors.badRequest("The form of " + name + " needs its table project");
        }
        String formName = form.name() == null ? "" : form.name().strip();
        if (formName.isEmpty()) {
            throw Errors.badRequest("The form of " + name + " needs a name");
        }
        if (formName.length() > MAX_FORM_NAME) {
            throw Errors.badRequest("A form name has at most %d characters".formatted(MAX_FORM_NAME));
        }
        if (linked != null && !linked.contains(form.projectId())) {
            throw Errors.badRequest("Link the table project of the form of " + name + " to the campaign first");
        }
        return new CreatureForm(form.projectId(), formName);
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
