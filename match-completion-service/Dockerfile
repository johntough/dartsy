FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app

COPY pom.xml .
COPY src ./src
RUN mvn package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app

COPY --from=build /app/target/dartsapp-match-completion-service-0.0.1-SNAPSHOT.jar /app/dartsapp-match-completion-service-0.0.1-SNAPSHOT.jar

EXPOSE 3001

CMD ["java", "-jar", "/app/dartsapp-match-completion-service-0.0.1-SNAPSHOT.jar"]