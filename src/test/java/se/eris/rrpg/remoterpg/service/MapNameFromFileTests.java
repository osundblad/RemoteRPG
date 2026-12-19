package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/** The name a map made of a file gets: the file's name, as people see it, or none (the next "Map n"). */
class MapNameFromFileTests {

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "NULL", value = {
            "Cave.dd2vtt|Cave",
            "maps/Cave \u200B.dd2vtt|Cave",
            "Cave\u202Etvdd\u202C.dd2vtt|Cavetvdd",
            "'   .dd2vtt'|NULL",
            "\u200B\u3164.dd2vtt|NULL",
            "NULL|NULL"})
    void aMapIsNamedAfterItsFile_orNotAtAllWhenNothingOfItShows(String file, String name) {
        assertThat(VttImportService.mapName(file)).isEqualTo(name);
    }
}
