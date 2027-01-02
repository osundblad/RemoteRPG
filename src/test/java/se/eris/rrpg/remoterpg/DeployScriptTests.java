package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.yaml.snakeyaml.Yaml;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * deploy.sh and connected.sh, run as on the server but with a stand-in for docker that records what it is asked and
 * answers the app's management endpoint as each test says: a deploy waits while somebody has a board open (asked
 * before the build and again before the restart), goes on with --force or when the server cannot be asked, and
 * docker-compose.yaml puts that endpoint where connected.sh asks it, and only there. recreate-changed.sh, run by
 * deploy.sh and deploy-stage.sh, starts again what still runs an old Caddyfile or backup script, and fails when either does not
 * stay up; check-caddyfile.sh, which both run first, stops a deploy whose Caddyfile Caddy does not take. deploy-production.sh, run as on
 * the owner's machine with a stand-in for ssh, tags what the server deployed from what it knows itself.
 * stage-refresh.sh fetches production's newest backup without forwarding the SSH agent, which may hold the owner's
 * signing key.
 */
@Tag(TestTags.DOCKER)
@Tag(TestTags.SLOW)
class DeployScriptTests {

    /**
     * The stand-in for docker: records its arguments, answers the app's endpoint in turn, and the
     * files Caddy and the backup service see: the checkout's, or an old one the test put in old-SERVICE ("FAIL": it
     * cannot be read). Each is up in the state the test put in state-SERVICE ("NONE": it has no container), by itself
     * one that does not change, and cannot be started when there is a no-start-SERVICE.
     * Caddy takes the Caddyfile unless the test put what it says of it in caddy-says.
     * The running app's Discord setting is what the test put in discord, and what the backup service was made with
     * (its folder, and "drive" when it has one for Google Drive) what it put in backup-made; of the containers whose
     * ids it put in backup-containers the real docker is asked.
     */
    private static final String FAKE_DOCKER = """
            #!/bin/sh
            sees() {
              if [ ! -f "$FAKE_DIR/old-$1" ]; then cat "$2"; return; fi
              if [ "$(cat "$FAKE_DIR/old-$1")" = FAIL ]; then echo "said by $1" >&2; exit 1; fi
              cat "$FAKE_DIR/old-$1"
            }
            # How Compose reads stage's env file is asked of the real one, which needs no server for it
            case "$*" in *" -f - config"*) PATH="${PATH#*:}" exec docker "$@" ;; esac
            asked="$*"
            printf '%s\\n' "$asked" >> "$FAKE_DIR/docker.log"
            echo "${COMPOSE_PROJECT_NAME-} ${RRPG_DISCORD_ENABLED-} ${TELEGRAM_BOT_TOKEN-}${RRPG_MAIL_HOST-}\
            ${BACKUP_GOOGLE_DRIVE_DIR-} ${COMPOSE_FILE-}${COMPOSE_PATH_SEPARATOR-} ${BACKUP_LOCAL_DIR-} ${PUBLISH_ADDRESS-}" \\
              >> "$FAKE_DIR/docker-env.log"
            case "$*" in
              *"exec -T app printenv RRPG_DISCORD_ENABLED TELEGRAM_BOT_TOKEN RRPG_MAIL_HOST") cat "$FAKE_DIR/discord" ;;
              *"exec -T app"*)
                n=$(cat "$FAKE_DIR/asked" 2>/dev/null || echo 0)
                n=$((n + 1))
                echo "$n" > "$FAKE_DIR/asked"
                answer="$FAKE_DIR/answer-$n"
                [ -f "$answer" ] || answer="$FAKE_DIR/answer"
                if [ "$(cat "$answer")" = FAIL ]; then exit 1; fi
                cat "$answer" ;;
              *"exec -T caddy cat /etc/caddy/Caddyfile"*) sees caddy Caddyfile ;;
              *"exec -T backup cat /backup.sh"*) sees backup backup/backup.sh ;;
              *" caddy validate "*) [ ! -f "$FAKE_DIR/caddy-says" ] || { cat "$FAKE_DIR/caddy-says" >&2; exit 1; } ;;
              *" ps -q "*)
                service="${asked##* }"
                [ "$(cat "$FAKE_DIR/state-$service" 2>/dev/null)" = NONE ] || echo "id-$service" ;;
              *" ps -aq caddy") cat "$FAKE_DIR/caddy-containers" 2>/dev/null || true ;;
              *" ps -aq "*)
                cat "$FAKE_DIR/backup-containers" 2>/dev/null ||
                  [ "$(cat "$FAKE_DIR/backup-made" 2>/dev/null)" = NONE ] || echo id-backup ;;
              inspect*PortBindings*) PATH="${PATH#*:}" exec docker "$@" ;;
              inspect*GOOGLE_DRIVE_SET*)
                [ ! -f "$FAKE_DIR/backup-containers" ] || PATH="${PATH#*:}" exec docker "$@"
                cat "$FAKE_DIR/backup-made" 2>/dev/null || echo /srv/backups/stage ;;
              inspect*" id-"*) cat "$FAKE_DIR/state-${asked##*id-}" 2>/dev/null || echo "running since noon" ;;
              *" up -d "*) [ ! -f "$FAKE_DIR/no-start-${asked##* }" ] || exit 1 ;;
            esac
            exit 0
            """;

    /** The stand-in for sleep: no wait, but what the test put in later-SERVICE is that service's state afterwards. */
    private static final String FAKE_SLEEP = """
            #!/bin/sh
            printf '%s\\n' "$*" >> "$FAKE_DIR/sleep.log"
            for service in caddy backup; do
              if [ -f "$FAKE_DIR/later-$service" ]; then cp "$FAKE_DIR/later-$service" "$FAKE_DIR/state-$service"; fi
            done
            """;

    /**
     * The stand-in for ssh: records its arguments, prints what the test put in ssh-says, runs what it put in
     * ssh-meanwhile, and exits as ssh-exit says.
     */
    private static final String FAKE_SSH = """
            #!/bin/sh
            printf '%s\\n' "$*" >> "$FAKE_DIR/ssh.log"
            if [ -f "$FAKE_DIR/ssh-says" ]; then cat "$FAKE_DIR/ssh-says"; fi
            if [ -f "$FAKE_DIR/ssh-meanwhile" ]; then sh "$FAKE_DIR/ssh-meanwhile"; fi
            exit "$(cat "$FAKE_DIR/ssh-exit" 2>/dev/null || echo 0)"
            """;

    @TempDir
    Path dir;
    private Path fake;
    private Path work;

    @BeforeEach
    void stage() throws Exception {
        fake = Files.createDirectories(dir.resolve("fake"));
        Path bin = Files.createDirectories(dir.resolve("bin"));
        Files.writeString(bin.resolve("docker"), FAKE_DOCKER);
        // The stand-ins must run, or the real docker and ssh would be found next on PATH
        assertThat(bin.resolve("docker").toFile().setExecutable(true)).isTrue();
        Files.writeString(bin.resolve("ssh"), FAKE_SSH);
        assertThat(bin.resolve("ssh").toFile().setExecutable(true)).isTrue();
        Files.writeString(bin.resolve("sleep"), FAKE_SLEEP);
        assertThat(bin.resolve("sleep").toFile().setExecutable(true)).isTrue();
        // An empty git configuration, so that the tests run the same whatever the computer's own says
        Files.writeString(dir.resolve("gitconfig"), "");
        work = Files.createDirectories(dir.resolve("work"));
        Files.createDirectories(work.resolve("backup"));
        for (String file : List.of("deploy.sh", "deploy-production.sh", "deploy-stage.sh", "connected.sh",
                "check-stage-env.sh", "check-caddyfile.sh", "recreate-changed.sh", "Caddyfile", "backup/backup.sh")) {
            Files.copy(Path.of(file), work.resolve(file), StandardCopyOption.COPY_ATTRIBUTES);
        }
    }

