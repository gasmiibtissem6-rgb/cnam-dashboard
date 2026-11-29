# Runbook d'exploitation — CNAM Dashboard

## 1. Prérequis

| Outil | Version testée | Rôle |
|---|---|---|
| Node.js / npm | 22.x / 10.x | Build et tests |
| Docker | 24+ | Images |
| Minikube | 1.33+ | Cluster local |
| kubectl | 1.30+ | Déploiement |
| Helm | 3.x | Supervision |
| Jenkins | LTS, agent étiqueté `docker-mac` | CI/CD |
| SonarQube | `http://localhost:9000` | Qualité |
| Nexus | `http://localhost:8082` | Artéfacts |
| Trivy | 0.5x | Scan d'image |
| gitleaks | 8.x | Détection de secrets |
| OWASP Dependency-Check | 10.x+ | Scan des dépendances |

Installation sur le Mac Jenkins : `brew install trivy gitleaks dependency-check helm minikube kubectl`.

### Credentials Jenkins (Manage Jenkins → Credentials)

| ID | Type | Usage |
|---|---|---|
| `nexus-credentials` | Username/password | Publication Nexus (`cnam-releases`, `cnam-snapshots`) |
| `dockerhub-credentials` | Username/password (token Docker Hub) | Publication des images |
| `cnam-supabase-publishable-key` | Secret text | Création du Secret Kubernetes |
| `cnam-db-password` | Secret text | Secret Kubernetes de la base PostgreSQL |
| `nvd-api-key` | Secret text | OWASP Dependency-Check (clé gratuite sur nvd.nist.gov) |
| `sonar-token-cnam` | Secret text | Token SonarQube (analyse + Quality Gate) |
| Serveur `SonarQube-CNAM` | Configuration SonarQube Jenkins | URL du serveur |

### Dépôts Nexus (type *raw hosted*)

| Dépôt | Contenu |
|---|---|
| `cnam-releases` | Builds de `main` : `1.0.0-<build>` |
| `cnam-snapshots` | Autres branches : `1.0.0-SNAPSHOT-<build>` |

## 2. Installation initiale (une seule fois)

Automatisée par `./scripts/mac-setup.sh` (outils, Minikube + stockage, dépôts Nexus, supervision). Le détail ci-dessous correspond à ce que fait le script.

```bash
minikube start --cpus=4 --memory=6g
```

Secrets (jamais dans Git ; Jenkins les recrée à chaque déploiement depuis ses credentials) :
```bash
kubectl create secret generic cnam-dashboard-secret \
  --from-literal=SUPABASE_PUBLISHABLE_KEY='<clé>'
kubectl create secret generic cnam-db-secret \
  --from-literal=POSTGRES_PASSWORD='<mot de passe>'
```

Supervision :
```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo update
helm upgrade --install monitoring prometheus-community/kube-prometheus-stack \
  -n monitoring --create-namespace -f monitoring/helm/values.yaml
kubectl apply -f monitoring/   # ServiceMonitor, alertes, dashboard (les sous-dossiers ne sont pas appliqués)
```

## 3. Déploiement

Automatique : tout merge sur `main` exécute le pipeline Jenkins jusqu'au stage *Deploy Kubernetes*.

Manuel :
```bash
eval $(minikube docker-env)
docker build -t cnam-dashboard:main .
docker build -f docker/db/Dockerfile -t cnam-db:1.0.0 .
kubectl apply -f k8s/
kubectl rollout status statefulset/cnam-db --timeout=180s
kubectl rollout status deployment/cnam-dashboard --timeout=180s
minikube service cnam-dashboard --url
```

## 4. Vérification (smoke tests)

```bash
URL=$(minikube service cnam-dashboard --url | head -1)
curl -fsS "$URL/healthz"                       # 1. santé : "ok"
curl -fsS "$URL/env.js" | grep SUPABASE_URL     # 2. configuration injectée
curl -fsS "$URL/" | grep -q '<div id="root">'   # 3. application servie
kubectl exec cnam-db-0 -- psql -U postgres -d cnam -c '\dt'   # 4. schéma BD présent
```

État attendu :
```bash
kubectl get pods -l app=cnam-dashboard    # 2 pods, 2/2 Running
kubectl get svc cnam-dashboard            # NodePort 30080
kubectl get statefulset,pvc               # cnam-db 1/1, PVC data-cnam-db-0 Bound
```

