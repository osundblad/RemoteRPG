package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.jspecify.annotations.NonNull;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.dto.AddedDto;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.SetMapRequest;
import se.eris.rrpg.remoterpg.dto.VttDocument;
import se.eris.rrpg.remoterpg.dto.VttImported;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.VttExportService;
import se.eris.rrpg.remoterpg.service.VttImportService;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * A map's files: its picture, and maps, objects and VTT files imported onto it or exported from it.
 */
@RestController
@RequestMapping("/api")
public class MapFileController {

    private final MapService maps;
    private final BoardEventPublisher publisher;
    private final ObjectImportService objectImports;
    private final VttImportService vttImports;
    private final MapFileService mapFiles;
    private final VttExportService vttExports;
    private final ExportDownloads exports;

    public MapFileController(MapService maps, BoardEventPublisher publisher, ObjectImportService objectImports,
                             VttImportService vttImports, MapFileService mapFiles, VttExportService vttExports,
                             ExportDownloads exports) {
        this.exports = exports;
        this.maps = maps;
        this.publisher = publisher;
        this.objectImports = objectImports;
        this.vttImports = vttImports;
        this.mapFiles = mapFiles;
        this.vttExports = vttExports;
    }

    @PutMapping("/sessions/{sessionId}/maps/{mapId}/image")
    public void setMapImage(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                            @Valid @RequestBody SetMapRequest request, ParticipantPrincipal actor) {
        BoardEvent event = maps.setImage(actor, sessionId, mapId, request.imageId(), request.width(),
                request.height(), request.undoId());
        publisher.publish(sessionId, event);
    }

