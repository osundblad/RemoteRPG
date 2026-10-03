package se.eris.rrpg.remoterpg.dto;

import java.util.List;

public record AddStrokeCommand(String color, double width, List<Double> points) {
}
