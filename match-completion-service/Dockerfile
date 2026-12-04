# syntax=docker/dockerfile:1
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app

COPY pom.xml .
COPY src ./src
# The Maven repository is a BuildKit cache that persists between builds and is shared with the other Java service,
# so dependencies are only downloaded when they change. It isn't part of the image.
RUN --mount=type=cache,id=maven-repo,target=/root/.m2 mvn -B package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app

COPY --from=build /app/target/dartsapp-match-completion-service-0.0.1-SNAPSHOT.jar /app/dartsapp-match-completion-service-0.0.1-SNAPSHOT.jar

EXPOSE 3001

CMD ["java", "-jar", "/app/dartsapp-match-completion-service-0.0.1-SNAPSHOT.jar"]