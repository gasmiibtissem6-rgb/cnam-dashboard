# CNAM database image: PostgreSQL + the project schema (supabase/migrations).
# Build from the repository root:  docker build -f docker/db/Dockerfile -t cnam-db:1.0.0 .
FROM postgres:15-alpine

RUN apk upgrade --no-cache

# Executed once, in alphabetical order, when the data volume is empty.
COPY supabase/test/00_supabase_stub.sql /docker-entrypoint-initdb.d/00_supabase_stub.sql
COPY supabase/migrations/*.sql /docker-entrypoint-initdb.d/

ENV POSTGRES_DB=cnam

HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD pg_isready -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB}" || exit 1
