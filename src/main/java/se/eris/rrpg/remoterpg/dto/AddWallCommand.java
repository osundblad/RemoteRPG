package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallKind;

public record AddWallCommand(double x1, double y1, double x2, double y2, WallKind kind) {
}
