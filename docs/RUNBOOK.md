# Runbook d'exploitation — CNAM Dashboard

## 1. Prérequis

| Outil | Version testée | Rôle |
|---|---|---|
| Node.js / npm | 22.x / 10.x | Build et tests |
| Docker | 24+ | Images |
| Minikube | 1.33+ | Cluster local |
| kubectl | 1.30+ | Déploiement |
| Helm | 3.x | Supervision |
| Jenkins | LTS, agent `docker-agent` | CI/CD |
| SonarQube | `http://localhost:9000` | Qualité |
| Nexus | `http://localhost:8082` | Artéfacts |
| Trivy | 0.5x | Scan d'image |

### Credentials Jenkins (Manage Jenkins → Credentials)

| ID | Type | Usage |
|---|---|---|
| `nexus-credentials` | Username/password | Publication Nexus |
| `cnam-supabase-url` | Secret text | Smoke tests / compose |
| `cnam-supabase-publishable-key` | Secret text | Création du Secret Kubernetes |
| Serveur `SonarQube-CNAM` | Token Sonar | Analyse + Quality Gate |

## 2. Installation initiale (une seule fois)

```bash
minikube start --cpus=4 --memory=6g
```

Secret applicatif (jamais dans Git) :
```bash
kubectl create secret generic cnam-dashboard-secret \
  --from-literal=SUPABASE_PUBLISHABLE_KEY='<clé>'
```

Supervision :
```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo update
helm install monitoring prometheus-community/kube-prometheus-stack -n monitoring --create-namespace
kubectl apply -f monitoring/
```

## 3. Déploiement

Automatique : tout merge sur `main` exécute le pipeline Jenkins jusqu'au stage *Deploy Kubernetes*.

Manuel :
```bash
eval $(minikube docker-env)
docker build -t cnam-dashboard:main .
kubectl apply -f k8s/
kubectl rollout status deployment/cnam-dashboard --timeout=180s
minikube service cnam-dashboard --url
```

## 4. Vérification (smoke tests)

```bash
URL=$(minikube service cnam-dashboard --url | head -1)
curl -fsS "$URL/healthz"                       # 1. santé : "ok"
curl -fsS "$URL/env.js" | grep SUPABASE_URL     # 2. configuration injectée
curl -fsS "$URL/" | grep -q '<div id="root">'   # 3. application servie
```

État attendu :
```bash
kubectl get pods -l app=cnam-dashboard    # 2 pods, 2/2 Running
kubectl get svc cnam-dashboard            # NodePort 30080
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
- Données : base Supabase hébergée (sauvegardes quotidiennes Supabase) ; schéma reproductible via `supabase/migrations/`.
- Dashboard Grafana : `monitoring/grafana-dashboard.json` (réimport : Grafana → Dashboards → Import).

## 8. Supervision et alertes

| Alerte | Condition | Test |
|---|---|---|
| `CnamDashboardDown` | 0 réplica disponible pendant 1 min | `kubectl scale deployment cnam-dashboard --replicas=0` |
| `CnamDashboardHighMemory` | > 200 MB pendant 2 min | — |

## 9. Limites connues

- La base de données est le service Supabase hébergé, pas un pod du cluster.
- Images chargées localement dans Minikube (`imagePullPolicy: Never`) ; pas encore de registre distant.
- Vulnérabilités résiduelles limitées aux dépendances de développement (voir `docs/security/README.md`).
- Jenkins, SonarQube, Nexus et Minikube tournent sur un seul poste (pas de haute disponibilité).
