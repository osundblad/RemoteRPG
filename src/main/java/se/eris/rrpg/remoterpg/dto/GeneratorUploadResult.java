package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * What an upload of table files did. {@code conflicts} are tables that exist already and were left as they are
 * (upload again with replace to overwrite them); {@code errors} name the files that could not be used and why.
 */
public record GeneratorUploadResult(List<String> added, List<String> replaced, List<String> conflicts,
                                    List<String> errors) {
}
