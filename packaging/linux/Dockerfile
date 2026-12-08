# The Linux build machine for a Mac (or any computer with Docker): make bundle-linux and make release-linux build in
# it when they do not run on Linux (scripts/release/linux-build.sh). Built for x86_64 (linux/amd64) or ARM64
# (linux/arm64, ARCH=aarch64 make release-linux-setup). Ubuntu 22.04, as in the Release workflow: an
# AppImage runs on systems at least as new as the one it was built on. Made by make release-linux-setup.
# --build-arg BASE=public.ecr.aws/ubuntu/ubuntu:22.04 when Docker Hub refuses the pull (rate limit)
ARG BASE=ubuntu:22.04
FROM ${BASE}

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential ca-certificates curl file git xz-utils patchelf \
      libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev \
      flatpak flatpak-builder desktop-file-utils elfutils \
    && rm -rf /var/lib/apt/lists/*

# Node.js 22 (the app's minimum), for the image's processor (TARGETARCH, set by docker build --platform)
ARG NODE_VERSION=22.23.5
ARG TARGETARCH
RUN case "$TARGETARCH" in arm64) arch=arm64 ;; *) arch=x64 ;; esac \
    && curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-${arch}.tar.xz" \
      | tar -xJ -C /usr/local --strip-components=1

# Rust: rustup installs the toolchain pinned in rust-toolchain.toml at the first build
ENV RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo PATH=/usr/local/cargo/bin:$PATH
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none

# The Flatpak runtime (about 1 GB), in the image so that each build does not fetch it; for the user, as
# scripts/flatpak.sh uses it. The build context is packaging/.
COPY flatpak/com.skitchcraft.SkitchCraft.yml /tmp/manifest.yml
RUN flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo \
    && v=$(sed -n 's/^runtime-version: "\(.*\)"/\1/p' /tmp/manifest.yml) \
    && flatpak install --user -y --noninteractive flathub "org.gnome.Platform//$v" "org.gnome.Sdk//$v"

WORKDIR /src
