package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignSkillsRequest;
import se.eris.rrpg.remoterpg.repository.CampaignSkillRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The campaign's list of skills, with named groups between them, that every sheet file lists (a group as a comment
 * above its skills). Sheets keep their skill values by name, so the list is only what they are offered: taking a
 * skill off it leaves the sheets alone, while renaming one renames it on every sheet that has it. With it goes whether
 * PCs/NPCs collect experience in their skills. A renamed group keeps its place in the sheet layout.
 */
@Service
@Transactional
public class CampaignSkills {

    /** At most this many skills, and this many entries with the groups. */
    public static final int MAX_SKILLS = SheetImporter.MAX_SKILLS;
    public static final int MAX_ENTRIES = 150;
    public static final int MAX_NAME = SheetImporter.MAX_SKILL_NAME;

    /**
     * The saved list for everybody, the sheets a rename changed (for the GM and the players controlling them), and the
     * sheet layout when a renamed group was placed in it (else null).
     */
    public record Update(BoardEvent event, List<CharacterSheets.Change> sheets, BoardEvent layout) {
    }

    private final CampaignSkillRepository skills;
    private final CharacterSheets characterSheets;
    private final GameSessionRepository sessions;
    private final SheetLayouts sheetLayouts;

    public CampaignSkills(CampaignSkillRepository skills, CharacterSheets characterSheets,
                          GameSessionRepository sessions, SheetLayouts sheetLayouts) {
        this.sheetLayouts = sheetLayouts;
        this.skills = skills;
        this.characterSheets = characterSheets;
        this.sessions = sessions;
    }

    @Transactional(readOnly = true)
    public List<CampaignSkillDto> list(UUID sessionId) {
        return skills.findBySessionIdOrderBySortOrder(sessionId).stream().map(CampaignSkillDto::from).toList();
    }

    /** Adds the list to a new (e.g. imported) campaign, after checking it like an edit. */
    public void addAll(UUID sessionId, List<CampaignSkillDto> list) {
        validate(list);
        for (int i = 0; i < list.size(); i++) {
            CampaignSkillDto s = list.get(i);
            skills.save(new CampaignSkill(sessionId, s.name().trim(), s.group(), i));
        }
    }

    /** Replaces the campaign's list (GM), and whether experience is tracked; a skill renamed is renamed on every sheet. */
    public Update update(ParticipantPrincipal actor, UUID sessionId, UpdateCampaignSkillsRequest request) {
        Authorization.requireGm(actor, sessionId);
        if (request == null || request.skills() == null) {
            throw Errors.badRequest("Skills are required");
        }
        List<CampaignSkillDto> list = request.skills();
        validate(list);
        Map<UUID, CampaignSkill> existing = skills.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(CampaignSkill::getId, Function.identity()));
        Set<UUID> kept = new HashSet<>();
        List<CampaignSkill> saved = new ArrayList<>();
        Map<String, String> renamed = new LinkedHashMap<>();
        Map<String, String> renamedGroups = new LinkedHashMap<>();
        for (int i = 0; i < list.size(); i++) {
            CampaignSkillDto s = list.get(i);
            String name = s.name().trim();
            CampaignSkill skill;
            if (s.id() == null) {
                skill = new CampaignSkill(sessionId, name, s.group(), i);
            } else {
                skill = existing.get(s.id());
                if (skill == null || !kept.add(s.id())) {
                    throw Errors.badRequest("Unknown skill");
                }
                if (!skill.isGroup() && !s.group() && !skill.getName().equals(name)) {
                    renamed.put(skill.getName(), name);
                }
                if (skill.isGroup() && s.group() && !skill.getName().equals(name)) {
                    renamedGroups.put(skill.getName(), name);
                }
                skill.setName(name);
                skill.setGroup(s.group());
                skill.setSortOrder(i);
            }
            saved.add(skill);
        }
        Set<UUID> removed = new HashSet<>(existing.keySet());
        removed.removeAll(kept);
        skills.deleteAllById(removed);
        skills.flush();
        skills.saveAll(saved);
        List<CharacterSheets.Change> changes = characterSheets.renameSkills(sessionId, renamed);
        GameSession session = sessions.findForUpdate(sessionId).orElseThrow(() -> Errors.notFound("Session not found"));
        if (request.trackExperience() != null) {
            session.setRules(session.getRules().withTrackExperience(request.trackExperience()));
        }
        return new Update(BoardEvent.skillsChanged(saved.stream().map(CampaignSkillDto::from).toList(),
                session.getRules().trackExperience()), changes, sheetLayouts.renameGroups(sessionId, renamedGroups));
    }

    private static void validate(List<CampaignSkillDto> list) {
        if (list.size() > MAX_ENTRIES) {
            throw Errors.badRequest("A campaign's list of skills can have at most " + MAX_ENTRIES + " entries");
        }
        Set<String> names = new HashSet<>();
        for (CampaignSkillDto s : list) {
            if (s == null || s.name() == null || s.name().isBlank()) {
                throw Errors.badRequest("Every skill and group needs a name");
            }
            String name = s.name().trim();
            if (name.length() > MAX_NAME) {
                throw Errors.badRequest("Skill and group names can be at most " + MAX_NAME + " characters");
            }
            if (!s.group() && !names.add(name.toLowerCase(Locale.ROOT))) {
                throw Errors.badRequest("There are two skills called " + name);
            }
        }
        if (names.size() > MAX_SKILLS) {
            throw Errors.badRequest("A campaign can have at most " + MAX_SKILLS + " skills");
        }
    }
}
