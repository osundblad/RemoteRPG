package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import se.eris.rrpg.remoterpg.service.GeneratorService;

public record GeneratorProjectRequest(@NotBlank @Size(max = GeneratorService.MAX_NAME_LENGTH) String name,
                                      @Size(max = GeneratorService.MAX_DESCRIPTION_LENGTH) String description,
                                      boolean isPublic) {
}