    /** What the app's management endpoint answers when asked the n-th time ("FAIL": it cannot be asked). */
    private void answer(int n, String answer) throws IOException {
        Files.writeString(fake.resolve("answer-" + n), answer);
    }

    private void answerAlways(String answer) throws IOException {
        Files.writeString(fake.resolve("answer"), answer);
    }

    private static String connected(int participants, int campaigns, int connections) {
        // As the endpoint's JSON comes, its names in alphabetical order
        return "HTTP/1.1 200 \r\nContent-Type: application/vnd.spring-boot.actuator.v3+json\r\n\r\n"
                + "{\"campaigns\":" + campaigns + ",\"connections\":" + connections + ",\"participants\":" + participants + "}";
    }

    private List<String> docker() throws IOException {
        Path log = fake.resolve("docker.log");
        return Files.exists(log) ? Files.readAllLines(log) : List.of();
    }

    private Run run(String... command) throws Exception {
        ProcessBuilder builder = new ProcessBuilder(command).directory(work.toFile());
        Map<String, String> env = builder.environment();
        env.put("PATH", dir.resolve("bin") + ":" + env.get("PATH"));
        env.put("FAKE_DIR", fake.toString());
        env.put("GIT_CONFIG_GLOBAL", dir.resolve("gitconfig").toString());
        env.put("GIT_CONFIG_NOSYSTEM", "1");
        Path out = dir.resolve("out");
        Path err = dir.resolve("err");
        Process process = builder.redirectOutput(out.toFile()).redirectError(err.toFile()).start();
        assertThat(process.waitFor(60, TimeUnit.SECONDS)).as("finished").isTrue();
        return new Run(process.exitValue(), Files.readString(out, StandardCharsets.UTF_8),
                Files.readString(err, StandardCharsets.UTF_8));
    }

    private void git(String... arguments) throws Exception {
        List<String> command = new ArrayList<>(List.of("git", "-c", "user.name=Test", "-c", "user.email=test@example.com",
                "-c", "commit.gpgsign=false"));
        command.addAll(List.of(arguments));
        Run run = run(command.toArray(String[]::new));
        assertThat(run.exit()).as("git %s: %s", arguments[0], run.err()).isZero();
    }

    record Run(int exit, String out, String err) {
    }

    @Nested
    class Connected {

        @ParameterizedTest(name = "{0}")
        @CsvSource(delimiter = '|', textBlock = """
                nobody          | 0 | 0 | 0 | 0 | Nobody is connected
                one tab         | 1 | 1 | 1 | 1 | 1 participant(s) connected in 1 campaign(s)
                a game and more | 4 | 2 | 6 | 1 | 4 participant(s) connected in 2 campaign(s)
                """)
        void tellsWhoHasABoardOpen(String name, int participants, int campaigns, int connections, int exit, String said)
                throws Exception {
            answerAlways(connected(participants, campaigns, connections));

            Run run = run("./connected.sh", "../test.env");

            assertThat(run.exit()).isEqualTo(exit);
            assertThat(run.out().strip()).isEqualTo(said);
            // The endpoint on the app's own loopback, port 8081, through the env file given
            assertThat(docker()).singleElement().asString()
                    .startsWith("compose --env-file ../test.env exec -T app bash -c")
                    .contains("/dev/tcp/127.0.0.1/8081", "GET /actuator/connections");
        }

        @ParameterizedTest(name = "{0}")
        @CsvSource(delimiter = '|', textBlock = """
                not running         | FAIL
                from before it      | HTTP/1.1 404 \\r\\n\\r\\n{"error":"Not Found"}
                no answer at all    | ''
                """)
        void saysSoWhenTheServerCannotBeAsked(String name, String answer) throws Exception {
            answerAlways(answer.replace("\\r\\n", "\r\n"));

            Run run = run("./connected.sh", "../test.env");

            assertThat(run.exit()).isEqualTo(2);
            assertThat(run.out()).startsWith("Could not ask the server who is connected");
        }
    }

    @Nested
    class Deploy {

        @BeforeEach
        void mainAsPushed() throws Exception {
            run("git", "init", "-q", "--bare", "-b", "main", dir.resolve("origin.git").toString());
            git("init", "-q", "-b", "main");
            git("add", ".");
            git("commit", "-q", "-m", "What runs");
            git("remote", "add", "origin", dir.resolve("origin.git").toString());
            git("push", "-q", "origin", "main");
        }

        /** The builds and the starts docker was asked for, in order: "build" and "up -d". */
        private List<String> builtAndStarted() throws IOException {
            return docker().stream()
                    .filter(line -> line.endsWith(" build") || line.endsWith(" up -d"))
                    .map(line -> line.endsWith(" build") ? "build" : "up -d")
                    .toList();
        }

        @Test
        void buildsAndRestartsWhenNobodyIsConnected() throws Exception {
            answerAlways(connected(0, 0, 0));

            Run run = run("./deploy.sh", "../test.env");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(builtAndStarted()).containsExactly("build", "up -d");
            assertThat(run.out()).contains("Nobody is connected").contains("Deployed ");
            // The server writes nothing to the repository: deploy-production.sh tags what it deployed
            assertThat(run("git", "tag", "--list").out()).isEmpty();
            assertThat(run("git", "ls-remote", "--tags", "origin").out()).isEmpty();
        }

        @Test
        void waitsForTheGameWhenSomebodyIsConnected() throws Exception {
            answerAlways(connected(3, 1, 3));

            Run run = run("./deploy.sh", "../test.env");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains("3 participant(s) connected in 1 campaign(s)", "--force");
            assertThat(builtAndStarted()).isEmpty();
            assertThat(run("git", "ls-remote", "--tags", "origin").out()).doesNotContain("deployed-");
        }

        @Test
        void asksAgainAfterTheBuildAndDoesNotRestartWhenAGameHasStartedMeanwhile() throws Exception {
            answer(1, connected(0, 0, 0));
            answer(2, connected(2, 1, 2));

            Run run = run("./deploy.sh", "../test.env");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(builtAndStarted()).containsExactly("build");
        }

        @Test
        void deploysAnywayWithForceWithoutAsking() throws Exception {
            answerAlways(connected(3, 1, 3));

            Run run = run("./deploy.sh", "--force", "../test.env");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(builtAndStarted()).containsExactly("build", "up -d");
            assertThat(docker()).noneMatch(line -> line.contains("exec -T app"));
        }

