package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.jspecify.annotations.Nullable;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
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
import se.eris.rrpg.remoterpg.dto.GeneratorSearchTextsDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.dto.GeneratorVariableDto;
import se.eris.rrpg.remoterpg.dto.SampleSetDto;
import se.eris.rrpg.remoterpg.dto.SampleSetRequest;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.GeneratorUploads;
import se.eris.rrpg.remoterpg.service.HeavyWork;
import se.eris.rrpg.remoterpg.service.SampleTables;
import se.eris.rrpg.remoterpg.service.TableRefreshes;
import se.eris.rrpg.remoterpg.service.Zips;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

/**
 * The game masters' random table projects (see {@link GeneratorService}). What may take long is done with a place of
 * {@link HeavyWork}.
 */
@RestController
@RequestMapping("/api/generator")
public class GeneratorController {

    private final GeneratorService generator;
    private final GeneratorRolls rolls;
    private final CharacterSheets characterSheets;
    private final BoardEventPublisher publisher;
    private final SampleTables samples;
    private final ExportDownloads exports;
    private final HeavyWork heavy;
    private final TableRefreshes refreshes;
    private final LargeAnswers answers;

    public GeneratorController(GeneratorService generator, GeneratorRolls rolls, CharacterSheets characterSheets,
                               BoardEventPublisher publisher, SampleTables samples, ExportDownloads exports,
                               HeavyWork heavy, TableRefreshes refreshes, LargeAnswers answers) {
        this.answers = answers;
        this.refreshes = refreshes;
        this.heavy = heavy;
        this.exports = exports;
        this.samples = samples;
        this.generator = generator;
        this.rolls = rolls;
        this.characterSheets = characterSheets;
        this.publisher = publisher;
    }

    /**
     * The project's tables changed: the campaigns whose derived values roll on them get their sheets again, each
     * campaign's sent in its turn (see {@link CharacterSheets#refreshForTables}), soon after this request is answered.
     */
    private void tablesChanged(UUID projectId) {
        refreshes.changed(projectId, changed -> characterSheets.refreshForTables(changed, publisher::publishSheet,
                refreshes.again(characterSheets, publisher::publishSheet)));
    }

    /** What the work gives, done with one of the places of {@link HeavyWork}: for game masters, who alone may ask. */
    private <T extends @Nullable Object, E extends Exception> T withAPlace(GeneratorUser user,
                                                                           HeavyWork.Work<T, E> work) throws E {
        Authorization.requireGm(user.actor());
        return heavy.of(user, work);
    }

    @GetMapping("/projects")
    public GeneratorProjectsDto myProjects(GeneratorUser user) {
        return generator.myProjects(user.actor(), user.owner());
    }

    @GetMapping("/projects/public")
    public List<GeneratorProjectDto> searchPublic(@RequestParam(defaultValue = "") String q, GeneratorUser user) {
        return generator.searchPublic(user.actor(), user.owner(), q);
    }

    @PostMapping("/projects")
    public GeneratorProjectDto create(@Valid @RequestBody GeneratorProjectRequest body, GeneratorUser user) {
        return generator.create(user.actor(), user.owner(), body);
    }

    @GetMapping("/projects/{projectId}")
    public GeneratorProjectDto project(@PathVariable UUID projectId, GeneratorUser user) {
        return generator.project(user.actor(), user.owner(), projectId);
    }

    @PutMapping("/projects/{projectId}")
    public GeneratorProjectDto update(@PathVariable UUID projectId, @Valid @RequestBody GeneratorProjectRequest body,
                                      GeneratorUser user) {
        return generator.update(user.actor(), user.owner(), projectId, body);
    }

    @DeleteMapping("/projects/{projectId}")
    public void delete(@PathVariable UUID projectId, GeneratorUser user) {
        generator.delete(user.actor(), user.owner(), projectId);
        tablesChanged(projectId); // the derived values that rolled on its tables say it is gone
    }

    /** The sample tables that come with the app, a set per system, for starting a project from. */
    @GetMapping("/samples")
    public List<SampleSetDto> samples(ParticipantPrincipal actor) {
        return samples.list(actor);
    }

