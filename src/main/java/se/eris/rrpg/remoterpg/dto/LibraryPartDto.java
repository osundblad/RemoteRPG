package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * One of the archives the whole image library is downloaded as: the library's pictures in it by their ids, the samples
 * in it by their keys, and how many bytes its pictures are.
 */
public record LibraryPartDto(List<UUID> ids, List<String> samples, long size) {
}