        @Test
        void goesOnWhenTheServerCannotBeAsked() throws Exception {
            answerAlways("FAIL");

            Run run = run("./deploy.sh", "../test.env");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(run.out()).contains("Could not ask the server who is connected");
            assertThat(builtAndStarted()).containsExactly("build", "up -d");
        }
    }

    /**
     * Caddy and the backup service each see one file of the checkout, mounted by itself: the running container keeps the
     * old one when git replaces it, so a deploy starts exactly those again whose copy is not the checkout's.
     */
    @Nested
    class RecreateChanged {

        @BeforeEach
        void mainAsPushed() throws Exception {
            answerAlways(connected(0, 0, 0));
            Files.writeString(dir.resolve("test.env"), "COMPOSE_PROJECT_NAME=test-stage\n"
                    + "RRPG_DISCORD_ENABLED=false\nBACKUP_LOCAL_DIR=./backups/stage\nPUBLISH_ADDRESS=127.0.0.1\n"
                    + "DOMAIN=stage.example.com\n");
            run("git", "init", "-q", "--bare", "-b", "main", dir.resolve("origin.git").toString());
            git("init", "-q", "-b", "main");
            git("add", ".");
            git("commit", "-q", "-m", "What runs");
            git("remote", "add", "origin", dir.resolve("origin.git").toString());
            git("push", "-q", "origin", "main");
        }

        /** The services started again by themselves, in order. */
        private List<String> startedAgain() throws IOException {
            String asked = "compose --env-file ../test.env up -d --no-deps --force-recreate ";
            return docker().stream().filter(line -> line.startsWith(asked))
                    .map(line -> line.substring(asked.length())).toList();
        }

        @ParameterizedTest
        @ValueSource(strings = {"./deploy.sh", "./deploy-stage.sh"})
        void startsNothingAgainWhenBothSeeTheCheckoutsFiles(String script) throws Exception {
            Run run = run(script, "../test.env");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(docker()).anyMatch(line -> line.endsWith("exec -T caddy cat /etc/caddy/Caddyfile"))
                    .anyMatch(line -> line.endsWith("exec -T backup cat /backup.sh"));
            assertThat(startedAgain()).isEmpty();
        }

        @ParameterizedTest(name = "{0}, {1}: {2}")
        @CsvSource({
                "./deploy.sh, caddy, an old one", "./deploy.sh, backup, an old one", "./deploy.sh, backup, FAIL",
                "./deploy-stage.sh, caddy, an old one", "./deploy-stage.sh, backup, an old one"})
        void startsAgainTheOneWhoseFileIsNotTheCheckouts(String script, String service, String sees) throws Exception {
            Files.writeString(fake.resolve("old-" + service), sees);

            Run run = run(script, "../test.env");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(startedAgain()).containsExactly(service);
            assertThat(run.out() + run.err()).doesNotContain("said by");
            // Only once the new version is up
            assertThat(docker().stream().filter(line -> line.contains(" up -d")).toList())
                    .hasSize(2).last().asString().endsWith(" up -d --no-deps --force-recreate " + service);
        }

        @Test
        void startsBothAgainWhenBothAreOld() throws Exception {
            Files.writeString(fake.resolve("old-caddy"), "an old one");
            Files.writeString(fake.resolve("old-backup"), "an old one");

            assertThat(run("./deploy.sh", "../test.env").exit()).isZero();

            assertThat(startedAgain()).containsExactly("caddy", "backup");
        }

        /**
         * Docker calls a container started that ends at once and is started again and again: it is up only when the
         * same start still runs after a while. A deploy that leaves Caddy or the backup service like that has failed.
         */
        @ParameterizedTest(name = "{0}, {1}: {2}, then {3}")
        @CsvSource({
                "./deploy.sh, caddy, restarting since noon, restarting since noon",
                "./deploy.sh, caddy, running since noon, restarting since one",
                "./deploy.sh, backup, running since noon, running since one",
                "./deploy.sh, backup, running since noon, NONE",
                "./deploy.sh, backup, NONE, NONE",
                "./deploy-stage.sh, caddy, running since noon, running since one",
                "./deploy-stage.sh, backup, restarting since noon, running since one"})
        void failsWhenOneDoesNotStayUp(String script, String service, String before, String after) throws Exception {
            Files.writeString(fake.resolve("state-" + service), before);
            Files.writeString(fake.resolve("later-" + service), after);

            Run run = run(script, "../test.env");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains(service + " does not stay up: see docker compose --env-file ../test.env logs "
                    + service).doesNotContain((service.equals("caddy") ? "backup" : "caddy") + " does not stay up");
            assertThat(run.out()).doesNotContain("Deployed ").doesNotContain("Stage (");
            assertThat(Files.readAllLines(fake.resolve("sleep.log"))).containsExactly("10");
        }

        @Test
        void namesBothWhenNeitherStaysUp() throws Exception {
            Files.writeString(fake.resolve("state-caddy"), "restarting since noon");
            Files.writeString(fake.resolve("state-backup"), "restarting since noon");

            Run run = run("./deploy.sh", "../test.env");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains("caddy does not stay up", "backup does not stay up");
        }

        @ParameterizedTest
        @CsvSource({"./deploy.sh, caddy", "./deploy.sh, backup", "./deploy-stage.sh, caddy"})
        void failsWhenOneCannotBeStartedAgain(String script, String service) throws Exception {
            Files.writeString(fake.resolve("old-" + service), "an old one");
            Files.writeString(fake.resolve("no-start-" + service), "");

            Run run = run(script, "../test.env");

            assertThat(run.exit()).isNotZero();
            assertThat(run.out()).doesNotContain("Deployed ").doesNotContain("Stage (");
        }

        @ParameterizedTest
        @ValueSource(strings = {"./deploy.sh", "./deploy-stage.sh"})
        void hasCaddyReadTheCaddyfileBeforeAnythingElse(String script) throws Exception {
            Run run = run(script, "../test.env");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(docker()).first().asString()
                    .startsWith("compose --env-file ../test.env run --rm --no-deps -T ")
                    .endsWith(" caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile");
        }

        @ParameterizedTest
        @ValueSource(strings = {"./deploy.sh", "./deploy-stage.sh"})
        void deploysNothingWhenCaddyDoesNotTakeTheCaddyfile(String script) throws Exception {
            Files.writeString(fake.resolve("caddy-says"), "Caddyfile:33: unrecognized \u001b]0;x\u0007directive\n");

            Run run = run(script, "../test.env");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains("Caddyfile:33: unrecognized ]0;xdirective\n", "nothing is deployed",
                            "A refused Caddyfile must be corrected, and deployed again, before Caddy next starts",
                            "For production, correct it on main, not on the server")
                    .doesNotContain("\u001b", "\u0007");
            assertThat(run.out()).doesNotContain("Deployed ").doesNotContain("Stage (");
            assertThat(docker()).noneMatch(line -> line.endsWith(" build") || line.contains(" up -d"));
        }

        /** The refused file is in the checkout by then, where Caddy finds it when it next starts. */
        @Test
        void saysThatCaddyDoesNotTakeTheCaddyfileAlsoWhileSomebodyIsConnected() throws Exception {
            answerAlways(connected(3, 1, 3));
            Files.writeString(fake.resolve("caddy-says"), "Caddyfile:33: unrecognized directive\n");

            Run run = run("./deploy.sh", "../test.env");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains("Caddyfile:33: unrecognized directive\n", "must be corrected");
            assertThat(docker()).noneMatch(line -> line.endsWith(" build") || line.contains(" up -d"));
        }