## 5. Retour arrière (rollback)

Chaque build Jenkins produit une image `cnam-dashboard:main-<BUILD_NUMBER>` ; Kubernetes garde les 5 dernières révisions.

```bash
kubectl rollout history deployment/cnam-dashboard
kubectl rollout undo deployment/cnam-dashboard                 # révision précédente
kubectl rollout undo deployment/cnam-dashboard --to-revision=N # révision précise
kubectl rollout status deployment/cnam-dashboard
```

Rollback Docker Compose : `docker tag cnam-dashboard:main-<N> cnam-dashboard:local && docker compose up -d`.

## 6. Diagnostic

| Symptôme | Commande | Cause fréquente |
|---|---|---|
| Pod `CrashLoopBackOff` | `kubectl logs <pod> -c cnam-dashboard` | `SUPABASE_URL is required` → ConfigMap/Secret absent |
| Pod `CreateContainerConfigError` | `kubectl describe pod <pod>` | Secret `cnam-dashboard-secret` non créé |
| Pod `ErrImageNeverPull` | `minikube image ls \| grep cnam` | Image non chargée dans Minikube |
| `cnam-db-0` en `Pending` | `kubectl describe pvc data-cnam-db-0` | Pas de StorageClass : `minikube addons enable storage-provisioner` |
| `cnam-db-0` `CreateContainerConfigError` | `kubectl describe pod cnam-db-0` | Secret `cnam-db-secret` non créé |
| Pod `1/2 Ready` | `kubectl logs <pod> -c nginx-exporter` | `stub_status` inaccessible |
| Page blanche | Console navigateur, `curl $URL/env.js` | Mauvaise valeur Supabase |
| Cible Prometheus absente | `kubectl get servicemonitor -n monitoring` | Label `release: monitoring` manquant |
| Quality Gate en échec | Rapport SonarQube | Couverture / code smells |
| Trivy bloque | Rapport du stage Trivy | CVE HIGH/CRITICAL dans l'image de base |

Accès aux interfaces (non exposées publiquement) :
```bash
kubectl port-forward -n monitoring svc/monitoring-kube-prometheus-prometheus 9090
kubectl port-forward -n monitoring svc/monitoring-grafana 3001:80
kubectl get secret -n monitoring monitoring-grafana -o jsonpath="{.data.admin-password}" | base64 -d
```

## 7. Sauvegarde

- Code, manifests, configuration : Git.
- Artéfacts : Nexus (`cnam-releases`), images versionnées `main-<BUILD_NUMBER>`.
- Données de production : base Supabase hébergée (sauvegardes quotidiennes Supabase).
- Base du cluster (`cnam-db`) : volume persistant `data-cnam-db-0`. Sauvegarde / restauration :
  ```bash
  kubectl exec cnam-db-0 -- pg_dump -U postgres -d cnam > backup-$(date +%F).sql
  kubectl exec -i cnam-db-0 -- psql -U postgres -d cnam < backup-AAAA-MM-JJ.sql
  ```
- Schéma reproductible à l'identique via `supabase/migrations/` (image `docker/db/Dockerfile`).
- Dashboards Grafana : `monitoring/dashboards/cnam-dashboard.json` (application, provisionné automatiquement) et `monitoring/grafana/cnam-devsecops-dashboard.json` (export de la supervision DevSecOps) ;, provisionné automatiquement par `monitoring/grafana-dashboard-configmap.yaml` (réimport manuel possible : Grafana → Dashboards → Import).

## 8. Supervision et alertes

| Alerte | Condition | Test |
|---|---|---|
| `CnamDashboardDown` | 0 réplica disponible pendant 1 min | `kubectl scale deployment cnam-dashboard --replicas=0` |
| `CnamDashboardHighMemory` | > 200 MB pendant 2 min | — |

## 9. Limites connues

- Le front-end utilise l'API Supabase hébergée (authentification, Edge Functions, stockage). La base `cnam-db` du cluster porte le même schéma (mêmes migrations) mais n'est pas interrogée directement par le navigateur.
- Minikube utilise les images chargées localement (`imagePullPolicy: Never`) ; les mêmes images versionnées sont publiées sur Docker Hub.
- Vulnérabilités résiduelles limitées aux dépendances de développement (voir `docs/security/README.md`).
- Jenkins, SonarQube, Nexus et Minikube tournent sur un seul poste (pas de haute disponibilité).
