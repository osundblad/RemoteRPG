package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.util.List;

/**
 * A rest the GM gives the PCs, which brings their resources back: "Rest", or "Short rest" and "Long rest", or "New
 * session" for a meta-currency. The campaign's rests are in order, and a rest also does what the ones before it do.
 *
 * @param name  what the Rest button calls it
 * @param heals it also heals the PCs fully (default false)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record Rest(String name, Boolean heals) {

    /** The rests of a campaign that has said nothing about them: one, "Rest". */
    public static final List<Rest> DEFAULT = List.of(new Rest("Rest", false));

    public Rest {
        name = name == null ? "" : name.strip();
        heals = Boolean.TRUE.equals(heals);
    }
}
