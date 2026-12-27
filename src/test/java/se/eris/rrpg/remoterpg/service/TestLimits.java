package se.eris.rrpg.remoterpg.service;

import org.springframework.util.unit.DataSize;

/** The limits of a server whose superadmins have changed none, for tests that make a service by hand. */
final class TestLimits {

    private TestLimits() {
    }

    static Limits asBuilt() {
        return new Limits(DataSize.ofBytes(Limit.LIBRARY_PICTURE_BYTES.max()),
                DataSize.ofBytes(Limit.UPLOAD_BYTES.max()));
    }
}
