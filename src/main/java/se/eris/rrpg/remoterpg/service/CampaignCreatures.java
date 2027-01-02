package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignCreature;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.CreatureSource;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.repository.CampaignCreatureRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * The campaign's creature library: NPCs the GM keeps to add to maps again, each a form text that every NPC added from it
 * fills in anew (see {@link CampaignTables#rollForms}), and the look of its tokens. Only the GM sees it, so it is
 * neither in the board snapshot nor in board events; the GM's pages read it when they need it. Tokens made from a
 * creature get what its form filled in and copies of its look.
 */
@Service
@Transactional
public class CampaignCreatures {

    public static final int MAX_CREATURES = 200;
    public static final int MAX_NAME = 40;
    /** The longest form text a creature may have; a bundled monster's takes about 1200 characters. */
    public static final int MAX_FORM_LENGTH = 20_000;
    /** The longest form name, as the table projects keep them. */
    public static final int MAX_SOURCE_FORM = 100;
    /** A name ending in a number, as the tokens made from a creature are numbered ("Orc 3"). */
    private static final Pattern NUMBERED = Pattern.compile(".*\\S\\s+\\d+");

    private final CampaignCreatureRepository creatures;
    private final BoardAccess access;
    private final HitLocations hitLocations;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public CampaignCreatures(CampaignCreatureRepository creatures, BoardAccess access, HitLocations hitLocations,
                             Limits limits) {
        this.limits = limits;
        this.creatures = creatures;
        this.access = access;
        this.hitLocations = hitLocations;
    }

    /**
     * What {@link #update} did: the library as stored, and, when the save added hit location tables to the campaign,
     * the event of its hit point settings as stored (else null).
     */
    public record Saved(List<CreatureDto> library, BoardEvent hitPoints) {
    }

    /** The campaign's creatures, by name (GM). */
    @Transactional(readOnly = true)
    public List<CreatureDto> list(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        return list(sessionId);
    }

    /** The campaign's creatures, by name, for a campaign file. */
    @Transactional(readOnly = true)
    public @NonNull List<CreatureDto> list(UUID sessionId) {
        return creatures.findBySessionId(sessionId).stream().map(CreatureDto::from).toList();
    }

    /**
     * Adds and changes the creatures saved, removes those removed, and returns the library (GM). Creatures neither
     * saved nor removed stay as they are; a removed one that the campaign does not have, or no longer has, is left at
     * that. A creature's form is not checked beyond its length: one that cannot be filled in is saved all the same, and
     * rolling it says what is wrong. The hit location tables the request brings are added first, those whose names the
     * campaign lacks (see {@link HitLocations#addTables}), in the same transaction: an invalid one refuses the whole
     * save, as does an invalid creature the tables.
     */
    public @NonNull Saved update(ParticipantPrincipal actor, UUID sessionId, UpdateCreaturesRequest request) {
        Authorization.requireGm(actor, sessionId);
        if (request == null) {
            throw Errors.badRequest("The changes are required");
        }
        BoardEvent hitPoints = request.hitLocationTables() == null ? null
                : hitLocations.addTables(actor, sessionId, request.hitLocationTables()).event();
        Map<UUID, CampaignCreature> library = new LinkedHashMap<>();
        for (CampaignCreature creature : creatures.findBySessionId(sessionId)) {
            library.put(creature.getId(), creature);
        }
        int present = library.size();
        // The campaign's own only: an id the request names may be that of another campaign's creature
        List<CampaignCreature> removed = (request.removed() == null ? List.<UUID>of() : request.removed()).stream()
                .map(library::remove).filter(Objects::nonNull).toList();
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
            String name = creature.getName();
            String form = creature.getForm();
            String description = creature.getDescription();
            set(sessionId, creature, dto);
            limits.requireLength(Limit.CREATURE_NAME_LENGTH, "Creature names", creature.getName(), name);
            limits.requireLength(Limit.CREATURE_FORM_LENGTH, "The form of " + creature.getName(), creature.getForm(),
                    form);
            if (creature.getDescription() != null) {
                limits.requireLength(Limit.DESCRIPTION_LENGTH, "The description of " + creature.getName(),
                        creature.getDescription(), description);
            }
            library.put(creature.getId(), creature);
            saved.add(creature);
        }
        limits.requireRoom(Limit.CREATURES_PER_CAMPAIGN, present, library.size() - present);
        requireUniqueNames(library.values());
        creatures.deleteAll(removed);
        creatures.saveAll(saved);
        return new Saved(list(sessionId), hitPoints);
    }

    /**
     * Adds creatures to a new (imported) campaign, after checking them like an edit; their pictures are the copies. The
     * new campaign links to no table project (a campaign file leaves the links out), so a form that rolls tables fails
     * to roll until the GM links them.
     */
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
        if (dto.form() == null) {
            throw Errors.badRequest("The form of " + name + " is missing");
        }
        if (dto.form().length() > MAX_FORM_LENGTH) {
            throw Errors.badRequest("The form of %s is longer than %d characters".formatted(name, MAX_FORM_LENGTH));
        }
        String description = description(name, dto.description());
        CreatureSource source = source(name, dto.source());
        double size = BoardValidation.tokenSize(dto.size(), creature.getSize());
        BoardValidation.requireColor(dto.color());
        access.requireImageOrNone(sessionId, dto.imageId());
        creature.setName(name);
        creature.setForm(dto.form());
        creature.setDescription(description);
        creature.setSize(size);
        creature.setColor(dto.color());
        creature.setImageId(dto.imageId());
        creature.setSource(source);
    }

    /**
     * The description of the creature called {@code name} as given, stripped as a token's is; null when it is null or
     * blank, as each NPC then has the one its form gives.
     */
    private static @Nullable String description(String name, @Nullable String description) {
        if (description == null || description.isBlank()) {
            return null;
        }
        String stripped = description.strip();
        if (stripped.length() > BoardValidation.MAX_DESCRIPTION) {
            throw Errors.badRequest("The description of %s is longer than %d characters"
                    .formatted(name, BoardValidation.MAX_DESCRIPTION));
        }
        return stripped;
    }

    /**
     * Where the creature called {@code name} was copied from, as given, its form name stripped: it needs both the
     * project and a form name a table project may have. Null for none.
     */
    private static @Nullable CreatureSource source(String name, @Nullable CreatureSource source) {
        if (source == null) {
            return null;
        }
        String form = source.name() == null ? "" : source.name().strip();
        if (source.projectId() == null || form.isEmpty()) {
            throw Errors.badRequest("Where " + name + " was copied from needs both the table project and the form");
        }
        if (form.length() > MAX_SOURCE_FORM) {
            throw Errors.badRequest("A form name has at most %d characters".formatted(MAX_SOURCE_FORM));
        }
        return new CreatureSource(source.projectId(), form);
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
            throw Errors.badRequest("A campaign can hold at most " + MAX_CREATURES + " creatures");
        }
    }
}
