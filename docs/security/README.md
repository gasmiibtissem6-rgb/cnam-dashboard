# Sécurité — dépendances et risques acceptés

## Résultats npm audit

| Étape | Total | Critical | High | Moderate | Low |
|---|---|---|---|---|---|
| Avant (`audit-before.txt`) | 30 | 3 | 18 | 8 | 1 |
| Après `npm audit fix` + corrections manuelles | 18 | 2 | 1 | 15 | 0 |
| Production uniquement (`npm audit --omit=dev`) | 3 | 0 | 0 | 3 | 0 |

Corrections effectuées :
- `npm audit fix` (mises à jour non cassantes).
- Suppression de `zod` et `@hookform/resolvers`, inutilisés dans `src/`.
- `react-router-dom` 6 → 7 (open redirect GHSA-wrjc-x8rr-h8h6).
- `@vitest/coverage-v8` aligné sur vitest 3.2.7.
- Image de base épinglée `nginx:1.27-alpine` + `apk upgrade` (scan Trivy).

## Risques acceptés

| Paquet | Sévérité | Type | Justification | Action prévue |
|---|---|---|---|---|
| `tinypool` (via vitest) | Critical | dev | Exécuté uniquement pendant les tests, absent de l'image (seul `dist/` est copié dans nginx) | Migration vitest 5 |
| `@vitest/mocker` | Moderate | dev | Idem | Migration vitest 5 |
| `esbuild` (via vite) | Moderate | dev | Concerne uniquement le serveur `npm run dev` | Migration vite 8 |
| `typescript-eslint`, `minimatch`, `glob` | Moderate | dev | Outils de lint/build | Mise à jour lors de la migration ESLint |
| `postcss-selector-parser` | Moderate | dev | Build CSS uniquement | Mise à jour Tailwind |

## Politique de blocage dans le pipeline

| Outil | Règle bloquante |
|---|---|
| SonarQube | Quality Gate en échec → `abortPipeline: true` |
| OWASP Dependency-Check | CVSS ≥ 7 sur dépendances de production (`--failOnCVSS 7`, dev exclues) |
| Trivy | `--severity HIGH,CRITICAL --exit-code 1` sur les images `cnam-dashboard` et `cnam-db`, exceptions dans `.trivyignore` |
| Couverture | Échec si < 60 % sur la logique métier (`--coverage.thresholds.lines=60`) |
| gitleaks | Tout secret détecté |

Procédure d'exception : une vulnérabilité ne peut être ignorée (`.trivyignore` / suppression Dependency-Check) qu'avec l'identifiant CVE, la justification et la date de revue, validées par un second membre de l'équipe via PR.

## Gestion des secrets

- Aucun secret dans Git (vérifié par gitleaks).
- Jenkins : credentials (`withCredentials`, `set +x`).
- Kubernetes : Secret `cnam-dashboard-secret` créé hors Git ; `k8s/examples/secret.example.yaml` ne contient qu'un modèle.
- Grafana : mot de passe dans un Secret Kubernetes, accès uniquement par `port-forward`.
