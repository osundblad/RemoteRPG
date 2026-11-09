package se.eris.rrpg.remoterpg.generator.engine;

import java.util.List;

public record RollResult(String string, Attributes attributes) {

    public static RollResult of(String string) {
        return new RollResult(string, Attributes.empty());
    }

    public List<String> getAttribute(String attribute) {
        return attributes.get(attribute);
    }

    public RollResult merge(Attributes attributes) {
        return new RollResult(string, this.attributes.merge(attributes));
    }
}
