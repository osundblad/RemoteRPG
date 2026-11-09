package se.eris.rrpg.remoterpg.generator.engine;

public record Parameter(String parameter) {

    public static Parameter of(String parameter) {
        return new Parameter(parameter);
    }
}
