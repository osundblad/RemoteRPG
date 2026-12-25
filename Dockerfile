# 1) Build the Angular app
# Base images are pinned to a digest (the tag says which version), so a build makes the same image until they are
# changed here.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# The help page, the step-by-step guides and the terms of use build in the user guide, the guides (guides/) and the
# terms from the root of the source.
COPY USAGE.md /build/USAGE.md
COPY guides /build/guides
COPY TERMS.md /build/TERMS.md
# The sheet designer builds in the game systems' layout templates (systems/<system>/sheet layout.yaml).
COPY systems /build/systems
RUN npx ng build --configuration production

# 2) Build the Spring Boot jar with the Angular app served as static resources
FROM eclipse-temurin:25-jdk@sha256:a3004be8af9de358fb952d3535a3c3475d16d32430b9dff29f91a6fb8f9c8677 AS backend
WORKDIR /build
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN ./mvnw -q -B dependency:go-offline
COPY src src
# The sample tables offered to empty table projects (see pom.xml).
COPY systems systems
COPY --from=frontend /build/frontend/dist/frontend/browser src/main/resources/static
# The commit goes into the jar's build info too (see AppBuild). Declared just before it is used, so that a new commit
# does not download the dependencies again.
ARG GIT_COMMIT=unknown
RUN ./mvnw -q -B -DskipTests -Drrpg.commit="$GIT_COMMIT" package && mv target/RemoteRPG-*.jar /build/app.jar

# 3) Run
FROM eclipse-temurin:25-jre@sha256:daac5882d913911e9e6a8636545b89fa774963a97a2f18f57825d288246ff15a
# The commit this was built from (deploy.sh passes it): `docker inspect --format '{{index .Config.Labels "revision"}}'`
ARG GIT_COMMIT=unknown
LABEL revision=$GIT_COMMIT
# What could not be written to the database when the app stopped is saved in this folder, which docker-compose.yaml
# keeps in a volume of its own: a new volume gets the folder's owner, so the app may write there.
# The user's number is fixed, as the files in the volume belong to the number: a newer base image may not shift it.
RUN groupadd --system --gid 999 rrpg && useradd --system --uid 999 --gid 999 --create-home rrpg \
    && install -d -o rrpg -g rrpg -m 700 /var/lib/rrpg
USER rrpg
WORKDIR /app
COPY --from=backend /build/app.jar app.jar
EXPOSE 8080
# Use most of the container's memory for the heap (the default is a quarter), and exit at once when it runs out:
# a JVM that has run out of memory keeps going with broken threads, while one that exits is restarted (see
# docker-compose.yaml) and the players reconnect.
# Threads get 2 MB of stack rather than the default 1 MB (also the carrier threads the requests' virtual threads run
# on): room to spare for deep recursion such as the random tables' expressions, which their nesting limits keep within
# about half of 1 MB (see DiceExpression.TABLE_NESTING). Only the stack a thread uses is taken from memory.
# Every minute the JVM has glibc give the memory freed outside the heap back to the system (malloc_trim), so it does
# not stay held after a busy spell; with MALLOC_ARENA_MAX in docker-compose.yaml, which caps how many pools keep it.
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-XX:+ExitOnOutOfMemoryError", "-Xss2m", \
            "-XX:TrimNativeHeapInterval=60000", "-jar", "app.jar"]
