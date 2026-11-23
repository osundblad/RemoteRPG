package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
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
import se.eris.rrpg.remoterpg.dto.CreateGeneratorTableRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormDto;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectsDto;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollResultDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.dto.GeneratorVariableDto;
import se.eris.rrpg.remoterpg.dto.SampleSetDto;
import se.eris.rrpg.remoterpg.dto.SampleSetRequest;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SampleTables;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** The game masters' random table projects (see {@link GeneratorService}). */
@RestController
@RequestMapping("/api/generator")
public class GeneratorController {

    private final GeneratorService generator;
    private final GeneratorOwner owners;
    private final CharacterSheets characterSheets;
    private final BoardEventPublisher publisher;
    private final SampleTables samples;

    public GeneratorController(GeneratorService generator, GeneratorOwner owners, CharacterSheets characterSheets,
                               BoardEventPublisher publisher, SampleTables samples) {
        this.samples = samples;
        this.generator = generator;
        this.owners = owners;
        this.characterSheets = characterSheets;
        this.publisher = publisher;
    }

    /** The project's tables changed: the campaigns whose derived values roll on them get their sheets again. */
    private void tablesChanged(UUID projectId) {
        characterSheets.refreshForTables(projectId).forEach(publisher::publishSheet);
    }

    @GetMapping("/projects")
    public GeneratorProjectsDto myProjects(Principal principal, HttpServletRequest request) {
        return generator.myProjects(Principals.from(principal), owners.of(request));
    }

    @GetMapping("/projects/public")
    public List<GeneratorProjectDto> searchPublic(@RequestParam(defaultValue = "") String q, Principal principal,
                                                  HttpServletRequest request) {
        return generator.searchPublic(Principals.from(principal), owners.of(request), q);
    }

    @PostMapping("/projects")
    public GeneratorProjectDto create(@Valid @RequestBody GeneratorProjectRequest body, Principal principal,
                                      HttpServletRequest request) {
        return generator.create(Principals.from(principal), owners.of(request), body);
    }

    @GetMapping("/projects/{projectId}")
    public GeneratorProjectDto project(@PathVariable UUID projectId, Principal principal,
                                       HttpServletRequest request) {
        return generator.project(Principals.from(principal), owners.of(request), projectId);
    }

    @PutMapping("/projects/{projectId}")
    public GeneratorProjectDto update(@PathVariable UUID projectId, @Valid @RequestBody GeneratorProjectRequest body,
                                      Principal principal, HttpServletRequest request) {
        return generator.update(Principals.from(principal), owners.of(request), projectId, body);
    }

    @DeleteMapping("/projects/{projectId}")
    public void delete(@PathVariable UUID projectId, Principal principal, HttpServletRequest request) {
        generator.delete(Principals.from(principal), owners.of(request), projectId);
    }

    /** The sample tables that come with the app, a set per system, for starting a project from. */
    @GetMapping("/samples")
    public List<SampleSetDto> samples(Principal principal) {
        return samples.list(Principals.from(principal));
    }

    /**
     * Adds a set of sample tables and forms to the project, as if its files were uploaded; tables and forms of the
     * same name the project has already are left as they are.
     */
    @PostMapping("/projects/{projectId}/samples")
    public GeneratorUploadResult addSamples(@PathVariable UUID projectId, @Valid @RequestBody SampleSetRequest body,
                                            Principal principal, HttpServletRequest request) {
        GeneratorUploadResult result = generator.upload(Principals.from(principal), owners.of(request), projectId,
                samples.files(body.name()), false);
        tablesChanged(projectId);
        return result;
    }

    @GetMapping("/projects/{projectId}/tables")
    public List<GeneratorTableSummaryDto> tables(@PathVariable UUID projectId, Principal principal,
                                                 HttpServletRequest request) {
        return generator.tables(Principals.from(principal), owners.of(request), projectId);
    }

    @PostMapping("/projects/{projectId}/tables")
    public GeneratorTableDto createTable(@PathVariable UUID projectId,
                                         @Valid @RequestBody CreateGeneratorTableRequest body,
                                         Principal principal, HttpServletRequest request) {
        return generator.createTable(Principals.from(principal), owners.of(request), projectId, body.name());
    }

    @GetMapping("/projects/{projectId}/tables/{name}")
    public GeneratorTableDto table(@PathVariable UUID projectId, @PathVariable String name, Principal principal,
                                   HttpServletRequest request) {
        return generator.table(Principals.from(principal), owners.of(request), projectId, name);
    }

    /** The variables a roll of the table reads, to be given with it. */
    @GetMapping("/projects/{projectId}/tables/{name}/variables")
    public List<GeneratorVariableDto> tableVariables(@PathVariable UUID projectId, @PathVariable String name,
                                                     Principal principal, HttpServletRequest request) {
        return generator.tableVariables(Principals.from(principal), owners.of(request), projectId, name);
    }

    @PutMapping("/projects/{projectId}/tables/{name}")
    public GeneratorTableDto saveTable(@PathVariable UUID projectId, @PathVariable String name,
                                       @RequestBody TableJson body, Principal principal,
                                       HttpServletRequest request) {
        GeneratorTableDto saved = generator.saveTable(Principals.from(principal), owners.of(request), projectId, name,
                body);
        tablesChanged(projectId);
        return saved;
    }

