package se.eris.rrpg.remoterpg.fog;

import se.eris.rrpg.remoterpg.dto.GlowDto;

import java.util.ArrayList;
import java.util.Base64;
import java.util.BitSet;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Reads the cells sent of a light, as the browser does. */
public final class PatchRuns {

    private PatchRuns() {
    }

    /** The cells a light falls on, by the one of the two that is sent. */
    public static BitSet cellsOf(GlowDto glow) {
        assertThat(glow.cells() == null).isNotEqualTo(glow.runs() == null);
        return glow.runs() != null ? cellsOf(glow.runs()) : BitSet.valueOf(Base64.getDecoder().decode(glow.cells()));
    }

    /** The cells that {@link FogGrid.Patch#toRuns} tells of. */
    public static BitSet cellsOf(String runs) {
        List<Integer> lengths = new ArrayList<>(List.of(0, 0));
        int written = 0;
        int shift = 0;
        for (byte part : Base64.getDecoder().decode(runs)) {
            written |= (part & 0x7f) << shift;
            shift += 7;
            if (part >= 0) {
                int longer = written % 2 == 0 ? written / 2 : -(written + 1) / 2;
                lengths.add(lengths.get(lengths.size() - 2) + longer);
                written = 0;
                shift = 0;
            }
        }
        BitSet cells = new BitSet();
        int at = 0;
        for (int i = 2; i < lengths.size(); i++) {
            cells.set(at, at + lengths.get(i), i % 2 == 1);
            at += lengths.get(i);
        }
        return cells;
    }
}