    /**
     * Adds a set of sample tables and forms to the project, as if its files were uploaded; tables and forms of the
     * same name the project has already are left as they are.
     */
    @PostMapping("/projects/{projectId}/samples")
    public GeneratorUploadResult addSamples(@PathVariable UUID projectId, @Valid @RequestBody SampleSetRequest body,
                                            GeneratorUser user) {
        GeneratorUploadResult result = withAPlace(user, () -> generator.upload(user.actor(), user.owner(),
                projectId, samples.files(body.name()), false));
        tablesChanged(projectId);
        return result;
    }

    @GetMapping("/projects/{projectId}/tables")
    public List<GeneratorTableSummaryDto> tables(@PathVariable UUID projectId, GeneratorUser user) {
        return generator.tables(user.actor(), user.owner(), projectId);
    }

    @PostMapping("/projects/{projectId}/tables")
    public GeneratorTableDto createTable(@PathVariable UUID projectId,
                                         @Valid @RequestBody CreateGeneratorTableRequest body, GeneratorUser user) {
        return generator.createTable(user.actor(), user.owner(), projectId, body.name());
    }

    /** A {@link GeneratorTableDto}. */
    @GetMapping("/projects/{projectId}/tables/{name}")
    public ResponseEntity<InputStreamResource> table(@PathVariable UUID projectId, @PathVariable String name,
                                                     GeneratorUser user) {
        Authorization.requireGm(user.actor());
        return answers.of(user, () -> 0, () -> generator.table(user.actor(), user.owner(), projectId, name));
    }

    /** The variables a roll of the table reads, to be given with it: a list of {@link GeneratorVariableDto}. */
    @GetMapping("/projects/{projectId}/tables/{name}/variables")
    public ResponseEntity<InputStreamResource> tableVariables(@PathVariable UUID projectId, @PathVariable String name,
                                                              GeneratorUser user) {
        Authorization.requireGm(user.actor());
        return answers.of(user, () -> 0, () -> rolls.tableVariables(user.actor(), user.owner(), projectId, name));
    }

    /**
     * The table is read once there is a place for that, as it takes many times the memory its JSON does; the answer is
     * a {@link GeneratorTableDto}.
     */
    @PutMapping("/projects/{projectId}/tables/{name}")
    public ResponseEntity<InputStreamResource> saveTable(@PathVariable UUID projectId, @PathVariable String name,
                                                         @RequestBody byte[] body, GeneratorUser user) {
        Authorization.requireGm(user.actor());
        return answers.ofChange(user, body.length, () -> {
            GeneratorTableDto saved = generator.saveTable(user.actor(), user.owner(), projectId, name,
                    generator.tableIn(body));
            tablesChanged(projectId);
            return saved;
        });
    }

    @DeleteMapping("/projects/{projectId}/tables/{name}")
    public void deleteTable(@PathVariable UUID projectId, @PathVariable String name, GeneratorUser user) {
        generator.deleteTable(user.actor(), user.owner(), projectId, name);
        tablesChanged(projectId);
    }

    /**
     * The texts the project's tables and forms are found by in its search on the Tables page: a
     * {@link GeneratorSearchTextsDto}.
     */
    @GetMapping("/projects/{projectId}/texts")
    public ResponseEntity<InputStreamResource> texts(@PathVariable UUID projectId, GeneratorUser user) {
        Authorization.requireGm(user.actor());
        return answers.of(user, () -> generator.size(user.actor(), user.owner(), projectId),
                () -> generator.texts(user.actor(), user.owner(), projectId));
    }

    @GetMapping("/projects/{projectId}/forms")
    public List<GeneratorFormSummaryDto> forms(@PathVariable UUID projectId, GeneratorUser user) {
        return generator.forms(user.actor(), user.owner(), projectId);
    }

    @PostMapping("/projects/{projectId}/forms")
    public GeneratorFormDto createForm(@PathVariable UUID projectId, @Valid @RequestBody GeneratorFormRequest body,
                                       GeneratorUser user) {
        return withAPlace(user, () -> generator.createForm(user.actor(), user.owner(), projectId, body));
    }

