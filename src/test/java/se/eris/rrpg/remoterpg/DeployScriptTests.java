package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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
 * docker-compose.yaml puts that endpoint where connected.sh asks it, and only there. deploy-production.sh, run as on
 * the owner's machine with a stand-in for ssh, tags what the server deployed from what it knows itself.
 */
class DeployScriptTests {

    /** The stand-in for docker: records its arguments, answers the app's endpoint in turn, and Caddy's Caddyfile. */
    private static final String FAKE_DOCKER = """
            #!/bin/sh
            printf '%s\\n' "$*" >> "$FAKE_DIR/docker.log"
            case "$*" in
              *"exec -T app"*)
                n=$(cat "$FAKE_DIR/asked" 2>/dev/null || echo 0)
                n=$((n + 1))
                echo "$n" > "$FAKE_DIR/asked"
                answer="$FAKE_DIR/answer-$n"
                [ -f "$answer" ] || answer="$FAKE_DIR/answer"
                if [ "$(cat "$answer")" = FAIL ]; then exit 1; fi
                cat "$answer" ;;
              *"exec -T caddy cat /etc/caddy/Caddyfile"*) cat Caddyfile ;;
            esac
            exit 0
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
        bin.resolve("docker").toFile().setExecutable(true);
        Files.writeString(bin.resolve("ssh"), FAKE_SSH);
        bin.resolve("ssh").toFile().setExecutable(true);
        // An empty git configuration, so that the tests run the same whatever the computer's own says
        Files.writeString(dir.resolve("gitconfig"), "");
        work = Files.createDirectories(dir.resolve("work"));
        for (String file : List.of("deploy.sh", "deploy-production.sh", "connected.sh", "Caddyfile")) {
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
        private static final String SSH = "-n -T -a -x -o ClearAllForwardings=yes -o ForwardAgent=no"
                + " -o PermitLocalCommand=no -- myserver cd '/srv/app' && git pull -q --ff-only && ./deploy.sh ";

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

        /** The tag records main as GitHub has it, not what this checkout has on top of it. */
        @Test
        void tagsMainAsOnGitHubNotThisCheckout() throws Exception {
            String main = main();
            git("commit", "-q", "--allow-empty", "-m", "Not pushed");

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(tags()).startsWith(main + "\trefs/tags/deployed-");
            assertThat(run("git", "tag", "--list").out()).as("no tag left here").isEmpty();
        }

        /** Another ref ending in refs/heads/main is not main. */
        @Test
        void readsMainItselfAmongRefsEndingLikeIt() throws Exception {
            String main = main();
            git("commit", "-q", "--allow-empty", "-m", "Elsewhere");
            git("push", "-q", "origin", "HEAD:refs/heads/x/refs/heads/main");

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(tags()).startsWith(main + "\trefs/tags/deployed-");
        }

        /** What the server prints reaches this terminal as plain text: no escape sequences. */
        @Test
        void showsWhatTheServerSaysWithoutControlCharacters() throws Exception {
            Files.writeString(fake.resolve("ssh-says"), "Deployed\u001b]1337;SetMark\u0007 abc\r\n");

            Run run = run("./deploy-production.sh", "myserver", "/srv/app");

            assertThat(run.exit()).as(run.err()).isZero();
            assertThat(run.out()).contains("Deployed]1337;SetMark abc\n").doesNotContain("\u001b", "\u0007", "\r");
        }

        @ParameterizedTest
        @CsvSource(delimiter = '|', value = {
                "-oProxyCommand=touch%20pwned | /srv/app | Not a host name",
                "my server                    | /srv/app | Not a host name",
                "myserver                     | /srv/app';touch pwned;' | Not a plain folder name",
                "myserver                     | /srv/$(id) | Not a plain folder name"})
        void refusesAHostOrFolderThatIsNotAPlainName(String host, String folder, String message) throws Exception {
            Run run = run("./deploy-production.sh", host, folder);

            assertThat(run.exit()).isEqualTo(2);
            assertThat(run.err()).contains(message);
            assertThat(ssh()).isEmpty();
            assertThat(tags()).isEmpty();
        }

        @Test
        void tagsNothingWhenTheDeployFails() throws Exception {
            Files.writeString(fake.resolve("ssh-exit"), "1");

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
