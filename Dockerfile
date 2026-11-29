# syntax=docker/dockerfile:1
#
# One image with the whole app: the React UI (static files) served by the .NET API.
# Built in three stages; only the last one ends up in the image.
#
# Multi-arch without emulation: the two build stages run on the build machine's
# own CPU ($BUILDPLATFORM, x86 on a PC or GitHub runner). Only the .NET compile
# needs to know the target, and `dotnet publish -a` cross-compiles for it. The
# final stage has no RUN steps, so building it for arm64 needs no ARM emulator.
#
#   docker buildx build --platform linux/arm64,linux/amd64 -t <image> --push .

# ---------- Stage 1: build the React app ----------
# The output is plain HTML/JS/CSS, identical for every CPU.
FROM --platform=$BUILDPLATFORM node:22-alpine AS web
WORKDIR /src/web
# Copy only the package files first: this layer (npm ci, the slow part) is cached
# and reused until package.json or the lockfile changes, not on every code edit.
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---------- Stage 2: compile the API ----------
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS api
# Set by buildx for each target platform: "amd64" or "arm64".
ARG TARGETARCH
WORKDIR /src
# Same caching trick: restore NuGet packages from the project file alone first.
COPY global.json ./
COPY api/api.csproj api/
RUN dotnet restore api/api.csproj -a $TARGETARCH
COPY api/ api/
RUN dotnet publish api/api.csproj -a $TARGETARCH --no-restore -c Release -o /app

# ---------- Stage 3: the image that runs ----------
# The ASP.NET runtime only: no SDK, no Node, no source code. Smaller to pull onto
# a Pi, and less in it that could be exploited.
FROM mcr.microsoft.com/dotnet/aspnet:10.0
# Links the image on GitHub Container Registry to this repo (shown on the package page).
LABEL org.opencontainers.image.source="https://github.com/mferraro23/homelab-control-center"
WORKDIR /app
COPY --from=api /app ./
COPY --from=web /src/web/dist ./wwwroot
# Run as the image's built-in unprivileged "app" user, not root.
USER $APP_UID
# .NET 8+ images listen on 8080 by default (ASPNETCORE_HTTP_PORTS).
EXPOSE 8080
ENTRYPOINT ["dotnet", "api.dll"]