    @GetMapping("/projects/{projectId}/forms/{name}")
    public GeneratorFormDto form(@PathVariable UUID projectId, @PathVariable String name, GeneratorUser user) {
        return withAPlace(user, () -> generator.form(user.actor(), user.owner(), projectId, name));
    }

    @PutMapping("/projects/{projectId}/forms/{name}")
    public GeneratorFormDto saveForm(@PathVariable UUID projectId, @PathVariable String name,
                                     @Valid @RequestBody GeneratorFormRequest body, GeneratorUser user) {
        return withAPlace(user, () -> generator.saveForm(user.actor(), user.owner(), projectId, name, body));
    }

    @DeleteMapping("/projects/{projectId}/forms/{name}")
    public void deleteForm(@PathVariable UUID projectId, @PathVariable String name, GeneratorUser user) {
        generator.deleteForm(user.actor(), user.owner(), projectId, name);
    }

    /** The form filled in, as many times as asked: a list of texts. */
    @PostMapping("/projects/{projectId}/forms/{name}/roll")
    public ResponseEntity<InputStreamResource> rollForm(@PathVariable UUID projectId, @PathVariable String name,
                                                        @RequestBody(required = false) GeneratorFormRollRequest body,
                                                        GeneratorUser user) {
        Authorization.requireGm(user.actor());
        return answers.of(user, () -> 0, () -> rolls.rollForm(user.actor(), user.owner(), projectId, name, body));
    }

    /**
     * Adds the uploaded table and form files. {@code tableFiles}, {@code formFiles} and {@code skipFiles} name the
     * .json/.json5 files that an earlier upload returned as undecided, as the uploader chose; skipped ones are left
     * out.
     */
    @PostMapping(value = "/projects/{projectId}/tables/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public GeneratorUploadResult upload(@PathVariable UUID projectId, @RequestParam("files") List<MultipartFile> files,
                                        @RequestParam(defaultValue = "false") boolean replace,
                                        @RequestParam(required = false) List<String> tableFiles,
                                        @RequestParam(required = false) List<String> formFiles,
                                        @RequestParam(required = false) List<String> skipFiles,
                                        GeneratorUser user) throws IOException {
        // Who may, and how large the files are, before anything is read into memory
        generator.requireUpload(user.actor(), user.owner(), projectId, GeneratorUploads.sizesOf(files));
        GeneratorUploadResult result = withAPlace(user, () -> generator.upload(user.actor(), user.owner(),
                projectId, GeneratorUploads.contentsOf(files), replace,
                GeneratorUploads.kindsOf(tableFiles, formFiles, skipFiles)));
        tablesChanged(projectId);
        return result;
    }

    /** Every table of the project as magic-item table files in a ZIP. */
    @GetMapping("/projects/{projectId}/download")
    public void download(@PathVariable UUID projectId, GeneratorUser user, HttpServletRequest request,
                         HttpServletResponse response) throws IOException {
        String name = generator.projectName(user.actor(), user.owner(), projectId);
        exports.send(request, response, Zips.fileName(name, "tables", ".tables.zip"),
                out -> this.<@Nullable Void, IOException>withAPlace(user, () -> {
                    generator.download(user.actor(), user.owner(), projectId, out);
                    return null;
                }),
                // Still one the caller may read: a public project made private since is not sent on
                () -> generator.projectName(user.actor(), user.owner(), projectId));
    }

    /** What the table gives, rolled as many times as asked: a list of {@link GeneratorRollResultDto}. */
    @PostMapping("/projects/{projectId}/roll")
    public ResponseEntity<InputStreamResource> roll(@PathVariable UUID projectId,
                                                    @Valid @RequestBody GeneratorRollRequest body, GeneratorUser user) {
        Authorization.requireGm(user.actor());
        return answers.of(user, () -> 0, () -> rolls.roll(user.actor(), user.owner(), projectId, body));
    }
}
