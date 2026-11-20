# 1) Build the Angular app
FROM node:24-alpine AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# The help page builds in the user guide from the root of the source.
COPY USAGE.md /build/USAGE.md
RUN npx ng build --configuration production

# 2) Build the Spring Boot jar with the Angular app served as static resources
FROM eclipse-temurin:25-jdk AS backend
WORKDIR /build
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN ./mvnw -q -B dependency:go-offline
COPY src src
# The sample tables offered to empty table projects (see pom.xml).
COPY systems systems
COPY --from=frontend /build/frontend/dist/frontend/browser src/main/resources/static
RUN ./mvnw -q -B -DskipTests package && mv target/RemoteRPG-*.jar /build/app.jar

# 3) Run
FROM eclipse-temurin:25-jre
RUN useradd --system --create-home rrpg
USER rrpg
WORKDIR /app
COPY --from=backend /build/app.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