    @DeleteMapping("/projects/{projectId}/tables/{name}")
    public void deleteTable(@PathVariable UUID projectId, @PathVariable String name, Principal principal,
                            HttpServletRequest request) {
        generator.deleteTable(Principals.from(principal), owners.of(request), projectId, name);
        tablesChanged(projectId);
    }

    @GetMapping("/projects/{projectId}/forms")
    public List<GeneratorFormSummaryDto> forms(@PathVariable UUID projectId, Principal principal,
                                               HttpServletRequest request) {
        return generator.forms(Principals.from(principal), owners.of(request), projectId);
    }

    @PostMapping("/projects/{projectId}/forms")
    public GeneratorFormDto createForm(@PathVariable UUID projectId, @Valid @RequestBody GeneratorFormRequest body,
                                       Principal principal, HttpServletRequest request) {
        return generator.createForm(Principals.from(principal), owners.of(request), projectId, body);
    }

    @GetMapping("/projects/{projectId}/forms/{name}")
    public GeneratorFormDto form(@PathVariable UUID projectId, @PathVariable String name, Principal principal,
                                 HttpServletRequest request) {
        return generator.form(Principals.from(principal), owners.of(request), projectId, name);
    }

    @PutMapping("/projects/{projectId}/forms/{name}")
    public GeneratorFormDto saveForm(@PathVariable UUID projectId, @PathVariable String name,
                                     @Valid @RequestBody GeneratorFormRequest body, Principal principal,
                                     HttpServletRequest request) {
        return generator.saveForm(Principals.from(principal), owners.of(request), projectId, name, body);
    }

    @DeleteMapping("/projects/{projectId}/forms/{name}")
    public void deleteForm(@PathVariable UUID projectId, @PathVariable String name, Principal principal,
                           HttpServletRequest request) {
        generator.deleteForm(Principals.from(principal), owners.of(request), projectId, name);
    }

    @PostMapping("/projects/{projectId}/forms/{name}/roll")
    public List<String> rollForm(@PathVariable UUID projectId, @PathVariable String name,
                                 @RequestBody(required = false) GeneratorFormRollRequest body, Principal principal,
                                 HttpServletRequest request) {
        return generator.rollForm(Principals.from(principal), owners.of(request), projectId, name, body);
    }

    /**
     * Adds the uploaded table and form files. {@code tableFiles}, {@code formFiles} and {@code skipFiles} name the
     * .json/.json5 files that an earlier upload returned as undecided, as the uploader chose; skipped ones are left out.
     */
    @PostMapping(value = "/projects/{projectId}/tables/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public GeneratorUploadResult upload(@PathVariable UUID projectId, @RequestParam("files") List<MultipartFile> files,
                                        @RequestParam(defaultValue = "false") boolean replace,
                                        @RequestParam(required = false) List<String> tableFiles,
                                        @RequestParam(required = false) List<String> formFiles,
                                        @RequestParam(required = false) List<String> skipFiles,
                                        Principal principal, HttpServletRequest request) throws IOException {
        ParticipantPrincipal actor = Principals.from(principal);
        String owner = owners.of(request);
        // Who may, and how large the files are, before anything is read into memory
        Map<String, Long> sizes = new LinkedHashMap<>();
        for (MultipartFile file : files) {
            sizes.merge(fileName(file), file.getSize(), Math::max);
        }
        generator.requireUpload(actor, owner, projectId, sizes);
        Map<String, byte[]> contents = new LinkedHashMap<>();
        for (MultipartFile file : files) {
            contents.put(fileName(file), file.getBytes());
        }
        Map<String, GeneratorService.FileKind> kinds = new HashMap<>();
        if (tableFiles != null) {
            tableFiles.forEach(name -> kinds.put(name, GeneratorService.FileKind.TABLE));
        }
        if (formFiles != null) {
            formFiles.forEach(name -> kinds.put(name, GeneratorService.FileKind.FORM));
        }
        if (skipFiles != null) {
            skipFiles.forEach(name -> kinds.put(name, GeneratorService.FileKind.SKIP));
        }
        GeneratorUploadResult result = generator.upload(actor, owner, projectId, contents, replace, kinds);
        tablesChanged(projectId);
        return result;
    }

    private static String fileName(MultipartFile file) {
        return file.getOriginalFilename() == null ? "table.json" : file.getOriginalFilename();
    }

    /** Every table of the project as magic-item table files in a ZIP. */
    @GetMapping("/projects/{projectId}/download")
    public void download(@PathVariable UUID projectId, Principal principal, HttpServletRequest request,
                         HttpServletResponse response) throws IOException {
        ParticipantPrincipal actor = Principals.from(principal);
        String owner = owners.of(request);
        String name = generator.projectName(actor, owner, projectId);
        String safe = name.replaceAll("[^\\p{L}\\p{N} _-]+", "_").strip();
        response.setContentType("application/zip");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename((safe.isEmpty() ? "tables" : safe) + ".tables.zip", StandardCharsets.UTF_8)
                .build()
                .toString());
        generator.download(actor, owner, projectId, response.getOutputStream());
    }

    @PostMapping("/projects/{projectId}/roll")
    public List<GeneratorRollResultDto> roll(@PathVariable UUID projectId, @Valid @RequestBody GeneratorRollRequest body,
                                             Principal principal, HttpServletRequest request) {
        return generator.roll(Principals.from(principal), owners.of(request), projectId, body);
    }
}