        /** The certificates and the access log are the running Caddy's: the one that only reads the file has its own. */
        @Test
        void readsTheCaddyfileWithoutTheVolumesOfTheRunningCaddy() throws IOException {
            Map<String, Map<String, Map<String, Object>>> compose =
                    new Yaml().load(Files.readString(Path.of("docker-compose.yaml")));
            List<String> volumes = ((List<?>) compose.get("services").get("caddy").get("volumes")).stream()
                    .map(Object::toString).filter(volume -> !volume.startsWith("./"))
                    .map(volume -> "-v " + volume.split(":")[1] + " ").toList();

            assertThat(volumes).hasSize(2);
            assertThat(Files.readString(Path.of("check-caddyfile.sh"))).contains(volumes);
        }

        /** Without one it would be production's: it is run by hand only for the stack that is named. */
        @ParameterizedTest
        @ValueSource(strings = {"./recreate-changed.sh", "./check-caddyfile.sh"})
        void needsTheEnvFile(String script) throws Exception {
            Run run = run(script);

            assertThat(run.exit()).isNotZero();
            assertThat(run.err()).contains("Usage: " + script + " ENV_FILE");
            assertThat(docker()).isEmpty();
        }

        /** Every file docker-compose.yaml mounts by itself is looked at, where it is mounted. */
        @Test
        void looksAtEveryFileMountedByItself() throws IOException {
            Map<String, Map<String, Map<String, Object>>> compose =
                    new Yaml().load(Files.readString(Path.of("docker-compose.yaml")));
            String script = Files.readString(Path.of("recreate-changed.sh"));
            List<String> looks = new ArrayList<>();
            compose.get("services").forEach((service, settings) -> {
                if (settings.get("volumes") instanceof List<?> volumes) {
                    volumes.stream().map(volume -> volume.toString().split(":"))
                            .filter(parts -> parts[0].startsWith("./") && Files.isRegularFile(Path.of(parts[0])))
                            .forEach(parts -> looks.add("\nrecreate_if_changed " + service + " "
                                    + parts[0].substring(2) + " " + parts[1] + "\n"));
                }
            });

            assertThat(looks).hasSize(2).allSatisfy(look -> assertThat(script).contains(look));
        }
    }

    /** deploy-production.sh on the owner's machine: deploys over ssh and tags, from here, what main was on GitHub. */
    @Nested
    class DeployProduction {

        @BeforeEach
        void mainAsPushed() throws Exception {
            run("git", "init", "-q", "--bare", "-b", "main", dir.resolve("origin.git").toString());
            git("init", "-q", "-b", "main");
            git("add", ".");
            git("commit", "-q", "-m", "What runs");
            git("remote", "add", "origin", dir.resolve("origin.git").toString());
            git("push", "-q", "origin", "main");
        }

        private String main() throws Exception {
            return run("git", "ls-remote", "origin", "refs/heads/main").out().split("\t")[0];
        }

        private String tags() throws Exception {
            return run("git", "ls-remote", "--tags", "origin").out();
        }

        /** What ssh is asked to run, after the options that keep the session from forwarding anything. */
        private static final String SSH = "-n -T -a -x -S none -o ClearAllForwardings=yes -o ForwardAgent=no"
                + " -o Tunnel=no -o PermitLocalCommand=no -o BatchMode=yes -o KbdInteractiveAuthentication=no"
                + " -o PasswordAuthentication=no -o UpdateHostKeys=no"
                + " -- myserver cd '/srv/app' && git pull -q --ff-only && ./deploy.sh ";

        private List<String> ssh() throws IOException {
            Path log = fake.resolve("ssh.log");
            return Files.exists(log) ? Files.readAllLines(log) : List.of();
        }

        @Test
        void deploysOverSshAndTagsWhatMainWasOnGitHub() throws Exception {
            String main = main();

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(ssh()).containsExactly(SSH);
            // A lightweight tag on main's commit, as every deploy tag before it: no tag object of its own
            assertThat(tags()).matches(main + "\trefs/tags/deployed-\\d{8}-\\d{6}\n");
            assertThat(run.out()).contains("Tagged " + main + " as deployed-");
        }

        @Test
        void passesForceOn() throws Exception {
            Run run = run("./deploy-production.sh", "myserver", "/srv/app", "--force");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(ssh()).containsExactly(SSH + "--force");
        }

        /**
         * It runs the copy it is started from, so only from main as GitHub has it, and nothing is deployed else: also
         * when git status would not show the difference (untracked files hidden by the configuration, a file marked
         * assume-unchanged or skip-worktree), or cannot run at all (a broken index).
         */
        @ParameterizedTest
        @CsvSource({"a commit not pushed", "a file not tracked", "a change not committed",
                "a file not tracked while status hides them", "a change to a file marked assume-unchanged",
                "a change to a file marked skip-worktree", "a change a clean filter hides",
                "an index git cannot read"})
        void refusesACheckoutThatIsNotMainAsOnGitHub(String what) throws Exception {
            Path script = work.resolve("deploy-production.sh");
            switch (what) {
                case "a commit not pushed" -> git("commit", "-q", "--allow-empty", "-m", "Not pushed");
                case "a file not tracked" -> Files.createDirectories(work.resolve("new")).resolve("file").toFile().createNewFile();
                case "a file not tracked while status hides them" -> {
                    git("config", "status.showUntrackedFiles", "no");
                    Files.createDirectories(work.resolve("new")).resolve("file").toFile().createNewFile();
                }
                case "a change to a file marked assume-unchanged" -> {
                    git("update-index", "--assume-unchanged", "deploy-production.sh");
                    Files.writeString(script, "\n# changed", java.nio.file.StandardOpenOption.APPEND);
                }
                case "a change to a file marked skip-worktree" -> {
                    git("update-index", "--skip-worktree", "Caddyfile");
                    Files.writeString(work.resolve("Caddyfile"), "\n# changed", java.nio.file.StandardOpenOption.APPEND);
                }
                case "a change a clean filter hides" -> {
                    // git compares the file through the filter, so it sees nothing; the script compares its own bytes
                    git("config", "filter.hide.clean", "sed '/# local/d'");
                    Files.writeString(Files.createDirectories(work.resolve(".git/info")).resolve("attributes"),
                            "deploy-production.sh filter=hide\n");
                    Files.writeString(script, "# local edit\n", java.nio.file.StandardOpenOption.APPEND);
                    // Staged through the filter: index and HEAD hold the same blob, so status and ls-files are clean
                    git("add", "deploy-production.sh");
                }
                case "an index git cannot read" -> Files.writeString(work.resolve(".git/index"), "not an index");
                default -> Files.writeString(script, "\n# changed", java.nio.file.StandardOpenOption.APPEND);
            }

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            if (what.startsWith("an index")) {
                // Every git command stops on it, the fetch first, and the script with it
                assertThat(run.exit()).isNotZero();
            } else {
                assertThat(run.exit()).isEqualTo(1);
                assertThat(run.err()).contains("Run this from a clean checkout of main as GitHub has it (" + main() + ")");
            }
            assertThat(ssh()).isEmpty();
            assertThat(tags()).isEmpty();
        }

