FROM eclipse-temurin:25.0.5.1_2-jdk-jammy@sha256:43d6f1775a0660b561c1c42edfdf8538a89672a040961acb3730c3ccc53c53de AS builder

RUN apt-get update && \
    apt-get install -y maven && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pom.xml ./
RUN mvn dependency:resolve -B

COPY src ./src

RUN mvn clean package -Dmaven.test.skip=true


FROM eclipse-temurin:25.0.5.1_2-jre-noble@sha256:2ec98aa522c472deadfd2b7c5b39bca680e33ef522a53a72f10789bdf89a6bb5

# Apply Ubuntu security updates only to installed binaries from these source packages.
RUN set -efu; \
    apt-get update; \
    apt-get install -y curl; \
    apt-get install -y --only-upgrade perl-base perl perl-modules-5.38 libperl5.38t64; \
    perl_version="$(dpkg-query -W -f='${Version}' perl-base)"; \
    dpkg --compare-versions "$perl_version" ge 5.38.2-3.2ubuntu0.4; \
    upgrade_source() { \
        source_package="$1"; \
        minimum="$2"; \
        inventory="$(dpkg-query -W -f='${db:Status-Status} ${binary:Package} ${source:Package}\n')"; \
        packages="$(printf '%s\n' "$inventory" | while read -r status package source; do \
            if [ "$status" = installed ] && [ "$source" = "$source_package" ]; then \
                printf '%s\n' "$package"; \
            fi; \
        done)"; \
        if [ -z "$packages" ]; then return 0; fi; \
        apt-get install -y --only-upgrade $packages; \
        for package in $packages; do \
            installed="$(dpkg-query -W -f='${Version}' "$package")"; \
            if ! dpkg --compare-versions "$installed" ge "$minimum"; then \
                printf >&2 '%s: installed version %s is below security minimum %s\n' "$package" "$installed" "$minimum"; \
                exit 1; \
            fi; \
        done; \
    }; \
    upgrade_source expat 2.6.1-2ubuntu0.8; \
    upgrade_source openssl 3.0.13-0ubuntu3.18; \
    upgrade_source cyrus-sasl2 2.1.28+dfsg1-5ubuntu3.2; \
    upgrade_source util-linux 2.39.3-9ubuntu6.7; \
    set +f; \
    rm -rf /var/lib/apt/lists/*

RUN groupadd -r millete -g 1001 && \
    useradd -r -g millete -u 1001 millete

WORKDIR /app

COPY --from=builder --chown=millete:millete /app/target/*.jar app.jar

USER millete

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -f http://localhost:8080/actuator/health || exit 1

ENTRYPOINT ["java", "-jar", "app.jar"]
