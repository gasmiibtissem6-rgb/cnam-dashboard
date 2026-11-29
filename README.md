# CNAM Dashboard

Tableau de bord web de la CNAM (assurés, prestataires, administrateurs) industrialisé avec une chaîne DevSecOps complète :
Jenkins → SonarQube → Nexus → Docker/Trivy → Kubernetes (Minikube) → Prometheus/Grafana.

## Stack

| Couche | Technologie |
|---|---|
| Front-end | React 18, TypeScript, Vite, Tailwind, shadcn/ui |
| Back-end / BD | Supabase (PostgreSQL, Auth, Edge Functions, RLS) ; PostgreSQL `cnam-db` dans le cluster (même schéma) |
| Tests | Vitest, Testing Library (rapports JUnit + couverture lcov) |
| Conteneur | Docker multi-stage → `nginx:1.27-alpine` |
| CI/CD | Jenkins (Jenkinsfile déclaratif), GitHub Actions (contrôle des PR) |
| Qualité / sécurité | SonarQube + Quality Gate, Trivy, OWASP Dependency-Check, gitleaks |
| Artéfacts | Nexus (archive `dist` versionnée) |
| Déploiement | Kubernetes / Minikube (Deployment, Service NodePort, ConfigMap, Secret) |
| Supervision | kube-prometheus-stack (Prometheus, Grafana, Alertmanager), nginx-prometheus-exporter |

## Arborescence utile

```
Jenkinsfile                 Pipeline CI/CD
Dockerfile, nginx.conf      Image de production
docker/40-runtime-env.sh    Génère /env.js au démarrage (configuration externe)
docker/db/Dockerfile        Image PostgreSQL avec le schéma (supabase/migrations)
docker-compose.yml          Exécution locale (application + base)
.trivyignore                Exceptions Trivy justifiées (procédure dans docs/security)
k8s/                        Manifests Kubernetes (k8s/examples = modèles, non appliqués)
monitoring/                 ServiceMonitor, règles d'alerte, dashboard Grafana provisionné
monitoring/helm/values.yaml Valeurs Helm de kube-prometheus-stack (ressources)
monitoring/grafana/         Export du dashboard DevSecOps
scripts/mac-setup.sh        Installation du poste Jenkins/Minikube (macOS)
src/test/                   Tests unitaires et d'intégration UI
tests/db/                   Tests d'intégration base de données
docs/RUNBOOK.md             Installation, exploitation, diagnostic, rollback
docs/security/              Rapports npm audit et risques acceptés
```

## Démarrage rapide

### En développement
```bash
npm ci
npm run dev          # http://localhost:8080
```
Créer un fichier `.env.local` avec `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY`.

### Avec Docker Compose
```bash
cp .env.example .env     # puis renseigner les valeurs
docker compose up -d --build
curl http://localhost:3000/healthz
```

### Sur Minikube
Voir [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Tests

| Commande | Rôle | Rapport |
|---|---|---|
| `npm run test:unit` | Tests unitaires | `reports/junit-unit.xml` |
| `npm run test:integration` | Tests d'intégration UI (routes protégées) | `reports/junit-integration.xml` |
| `npm run test:db` | Tests d'intégration base de données (PostgreSQL + migrations, RLS) — nécessite `DATABASE_URL` | `reports/junit-db-integration.xml` |
| `npm run test:coverage` | Couverture de la logique métier (seuil bloquant 60 %) | `coverage/lcov.info` |

Tests base de données en local :
```bash
docker run -d --name cnam-pg-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:15-alpine
DATABASE_URL=postgres://postgres:test@localhost:55432/postgres npm run test:db
```

## Configuration

Aucune valeur n'est figée dans l'image : la même image sert tous les environnements.

| Variable | Source Kubernetes | Sensible |
|---|---|---|
| `SUPABASE_URL` | ConfigMap `cnam-dashboard-config` | Non |
| `SUPABASE_PUBLISHABLE_KEY` | Secret `cnam-dashboard-secret` | Oui (jamais commitée) |
| `POSTGRES_PASSWORD` | Secret `cnam-db-secret` | Oui (jamais commité) |

## Stratégie Git

`feature/*` ou `fix/*` → PR vers `develop` → PR `develop` → `main`.
Le déploiement Kubernetes n'est déclenché que depuis `main`.
Versions : `main` → `1.0.0-<build>` (Nexus `cnam-releases`), autres branches → `1.0.0-SNAPSHOT-<build>` (Nexus `cnam-snapshots`). Les livraisons figées sont taguées (`v1.0.0`).

## Documentation

- [Runbook d'exploitation](docs/RUNBOOK.md)
- [Sécurité et risques acceptés](docs/security/README.md)
- [Manuel fonctionnel](docs/CNAM_Dashboard_System_Manual.md)