        /** Another ref ending in refs/heads/main is not main. */
        @Test
        void readsMainItselfAmongRefsEndingLikeIt() throws Exception {
            String main = main();
            // Another commit under that name, HEAD staying on main
            String other = run("git", "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit-tree",
                    "HEAD^{tree}", "-p", "HEAD", "-m", "Elsewhere").out().strip();
            git("push", "-q", "origin", other + ":refs/heads/x/refs/heads/main");

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(tags()).startsWith(main + "\trefs/tags/deployed-");
        }

        /**
         * What the server prints reaches this terminal as plain text in rows of at most 32 characters, each marked as
         * the server's (40 columns): no escape sequence (7-bit, 8-bit or UTF-8 encoded), no NUL, DEL or CR, and no row
         * that passes for this script's own, also where a terminal 40 columns wide would wrap a padded line; the end
         * marker ends its last line.
         */
        @Test
        void showsWhatTheServerSaysAsPlainTextMarkedAsItsOwn() throws Exception {
            Files.write(fake.resolve("ssh-says"), ("Deployed\u001b]1337;SetMark\u0007 a\u009bb \u202ec\u0000d\u007fe\r\n"
                    + "Tagged x as deployed-y\n" + " ".repeat(40) + "Tagged fake\n" + "a\tb\n" + "x".repeat(64) + "\n"
                    + "y".repeat(100) + "\n").getBytes(StandardCharsets.UTF_8));
            // The C1 control as a raw byte too, not only UTF-8 encoded, and a last line without a line feed
            Files.write(fake.resolve("ssh-says"), new byte[] {'f', (byte) 0x9b, 'g', '\n', 'l', 'a', 's', 't'},
                    java.nio.file.StandardOpenOption.APPEND);

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(run.out()).startsWith("server: Deployed]1337;SetMark ab cde\n"
                    + "server: Tagged x as deployed-y\n"
                    + "server: " + " ".repeat(32) + "\n"
                    + "server:         Tagged fake\n"
                    + "server: a b\n"
                    + ("server: " + "x".repeat(32) + "\n").repeat(2)
                    + ("server: " + "y".repeat(32) + "\n").repeat(3) + "server: yyyy\n"
                    + "server: fg\n"
                    + "server: last (end of the server's output: never run what a server: line says)\n"
                    + "Tagged ");
            assertThat(run.out().chars()).allMatch(c -> c == '\n' || c >= ' ' && c <= '~');
        }

        @ParameterizedTest
        @CsvSource(delimiter = '|', quoteCharacter = '"', value = {
                "-oProxyCommand=touch%20pwned | /srv/app                | Not a host name",
                "my server                    | /srv/app                | Not a host name",
                "myservér                     | /srv/app                | Not a host name",
                "myserver                     | /srv/app';touch pwned;' | Not a plain folder name",
                "myserver                     | /srv/$(id)              | Not a plain folder name",
                "myserver                     | -P                      | Not a plain folder name",
                "myserver                     | /srv/äpp                | Not a plain folder name"})
        void refusesAHostOrFolderThatIsNotAPlainName(String host, String folder, String message) throws Exception {
            Run run = run("./deploy-production.sh", host, folder);

            assertThat(run.exit()).isEqualTo(2);
            assertThat(run.err()).contains(message);
            assertThat(ssh()).isEmpty();
            assertThat(tags()).isEmpty();
        }

        /** An ssh config alias, a login on a host, an address: what a host is usually given as (names no one has). */
        @ParameterizedTest
        @CsvSource({"server-test.invalid", "deploy@server.example.com", "192.0.2.10"})
        void takesTheUsualHostNames(String host) throws Exception {
            Run run = run("./deploy-production.sh", host, "/srv/app");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(ssh()).singleElement().asString().contains("-- " + host + " cd '/srv/app'");
        }

        /** 1: deploy.sh stopped (somebody playing, not clean); 255: ssh itself failed. */
        @ParameterizedTest
        @CsvSource({"1", "255"})
        void tagsNothingWhenTheDeployFails(String exit) throws Exception {
            Files.writeString(fake.resolve("ssh-exit"), exit);

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains("The deploy failed: nothing is tagged");
            assertThat(tags()).isEmpty();
        }

        /** What the server deployed may not be what main was before: nothing is tagged then. */
        @Test
        void tagsNothingWhenMainMovedDuringTheDeploy() throws Exception {
            Files.writeString(fake.resolve("ssh-meanwhile"), "cd '" + work + "' && git -c user.name=Test"
                    + " -c user.email=test@example.com -c commit.gpgsign=false commit -q --allow-empty -m Later"
                    + " && git push -q origin HEAD:main\n");

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains("main moved during the deploy");
            assertThat(tags()).isEmpty();
        }

        @Test
        void needsTheServerAndItsFolder() throws Exception {
            Run run = run("./deploy-production.sh", "myserver");

            assertThat(run.exit()).isNotZero();
            assertThat(run.err()).contains("Usage: ./deploy-production.sh HOST DIR [--force]");
            assertThat(ssh()).isEmpty();
        }
    }

    /** Stage has the campaigns of production, with the Discord channels of real players. */
    @ParameterizedTest
    @ValueSource(strings = {"", "RRPG_DISCORD_ENABLED=\n", "RRPG_DISCORD_ENABLED=true\n", "RRPG_DISCORD_ENABLD=false\n",
            "#RRPG_DISCORD_ENABLED=false\n", "RRPG_DISCORD_ENABLED=false\nRRPG_DISCORD_ENABLED=true\n",
            "RRPG_DISCORD_ENABLED=false\nexport RRPG_DISCORD_ENABLED=true\n",
            "RRPG_DISCORD_ENABLED=false\nA='x' RRPG_DISCORD_ENABLED=true\n",
            "RRPG_DISCORD_ENABLED=\"true\\nDISCORD: false\"\n", "RRPG_DISCORD_ENABLED=\"\n      DISCORD: false\"\n"})
    void stageIsNeitherDeployedNorFilledWhileItWouldPostToDiscord(String setting) throws Exception {
        Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"), StandardCopyOption.COPY_ATTRIBUTES);
        Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n" + setting);

        for (String script : List.of("./deploy-stage.sh", "./stage-refresh.sh")) {
            Run run = run(script);

            assertThat(run.exit()).as(script).isEqualTo(1);
            assertThat(run.err()).as(script).contains("must set RRPG_DISCORD_ENABLED=false");
        }
        assertThat(docker()).isEmpty();
        assertThat(fake.resolve("ssh.log")).doesNotExist();
    }

