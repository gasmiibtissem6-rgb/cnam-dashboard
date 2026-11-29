#!/usr/bin/env bash
# One-time setup of the Mac that runs Jenkins + Minikube for CNAM Dashboard.
# Idempotent: safe to run several times.
#
# Usage (from the repository root, on the Mac):
#   ./scripts/mac-setup.sh
#
# Does:  1. installs the CLI tools      2. starts Minikube + storage
#        3. creates the Nexus repos     4. installs Prometheus/Grafana + CNAM alerts/dashboard
# Then prints the remaining manual steps (Jenkins credentials, webhook).

set -euo pipefail

NEXUS_URL="${NEXUS_URL:-http://localhost:8082}"
step() { printf '\n\033[1;34m==> %s\033[0m\n' "$1"; }
ok()   { printf '\033[1;32m    OK\033[0m %s\n' "$1"; }
warn() { printf '\033[1;33m    !!\033[0m %s\n' "$1"; }

cd "$(dirname "$0")/.."

# ---------------------------------------------------------------------------
step "1/4 Outils (Homebrew)"
command -v brew >/dev/null || { echo "Homebrew requis : https://brew.sh"; exit 1; }
for tool in gitleaks dependency-check trivy helm minikube kubectl; do
  formula="$tool"
  [ "$tool" = "kubectl" ] && formula="kubernetes-cli"
  if command -v "$tool" >/dev/null; then
    ok "$tool deja installe"
  else
    brew install "$formula"
    ok "$tool installe"
  fi
done

# ---------------------------------------------------------------------------
step "2/4 Minikube + stockage persistant"
if minikube status >/dev/null 2>&1; then
  ok "Minikube demarre"
else
  minikube start --cpus=4 --memory=6g
  ok "Minikube demarre"
fi
minikube addons enable storage-provisioner >/dev/null
minikube addons enable default-storageclass >/dev/null
ok "storage-provisioner active ($(kubectl get storageclass -o name | head -1))"

# ---------------------------------------------------------------------------
step "3/4 Depots Nexus (raw hosted)"
if curl -fsS --max-time 5 "$NEXUS_URL/service/rest/v1/status" >/dev/null 2>&1; then
  read -r -p "    Utilisateur admin Nexus [admin] : " NEXUS_ADMIN
  NEXUS_ADMIN="${NEXUS_ADMIN:-admin}"
  read -r -s -p "    Mot de passe admin Nexus : " NEXUS_ADMIN_PASSWORD; echo
  for repo in cnam-releases cnam-snapshots; do
    code=$(curl -s -o /dev/null -w '%{http_code}' -u "$NEXUS_ADMIN:$NEXUS_ADMIN_PASSWORD" \
      "$NEXUS_URL/service/rest/v1/repositories/$repo")
    if [ "$code" = "200" ]; then
      ok "$repo existe deja"
      continue
    fi
    curl -fsS -u "$NEXUS_ADMIN:$NEXUS_ADMIN_PASSWORD" -H 'Content-Type: application/json' \
      -X POST "$NEXUS_URL/service/rest/v1/repositories/raw/hosted" \
      -d "{\"name\":\"$repo\",\"online\":true,\"storage\":{\"blobStoreName\":\"default\",\"strictContentTypeValidation\":false,\"writePolicy\":\"ALLOW\"}}"
    ok "$repo cree"
  done
  unset NEXUS_ADMIN_PASSWORD
else
  warn "Nexus injoignable sur $NEXUS_URL : creez cnam-snapshots a la main (raw hosted)"
fi

# ---------------------------------------------------------------------------
step "4/4 Supervision (kube-prometheus-stack + regles CNAM + dashboard)"
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts >/dev/null 2>&1 || true
helm repo update >/dev/null
helm upgrade --install monitoring prometheus-community/kube-prometheus-stack \
  -n monitoring --create-namespace -f monitoring/helm/values.yaml --wait --timeout 10m
kubectl apply -f monitoring/
ok "Prometheus, Grafana, Alertmanager, ServiceMonitor, alertes et dashboard installes"

# ---------------------------------------------------------------------------
cat <<'TXT'

=============================================================================
 Etapes manuelles restantes
=============================================================================
 A. Jenkins > Manage Jenkins > Credentials > (global) > Add Credentials
      dockerhub-credentials          Username with password  (token Docker Hub)
      cnam-db-password               Secret text             (mot de passe fort)
      nvd-api-key                    Secret text             (https://nvd.nist.gov/developers/request-an-api-key)
      cnam-supabase-publishable-key  Secret text             (mettre a jour : nouvelle cle)

 B. Jenkins > New Item > Multibranch Pipeline "cnam-dashboard"
      Branch source : GitHub, depot gasmiibtissem6-rgb/cnam-dashboard
      Build configuration : by Jenkinsfile

 C. GitHub > Settings > Webhooks > Add webhook
      Payload URL : https://<url-ngrok>/github-webhook/   (ngrok http 8080)
      Content type : application/json  -  events : push + pull requests

 D. Lancer le job sur main, puis verifier :
      kubectl get pods,svc,statefulset,pvc
      kubectl port-forward -n monitoring svc/monitoring-grafana 3001:80
        -> http://localhost:3001  dashboard "CNAM Dashboard"
      mot de passe Grafana :
        kubectl get secret -n monitoring monitoring-grafana \
          -o jsonpath="{.data.admin-password}" | base64 -d; echo
=============================================================================
TXT
