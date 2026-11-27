package se.eris.rrpg.remoterpg.web;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetExperienceRequest;
import se.eris.rrpg.remoterpg.dto.SheetGearRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.SetStatModifierRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

/**
 * The characters' sheets: reading them, uploading one, and what changes in play (HP, experience, stat modifiers, gear),
 * each change sent to those who may see the sheet.
 */
@RestController
@RequestMapping("/api")
public class SheetController {

    private final BoardEventPublisher publisher;
    private final CharacterSheets characterSheets;

    public SheetController(BoardEventPublisher publisher, CharacterSheets characterSheets) {
        this.publisher = publisher;
        this.characterSheets = characterSheets;
    }

    /** The sheets the viewer may see: the GM every one, a player those of the PCs they control. */
    @GetMapping("/sessions/{sessionId}/sheets")
    public List<CharacterSheetDto> sheets(@PathVariable UUID sessionId, Principal principal) {
        return characterSheets.visible(Principals.from(principal), sessionId);
    }

    /** The sheet of a token's character: the GM may see any, a player those of the PCs they control. */
    @GetMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet")
    public CharacterSheetDto sheet(@PathVariable UUID sessionId, @PathVariable UUID tokenId, Principal principal) {
        return characterSheets.get(Principals.from(principal), sessionId, tokenId);
    }

    /** Replaces the sheet of a token's character with the one from a sheet file; returns it as stored. */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet")
    public CharacterSheetDto uploadSheet(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                         @RequestBody SheetInput request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.replace(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /** Sets the current HP of a token's character at a hit location, or its Total HP; returns the sheet. */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/hp")
    public CharacterSheetDto setCurrentHp(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                          @RequestBody SetCurrentHpRequest request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.setCurrentHp(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /**
     * Sets the experience a token's character has collected in one of its skills; returns the sheet. The GM's changes
     * are held until granted.
     */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/experience")
    public CharacterSheetDto setExperience(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                           @RequestBody SetExperienceRequest request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.setExperience(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /** Sets the temporary modifier of one of a token's character's stats; returns the sheet. */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/stat-modifier")
    public CharacterSheetDto setStatModifier(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                             @RequestBody SetStatModifierRequest request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.setStatModifier(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /** Puts a copy of the campaign's gear on a token's character's sheet, or turns its gear on or off. */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/gear")
    public CharacterSheetDto setGear(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                     @RequestBody SheetGearRequest request, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        CharacterSheets.Change change = characterSheets.setGear(actor, sessionId, tokenId, request);
        publisher.publishSheet(change);
        return change.sheetFor(actor);
    }

    /** GM: grants the experience held in the skills of every character in the campaign; returns how many had some. */
    @PostMapping("/sessions/{sessionId}/experience/grant")
    public int grantAllHeldExperience(@PathVariable UUID sessionId, Principal principal) {
        List<CharacterSheets.Change> changes =
                characterSheets.grantAllHeldExperience(Principals.from(principal), sessionId);
        changes.forEach(publisher::publishSheet);
        return changes.size();
    }
}
