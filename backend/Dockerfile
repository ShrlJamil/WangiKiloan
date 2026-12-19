# syntax=docker/dockerfile:1

# Tahap pengembangan: toolchain Go untuk `go run .` lewat volume Compose.
FROM golang:1.23-alpine AS dev
WORKDIR /src
EXPOSE 8080
CMD ["go", "run", "."]

FROM golang:1.23-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/wangikiloan .

# Image yang sama dipakai dua konfigurasi live; bedanya hanya PRODUCT_CONFIG
# dan basis datanya.
FROM alpine:3.20 AS runtime
RUN apk add --no-cache ca-certificates tzdata \
    && adduser -D -H app
WORKDIR /app
COPY --from=build /out/wangikiloan /app/wangikiloan
USER app
EXPOSE 8080
ENTRYPOINT ["/app/wangikiloan"]
