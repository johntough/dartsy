FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app

COPY pom.xml .
COPY src ./src
RUN mvn package -DskipTests

FROM eclipse-temurin:21-jre

# Create a custom user with UID 1234 and GID 1234
RUN groupadd -g 1234 customgroup && \
    useradd -m -u 1234 -g customgroup customuser

RUN mkdir -p /data && chmod 777 /data && chown customuser:customgroup /data

# Switch to the custom user
USER customuser

WORKDIR /app

COPY --from=build /app/target/dartsapp-authentication-service-0.0.1-SNAPSHOT.jar /app/dartsapp-authentication-service-0.0.1-SNAPSHOT.jar

EXPOSE 8080

CMD ["java", "-jar", "/app/dartsapp-authentication-service-0.0.1-SNAPSHOT.jar"]