    /** Stage has production's users too: a bot or a mail server would write to them. */
    @ParameterizedTest
    @ValueSource(strings = {"TELEGRAM_BOT_TOKEN=1:a", "RRPG_MAIL_HOST='smtp.example.com'",
            "export TELEGRAM_BOT_TOKEN=1:a", " RRPG_MAIL_HOST = smtp.example.com",
            "\tRRPG_MAIL_HOST: \"smtp.example.com\"", "TELEGRAM_BOT_TOKEN=\" 1:a\"", "RRPG_MAIL_HOST=' smtp.example.com'",
            "TELEGRAM_BOT_TOKEN=\"\" TELEGRAM_BOT_TOKEN=1:a", "A=\"x\" TELEGRAM_BOT_TOKEN=1:a",
            "A=\"x\ny\" RRPG_MAIL_HOST=smtp.example.com", "\u0085TELEGRAM_BOT_TOKEN=1:a",
            "B=1:a\nTELEGRAM_BOT_TOKEN=${B}"})
    void stageIsNeitherDeployedNorFilledWhileItWouldWriteToUsers(String setting) throws Exception {
        Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"), StandardCopyOption.COPY_ATTRIBUTES);
        Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n"
                + "RRPG_DISCORD_ENABLED=false\n" + setting + "\n");

