package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Creates or saves a form; saving under another name renames it. A name without an extension gets {@code .txt}. */
public record GeneratorFormRequest(@NotBlank @Size(max = 100) String name, String content) {
}
