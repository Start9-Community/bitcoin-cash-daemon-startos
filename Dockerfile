# ── Build ───────────────────────────────────────────────────────────
# Cross-compiled with pure Go (CGO_ENABLED=0), so this stage runs natively on
# the builder and never needs QEMU, whatever the target arch.
FROM --platform=$BUILDPLATFORM golang:1.27-bookworm AS bchd-build

# Redeclared without a default on purpose: giving a predefined build arg a value
# shadows the one buildx injects, so `ARG TARGETARCH=amd64` would pin every target
# to an amd64 binary.
ARG TARGETOS
ARG TARGETARCH

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /build/bchd
COPY upstream-project/ ./
COPY patches/ /patches/
RUN git apply /patches/*.patch
RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -o /usr/local/bin/bchd . && \
    CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -o /usr/local/bin/bchctl ./cmd/bchctl

# ── Runtime ─────────────────────────────────────────────────────────
FROM debian:stable-slim

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ca-certificates \
        netcat-openbsd \
        e2fsprogs \
        stunnel4 \
        util-linux && \
    rm -rf /var/lib/apt/lists/*

COPY --from=bchd-build /usr/local/bin/bchd /usr/local/bin/
COPY --from=bchd-build /usr/local/bin/bchctl /usr/local/bin/
COPY --from=bchd-build /build/bchd/LICENSE /usr/share/doc/bchd/copyright

RUN mkdir -p /data
VOLUME /data
EXPOSE 8332 8333 8334 8335

ENTRYPOINT ["bchd"]