        for (String script : List.of("./deploy-stage.sh", "./stage-refresh.sh")) {
            Run run = run(script);

            assertThat(run.exit()).as(script).isEqualTo(1);
            assertThat(run.err()).as(script).contains(setting.contains("MAIL") ? "must not set RRPG_MAIL_HOST"
                            : "must not set TELEGRAM_BOT_TOKEN")
                    .doesNotContain("1:a", "smtp");
        }
        assertThat(docker()).isEmpty();
    }

    /** Stage's backups would go among production's, and old ones there be deleted; a Compose file can set anything. */
    @ParameterizedTest
    @ValueSource(strings = {"BACKUP_GOOGLE_DRIVE_DIR=/drive/production",
            "export BACKUP_GOOGLE_DRIVE_DIR='/drive/production'",
            "COMPOSE_FILE=docker-compose.yaml:production.yaml", "A=\"x\" COMPOSE_FILE=production.yaml", "",
            "BACKUP_LOCAL_DIR=", "BACKUP_LOCAL_DIR=/drive/production", "BACKUP_LOCAL_DIR=./backups/stage/..",
            "BACKUP_LOCAL_DIR=stage", "BACKUP_LOCAL_DIR=backups/stage", "BACKUP_LOCAL_DIR=./backups/stage/",
            "BACKUP_LOCAL_DIR=\"/a folder with a name so long that it is more than a line of 80/stage of production\"",
            "BACKUP_LOCAL_DIR=/a&b/stage", "BACKUP_LOCAL_DIR=\"/drive/production\n/stage\"",
            "BACKUP_LOCAL_DIR=./backups/stage\nexport BACKUP_LOCAL_DIR=/drive/production"})
    void stageIsLeftAloneWhileItWouldReachProductionsBackupsOrAnotherComposeFile(String setting) throws Exception {
        Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"), StandardCopyOption.COPY_ATTRIBUTES);
        Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n"
                + "RRPG_DISCORD_ENABLED=false\n" + setting + "\n");

        for (String script : List.of("./deploy-stage.sh", "./stage-refresh.sh")) {
            Run run = run(script);

            assertThat(run.exit()).as(script).isEqualTo(1);
            assertThat(run.err()).as(script).contains(setting.contains("DRIVE_DIR")
                    ? "must not set BACKUP_GOOGLE_DRIVE_DIR" : setting.contains("COMPOSE_FILE")
                    ? "must not set COMPOSE_FILE" : "must set BACKUP_LOCAL_DIR to a folder named stage");
        }
        assertThat(docker()).isEmpty();
    }

    /** Docker opens the ports to every network the computer is on, unless the file names the computer's own address. */
    @ParameterizedTest
    @ValueSource(strings = {"", "PUBLISH_ADDRESS=", "PUBLISH_ADDRESS=0.0.0.0", "PUBLISH_ADDRESS=127a0b0c1",
            "PUBLISH_ADDRESS=192.168.1.20", "#PUBLISH_ADDRESS=127.0.0.1",
            "PUBLISH_ADDRESS=127.0.0.1\nexport PUBLISH_ADDRESS='0.0.0.0'"})
    void stageIsLeftAloneWhileItsNetworkWouldReachIt(String setting) throws Exception {
        Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"), StandardCopyOption.COPY_ATTRIBUTES);
        Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n"
                + "RRPG_DISCORD_ENABLED=false\nBACKUP_LOCAL_DIR=./backups/stage\n" + setting + "\n");

        for (String script : List.of("./deploy-stage.sh", "./stage-refresh.sh")) {
            Run run = run(script);

            assertThat(run.exit()).as(script).isEqualTo(1);
            assertThat(run.err()).as(script).contains("must set PUBLISH_ADDRESS=127.0.0.1");
        }
        assertThat(docker()).isEmpty();
    }

    /** The shell's wins over the env file's. */
    @ParameterizedTest
    @ValueSource(strings = {"/drive/production", "/drive/production\n/stage", "/drive/stage:/backups/google-drive",
            "backups/stage"})
    void stageIsLeftAloneWhileTheShellNamesAnotherFolderForItsBackups(String folder) throws Exception {
        Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"), StandardCopyOption.COPY_ATTRIBUTES);
        Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n"
                + "RRPG_DISCORD_ENABLED=false\nBACKUP_LOCAL_DIR=./backups/stage\n");

        for (String script : List.of("./deploy-stage.sh", "./stage-refresh.sh")) {
            Run run = run("env", "BACKUP_LOCAL_DIR=" + folder, script);

            assertThat(run.exit()).as(script).isEqualTo(1);
            assertThat(run.err()).as(script).contains("The shell has exported a BACKUP_LOCAL_DIR");
        }
        assertThat(docker()).isEmpty();
    }

    /** What Compose says of the line may hold a secret. */
    @ParameterizedTest
    @ValueSource(strings = {"./deploy-stage.sh", "./stage-refresh.sh"})
    void stageIsLeftAloneWhenComposeCannotReadTheEnvFile_withoutShowingTheLine(String script) throws Exception {
        Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"), StandardCopyOption.COPY_ATTRIBUTES);
        Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n"
                + "RRPG_DISCORD_ENABLED=false\nPOSTGRES_PASSWORD=\"hunter2\n");

        Run run = run(script);

        assertThat(run.exit()).isEqualTo(1);
        assertThat(run.err()).contains("Compose cannot read .env.stage").doesNotContain("hunter2");
        assertThat(docker()).isEmpty();
    }

    /** Without a name of its own, stage would be production's project where both run from one checkout. */
    @ParameterizedTest
    @ValueSource(strings = {"", "COMPOSE_PROJECT_NAME=", "COMPOSE_PROJECT_NAME=remoterpg",
            "COMPOSE_PROJECT_NAME=remoterpg-stage\nexport COMPOSE_PROJECT_NAME='remoterpg'"})
    void stageIsNeverTheProjectOfProduction(String setting) throws Exception {
        Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"), StandardCopyOption.COPY_ATTRIBUTES);
        Files.writeString(work.resolve(".env.stage"), "RRPG_DISCORD_ENABLED=false\n" + setting + "\n");

        for (String script : List.of("./deploy-stage.sh", "./stage-refresh.sh")) {
            Run run = run(script);

            assertThat(run.exit()).as(script).isEqualTo(1);
            assertThat(run.err()).as(script).contains("must set COMPOSE_PROJECT_NAME to a name of its own");
        }
        assertThat(docker()).isEmpty();
    }

    /** Compose takes what the shell has exported before the env file. */
    @ParameterizedTest
    @ValueSource(strings = {"./deploy-stage.sh", "./stage-refresh.sh"})
    void stageRunsWithWhatWasChecked(String script) throws Exception {
        Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"), StandardCopyOption.COPY_ATTRIBUTES);
        Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n"
                + "export RRPG_DISCORD_ENABLED='false'\n"
                + "TELEGRAM_BOT_TOKEN=\nRRPG_MAIL_HOST=\"\"\n#RRPG_MAIL_HOST=smtp.example.com\n"
                + "BACKUP_LOCAL_DIR=\"./backups/${GIT_COMMIT:+production/}stage\"\n"
                + "COMPOSE_FILE=${GIT_COMMIT:+production.yaml}\nCOMPOSE_PATH_SEPARATOR=-\nPUBLISH_ADDRESS=127.0.0.1\n");
        run("git", "init", "-q", "-b", "main");
        git("add", ".");
        git("commit", "-q", "-m", "What runs");

        run("env", "COMPOSE_PROJECT_NAME=remoterpg", "RRPG_DISCORD_ENABLED=true", "TELEGRAM_BOT_TOKEN=1:a",
                "RRPG_MAIL_HOST=smtp.example.com", "BACKUP_GOOGLE_DRIVE_DIR=/drive/production",
                "COMPOSE_FILE=production.yaml", "COMPOSE_PATH_SEPARATOR=.", "PUBLISH_ADDRESS=0.0.0.0", script);

        assertThat(Files.readAllLines(fake.resolve("docker-env.log"))).isNotEmpty()
                .containsOnly("remoterpg-stage false  docker-compose.yaml: ./backups/stage 127.0.0.1");

        Files.delete(fake.resolve("docker-env.log"));
        run("env", "BACKUP_LOCAL_DIR=/main/backups/stage", script);

        assertThat(Files.readAllLines(fake.resolve("docker-env.log"))).as("deployed from another checkout").isNotEmpty()
                .containsOnly("remoterpg-stage false  docker-compose.yaml: /main/backups/stage 127.0.0.1");
    }

    /** However long the folder's name is, and whatever YAML would write in another way. */
    @ParameterizedTest
    @ValueSource(strings = {"../backups/stage", "~/stage", "/a #b, @c's {d}/stage", "/ö/stage",
            "/a folder with a name so long that it is more than a line of eighty characters/and one more/stage"})
    void stageTakesAnyFolderOfThatName(String folder) throws Exception {
        Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n"
                + "RRPG_DISCORD_ENABLED=false\nBACKUP_LOCAL_DIR=\"" + folder + "\"\nPUBLISH_ADDRESS=127.0.0.1\n");

        Run run = run("./check-stage-env.sh", ".env.stage");

        assertThat(run.err()).isEmpty();
        assertThat(run.out()).isEqualTo("remoterpg-stage\n" + folder + "\n");
    }

    @Nested
    class StageRefresh {

        /** The stand-in for scp: records its arguments and leaves the file it was asked for. */
        private static final String FAKE_SCP = """
                #!/bin/sh
                printf '%s\\n' "$*" >> "$FAKE_DIR/scp.log"
                for last; do :; done
                touch "$last/remoterpg-20261222.dump"
                """;

        @BeforeEach
        void stageRefresh() throws Exception {
            Path bin = dir.resolve("bin");
            Files.writeString(bin.resolve("scp"), FAKE_SCP);
            assertThat(bin.resolve("scp").toFile().setExecutable(true)).isTrue();
            Files.copy(Path.of("stage-refresh.sh"), work.resolve("stage-refresh.sh"),
                    StandardCopyOption.COPY_ATTRIBUTES);
            // The stand-in for restore.sh: records what it is asked to restore
            Files.writeString(work.resolve("restore.sh"), """
                    #!/bin/sh
                    printf '%s\\n' "$*" >> "$FAKE_DIR/restore.log"
                    """);
            assertThat(work.resolve("restore.sh").toFile().setExecutable(true)).isTrue();
            Files.writeString(work.resolve(".env.stage"), """
                    COMPOSE_PROJECT_NAME=remoterpg-stage
                    RRPG_DISCORD_ENABLED=false
                    BACKUP_LOCAL_DIR=./backups/stage
                    PUBLISH_ADDRESS=127.0.0.1
                    STAGE_PROD_SSH=production
                    STAGE_PROD_BACKUP_DIR=/srv/backups
                    """);
            Files.writeString(fake.resolve("ssh-says"), "/srv/backups/remoterpg-20261222.dump\n");
            Files.writeString(fake.resolve("discord"), "false\n");
        }

        /** After a restore a container starts as it was made, before the env file turned Discord off maybe. */
        @ParameterizedTest
        @ValueSource(strings = {"true", "", "false\n1:a", "false\n\nsmtp.example.com"})
        void fillsNoStageWhoseRunningAppCouldWriteToRealPeople(String setting) throws Exception {
            Files.writeString(fake.resolve("discord"), setting + "\n");

            Run run = run("./stage-refresh.sh");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains("run ./deploy-stage.sh first");
            assertThat(log("ssh.log")).isEmpty();
            assertThat(log("restore.log")).isEmpty();
        }

        /** It is started again too, and with production's data it may be told to use Google Drive. */
        @ParameterizedTest
        @ValueSource(strings = {"drive\n/srv/backups/stage", "/srv/backups", "/srv/backups/stage\n\n/srv/backups",
                "NONE", ""})
        void fillsNoStageWhoseBackupServiceCouldWriteAmongProductionsBackups(String madeWith) throws Exception {
            Files.writeString(fake.resolve("backup-made"), madeWith + "\n");

            Run run = run("./stage-refresh.sh");

            assertThat(run.exit()).isEqualTo(1);
            assertThat(run.err()).contains("backup service").contains("run ./deploy-stage.sh first");
            assertThat(log("ssh.log")).isEmpty();
            assertThat(log("restore.log")).isEmpty();
        }

        /**
         * Asked of real containers, which are never started: what counts is any folder for Google Drive, and what a
         * "compose run" left behind counts neither for nor against (one that still runs does, see below).
         */
        @ParameterizedTest
        @CsvSource(nullValues = "-", textBlock = """
                'GOOGLE_DRIVE_SET=', stage, -, 0
                'GOOGLE_DRIVE_SET=true', stage, -, 1
                'GOOGLE_DRIVE_SET=yes', stage, -, 1
                'GOOGLE_DRIVE_SET=', production, -, 1
                'GOOGLE_DRIVE_SET=', stage, production, 0
                -, -, stage, 1
                """)
        void asksTheBackupServicesContainerWhatItWasMadeWith(String drive, String folder, String leftBehind, int exit)
                throws Exception {
            List<String> ids = new ArrayList<>();
            try {
                if (folder != null) {
                    ids.add(container(folder, "-e", drive));
                }
                if (leftBehind != null) {
                    ids.add(container(leftBehind, "-l", "com.docker.compose.oneoff=True"));
                }
                Files.write(fake.resolve("backup-containers"), ids);

                Run run = run("./stage-refresh.sh");

                assertThat(run.exit()).as(run.err()).isEqualTo(exit);
                assertThat(log("restore.log")).hasSize(1 - exit);
            } finally {
                remove(ids);
            }
        }

        /** What a "compose run" started goes on with production's data as the service does, so it is asked too. */
        @ParameterizedTest
        @CsvSource({"production, 1", "stage, 0"})
        void asksWhatAComposeRunStartedWhileItRuns(String folder, int exit) throws Exception {
            List<String> ids = new ArrayList<>();
            try {
                ids.add(container("stage"));
                String running = container(folder, "-l", "com.docker.compose.oneoff=True", "--network", "none",
                        "--entrypoint", "tail");
                ids.add(running);
                realDocker("start", running);
                Files.write(fake.resolve("backup-containers"), ids);

                Run run = run("./stage-refresh.sh");

                assertThat(run.exit()).as(run.err()).isEqualTo(exit);
                assertThat(log("restore.log")).hasSize(1 - exit);
            } finally {
                remove(ids);
            }
        }

        /** Nothing makes Caddy anew, so the ports it opened when it was made stay so. Asked of real containers. */
        @ParameterizedTest
        @CsvSource({"127.0.0.1:80:80, 127.0.0.1:443:443, 0", "80:80, 443:443, 1", "127.0.0.1:80:80, 443:443, 1",
                "127.0.0.1:80:80, 0.0.0.0:443:443, 1"})
        void fillsNoStageItsNetworkReaches(String http, String https, int exit) throws Exception {
            List<String> ids = new ArrayList<>();
            try {
                ids.add(container("stage", "-p", http, "-p", https));
                Files.write(fake.resolve("caddy-containers"), ids);

                Run run = run("./stage-refresh.sh");

                assertThat(run.exit()).as(run.err()).isEqualTo(exit);
                assertThat(log("restore.log")).hasSize(1 - exit);
                assertThat(run.err().contains("run ./deploy-stage.sh first")).isEqualTo(exit == 1);
            } finally {
                remove(ids);
            }
        }

        /** Removes the containers, running or not, with the volumes their image had made for them. */
        private void remove(List<String> ids) throws Exception {
            for (String id : ids) {
                realDocker("rm", "-f", "-v", id);
            }
        }

        /** The arguments keep a container alive whose entrypoint is {@code tail}; the others are not started. */
        private String container(String folder, String... options) throws Exception {
            Path local = Files.createDirectories(dir.resolve("made").resolve(folder));
            List<String> command = new ArrayList<>(List.of("create", "-v", local + ":/backups/local"));
            command.addAll(List.of(options));
            command.add(TestcontainersConfiguration.POSTGRES.asCanonicalNameString());
            command.addAll(List.of("-f", "/dev/null"));
            return realDocker(command.toArray(String[]::new));
        }

        private String realDocker(String... arguments) throws Exception {
            List<String> command = new ArrayList<>(List.of("docker"));
            command.addAll(List.of(arguments));
            Process process = new ProcessBuilder(command).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            String out = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            assertThat(process.waitFor()).as(String.join(" ", command)).isZero();
            return out.strip();
        }

        private List<String> log(String name) throws IOException {
            Path log = fake.resolve(name);
            return Files.exists(log) ? Files.readAllLines(log) : List.of();
        }

        @Test
        void fetchesTheNewestBackup_withoutForwardingTheSshAgent() throws Exception {
            Run run = run("./stage-refresh.sh");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(log("ssh.log")).singleElement().asString()
                    .startsWith("-a -o ForwardAgent=no production ");
            assertThat(log("scp.log")).singleElement().asString()
                    .startsWith("-q -o ForwardAgent=no production:/srv/backups/remoterpg-20261222.dump ");
            assertThat(log("restore.log")).singleElement().asString().endsWith("/remoterpg-20261222.dump .env.stage");
        }

        /** What production's host sends, named or said, reaches the terminal as plain printable text only. */
        @Test
        void showsWhatProductionSendsAsPlainTextOnly() throws Exception {
            Files.writeString(fake.resolve("ssh-meanwhile"),
                    "printf 'Welcome\\033]0;title\\007 \\233back\\n' >&2\n");

            Run run = run("./stage-refresh.sh");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(run.err()).contains("Welcome]0;title back").doesNotContain("\u001b", "\u0007", "\u009b");
        }

        @ParameterizedTest
        @ValueSource(strings = {"/srv/backups/remoterpg-1.dump\u001b]0;x\u0007", "/srv/other/remoterpg-1.dump",
                "/srv/backups/../remoterpg-1.dump", "/srv/backups/sub/remoterpg-1.dump"})
        void takesOnlyABackupOfTheFolderAskedFor(String named) throws Exception {
            Files.writeString(fake.resolve("ssh-says"), named + "\n");

            Run run = run("./stage-refresh.sh");

            assertThat(run.exit()).isEqualTo(2);
            assertThat(run.err()).contains("Not a backup in /srv/backups").doesNotContain("\u001b");
            assertThat(run.out()).doesNotContain("Fetching");
            assertThat(log("scp.log")).isEmpty();
            assertThat(log("restore.log")).isEmpty();
        }

        @ParameterizedTest
        @CsvSource(delimiter = '|', value = {
                "-oProxyCommand=touch_x | /srv/backups | Not a host name",
                "production;id | /srv/backups | Not a host name",
                "production | /srv/backups'; touch x; echo ' | Not a plain folder name",
                "production | -rf | Not a plain folder name"})
        void refusesAHostOrFolderThatIsNotAPlainName(String host, String folder, String message) throws Exception {
            Files.writeString(work.resolve(".env.stage"), "COMPOSE_PROJECT_NAME=remoterpg-stage\n"
                    + "RRPG_DISCORD_ENABLED=false\nBACKUP_LOCAL_DIR=./backups/stage\nSTAGE_PROD_SSH=" + host
                    + "\nSTAGE_PROD_BACKUP_DIR=" + folder + "\nPUBLISH_ADDRESS=127.0.0.1\n");

            Run run = run("./stage-refresh.sh");

            assertThat(run.exit()).isEqualTo(2);
            assertThat(run.err()).contains(message);
            assertThat(log("ssh.log")).isEmpty();
            assertThat(log("restore.log")).isEmpty();
        }
    }

    /** docker-compose.yaml's app service: the management endpoints on the loopback port connected.sh asks, 8081. */
    @Test
    void composePutsTheManagementEndpointsOnALoopbackPortOfTheirOwn() throws IOException {
        Map<String, Object> compose = new Yaml().load(Files.readString(Path.of("docker-compose.yaml")));
        @SuppressWarnings("unchecked")
        Map<String, Object> app = (Map<String, Object>) ((Map<String, Object>) compose.get("services")).get("app");
        @SuppressWarnings("unchecked")
        Map<String, Object> environment = (Map<String, Object>) app.get("environment");

        assertThat(environment)
                .containsEntry("MANAGEMENT_SERVER_PORT", "8081")
                .containsEntry("MANAGEMENT_SERVER_ADDRESS", "127.0.0.1")
                .containsEntry("MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_INCLUDE", "health,connections");
        assertThat(app).doesNotContainKey("ports");
        assertThat(Files.readString(Path.of("connected.sh"))).contains("/dev/tcp/127.0.0.1/8081");
    }
}