    /** GM only: removes the map's picture; with an {@code undoId}, the GM can put it back (see the undo). */
    @DeleteMapping("/sessions/{sessionId}/maps/{mapId}/image")
    public void clearMapImage(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                              @RequestParam(value = "undoId", required = false) UUID undoId,
                              ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.clearImage(actor, sessionId, mapId, undoId));
    }

    /**
     * GM only: puts the objects of an archive from the object generator page on the map, hidden, around
     * ({@code x}, {@code y}) in board pixels, or from there as the block's top left corner ({@code fromCorner}: the
     * map's objects placement area), with their images in the image library. Returns how
     * many were added, and their ids and places (for the GM's undo); everybody gets them as they would one added on the
     * board.
     */
    @FileImport
    @PostMapping(value = "/sessions/{sessionId}/maps/{mapId}/objects/import",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public @NonNull ObjectsImported importObjects(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                                       @RequestParam("file") MultipartFile file,
                                                       @RequestParam(value = "x", defaultValue = "0") double x,
                                                       @RequestParam(value = "y", defaultValue = "0") double y,
                                                       @RequestParam(value = "fromCorner", defaultValue = "false")
                                                       boolean fromCorner,
                                                       ParticipantPrincipal actor) throws IOException {
        List<BoardEvent> events;
        try (InputStream in = file.getInputStream()) {
            events = objectImports.importObjects(actor, sessionId, mapId,
                    file.getOriginalFilename(), in, x, y, fromCorner);
        }
        events.forEach(publisher.to(sessionId));
        // The walls that come with the objects have events of their own.
        List<AddedDto.Thing> objects = AddedDto.things(events);
        return new ObjectsImported(objects.size(), objects);
    }

    /**
     * GM only: makes the map what a Universal VTT file ({@code .dd2vtt}, or a ZIP archive with one in it) holds: its
     * picture, board size, walls, doors and windows, the walls drawn in {@code color}. {@code obstacles} says whether
     * what blocks the view without being a wall (pillars, furniture) comes too, as locked objects, and {@code
     * keepWalls} whether the walls and such objects already on the map stay; {@code lights} and {@code keepLights}
     * likewise for its lights; the map's floors go without {@code keepFloors}, to be put back with {@code undoId}.
     * Returns what was added; everybody gets it as they would changes made on the board.
     */
    @FileImport
    @PostMapping(value = "/sessions/{sessionId}/maps/{mapId}/vtt/import",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public VttImported importVtt(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                 @RequestParam("file") MultipartFile file,
                                 @RequestParam(value = "obstacles", defaultValue = "true") boolean obstacles,
                                 @RequestParam(value = "keepWalls", defaultValue = "false") boolean keepWalls,
                                 @RequestParam(value = "color", required = false) String color,
                                 @RequestParam(value = "lights", defaultValue = "true") boolean lights,
                                 @RequestParam(value = "keepLights", defaultValue = "false") boolean keepLights,
                                 @RequestParam(value = "keepFloors", defaultValue = "true") boolean keepFloors,
                                 @RequestParam(value = "undoId", required = false) UUID undoId,
                                 ParticipantPrincipal actor) throws IOException {
        VttImportService.Result result;
        try (InputStream in = file.getInputStream()) {
            result = vttImports.importMap(actor, sessionId, mapId, file.getOriginalFilename(), in,
                    new VttImportService.Options(obstacles, keepWalls, color, lights, keepLights, keepFloors, undoId));
        }
        result.events().forEach(publisher.to(sessionId));
        return result.imported();
    }

    /**
     * GM only: a new map, hidden from the players and named after the file, made of a Universal VTT file as {@link
     * #importVtt} makes an empty map; all or nothing. Returns the new map's id and what was added; everybody gets it as
     * they would changes made on the board.
     */
    @FileImport
    @PostMapping(value = "/sessions/{sessionId}/maps/vtt/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public @NonNull NewVttMap importVttAsNewMap(@PathVariable UUID sessionId,
                                                @RequestParam("file") MultipartFile file,
                                                @RequestParam(value = "obstacles", defaultValue = "true")
                                                boolean obstacles,
                                                @RequestParam(value = "color", required = false) String color,
                                                @RequestParam(value = "lights", defaultValue = "true") boolean lights,
                                                ParticipantPrincipal actor) throws IOException {
        VttImportService.NewMap made;
        try (InputStream in = file.getInputStream()) {
            made = vttImports.importNewMap(actor, sessionId, file.getOriginalFilename(), in,
                    new VttImportService.Options(obstacles, false, color, lights, false, true, null));
        }
        made.result().events().forEach(publisher.to(sessionId));
        return new NewVttMap(made.mapId(), made.result().imported());
    }

    /** The objects an archive put on a map: how many, and each one's id and place. */
    public record ObjectsImported(int added, List<AddedDto.Thing> objects) {
    }

    /** A map made of a Universal VTT file: its id, and what the import added. */
    public record NewVttMap(UUID mapId, VttImported imported) {
    }

    /**
     * GM only: downloads the map as a ZIP archive, with its NPCs and its PCs (without their sheets) as asked for; see
     * {@link MapFileService}.
     */
    @GetMapping("/sessions/{sessionId}/maps/{mapId}/export")
    public void exportMap(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                          @RequestParam(value = "npcs", defaultValue = "false") boolean npcs,
                          @RequestParam(value = "pcs", defaultValue = "false") boolean pcs, ParticipantPrincipal actor,
                          HttpServletRequest request, HttpServletResponse response) throws IOException {
        exports.send(request, response, MapFileService.fileName(mapFiles.exportName(actor, sessionId, mapId)),
                out -> mapFiles.export(actor, sessionId, mapId, npcs, pcs, out));
    }

    /**
     * GM only: the map for a Universal VTT file, but for its picture, which the client paints; with what belongs to
     * hidden objects if asked for.
     */
    @GetMapping("/sessions/{sessionId}/maps/{mapId}/vtt/export")
    public VttDocument exportVtt(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                 @RequestParam(value = "hidden", defaultValue = "false") boolean hidden,
                                 ParticipantPrincipal actor) {
        return vttExports.export(actor, sessionId, mapId, hidden);
    }

    /** GM only: adds the map of an exported file to the campaign, hidden from the players; returns its id. */
    @FileImport
    @PostMapping(value = "/sessions/{sessionId}/maps/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public @NonNull Map<String, UUID> importMap(@PathVariable UUID sessionId, @RequestParam("file") MultipartFile file,
                                                ParticipantPrincipal actor) throws IOException {
        BoardEvent event;
        try (InputStream in = file.getInputStream()) {
            event = mapFiles.importMap(actor, sessionId, in);
        }
        publisher.publish(sessionId, event);
        return Map.of("mapId", event.mapId());
    }
}
