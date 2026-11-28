# Stage 1 : compiler gosu avec une version récente de Go
FROM golang:1.27.4-alpine AS gosu-builder

RUN apk add --no-cache git

RUN git clone --depth 1 --branch 1.20 \
    https://github.com/tianon/gosu.git /src/gosu

WORKDIR /src/gosu

RUN CGO_ENABLED=0 go build \
    -trimpath \
    -ldflags="-s -w" \
    -o /gosu .

# Stage 2 : image PostgreSQL
FROM postgres:15-alpine

# Corriger les vulnérabilités Alpine
RUN apk upgrade --no-cache

# Remplacer gosu vulnérable
COPY --from=gosu-builder /gosu /usr/local/bin/gosu

# Initialisation de la base CNAM
COPY supabase/test/00_supabase_stub.sql /docker-entrypoint-initdb.d/00_supabase_stub.sql
COPY supabase/migrations/*.sql /docker-entrypoint-initdb.d/

ENV POSTGRES_DB=cnam

HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD pg_isready -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB}" || exit 1