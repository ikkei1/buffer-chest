# syntax=docker/dockerfile:1
# The edge's image (docker build edge/): bufferchest-edge, its WebSockets on 8080 (and on 8443 over its own TLS, given
# --https: 8080 must then take port 80 of its address), Factorio players on UDP 34200-34299, the names and the
# certificate in /data.

FROM rust:1-trixie AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked && cp target/release/bufferchest-edge /bufferchest-edge

FROM gcr.io/distroless/cc-debian13
COPY --from=build /bufferchest-edge /bufferchest-edge
VOLUME /data
EXPOSE 8080 8443 34200-34299/udp
ENTRYPOINT ["/bufferchest-edge", "--http", "0.0.0.0:8080", "--ports", "34200-34299", "--names", "/data/names.json", "--tls-dir", "/data"]
