package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;

import java.util.List;
import java.util.UUID;

/**
 * A table project the campaign links to, as its GMs see it whoever owns it: its {@code name}, the names of its {@code
 * tables} and its {@code forms} with their text, each by name, and how many bytes its tables count as for the limit on
 * those of a campaign's projects together. A project that is gone has a null name and neither tables nor forms.
 */
public record CampaignTablesProjectDto(UUID id, String name, List<String> tables, List<Form> forms, long tableBytes) {

    /** The project as listed once it is gone. */
    public static @NonNull CampaignTablesProjectDto gone(UUID id) {
        return new CampaignTablesProjectDto(id, null, List.of(), List.of(), 0);
    }

    /** A form: its stored {@code name}, with its extension, and its {@code content} as written. */
    public record Form(String name, String content) {
    }
}
