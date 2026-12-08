FROM mcr.microsoft.com/devcontainers/typescript-node:24
SHELL ["/bin/bash", "-c"]
RUN apt update && apt install -y curl tar gzip libc++-dev unzip

# For simplicity's sake we install a compatible version of bb straight from its release.
ARG BB_VERSION=6.1.0
RUN mkdir -p /bb && curl -fsSL "https://github.com/AztecProtocol/aztec-packages/releases/download/v${BB_VERSION}/barretenberg-$(dpkg --print-architecture)-linux.tar.gz" | tar xz -C /bb
ENV PATH="/bb:$PATH"
