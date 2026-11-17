package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * What an upload of table files did. {@code conflicts} are tables that exist already and were left as they are
 * (upload again with replace to overwrite them); {@code errors} name the files that could not be used and why.
 * {@code undecided} are .json/.json5 files that may be a table or a form: when there are any, nothing was saved, and
 * the upload is to be sent again saying which each of them is. {@code toFix} are the tables added (or replaced) as
 * uploaded although they cannot be used yet, each with why, to be fixed in the Raw tab.
 */
public record GeneratorUploadResult(List<String> added, List<String> replaced, List<String> conflicts,
                                    List<String> errors, List<Undecided> undecided, List<String> toFix) {

    /** A file that may be a table or a form, and why it is not clearly a table. */
    public record Undecided(String file, String reason) {
    }
}
