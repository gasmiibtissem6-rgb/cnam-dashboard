// CNAM Dashboard - pipeline DevSecOps
//
// Ordre : checkout -> secrets -> lint/types -> tests unitaires -> tests d'integration
//         -> couverture -> build -> SonarQube + Quality Gate -> OWASP Dependency-Check
//         -> packaging + Nexus -> images Docker + Trivy -> registre
//         -> deploiement Minikube -> smoke tests (rollback automatique si echec)
//
// Toute etape en echec arrete le pipeline : aucune etape aval n'est executee.
//
// Credentials Jenkins utilises (jamais affiches : set +x) :
//   nexus-credentials              username/password  Nexus
//   dockerhub-credentials          username/password  registre Docker Hub
//   cnam-supabase-publishable-key  secret text        cle publique Supabase
//   cnam-db-password               secret text        mot de passe PostgreSQL (Minikube)
//   nvd-api-key                    secret text        cle API NVD (Dependency-Check)
//   serveur SonarQube 'SonarQube-CNAM'

def isMainBranch() {
    return env.BRANCH_NAME == 'main' || env.GIT_BRANCH == 'main' || env.GIT_BRANCH == 'origin/main'
}

pipeline {
    agent {
        label 'docker-agent'
    }

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    environment {
        PATH = "/opt/homebrew/bin:${env.PATH}"
        NEXUS_URL = 'http://localhost:8082'
        SONAR_URL = 'http://localhost:9000'
        APP_IMAGE = 'cnam-dashboard'
        DB_IMAGE = 'cnam-db'
    }

    stages {

        stage('Checkout') {
            steps {
                checkout scm
                script {
                    def pkgVersion = sh(script: "node -p \"require('./package.json').version\"", returnStdout: true).trim()
                    env.APP_VERSION = isMainBranch() ? "${pkgVersion}-${env.BUILD_NUMBER}" : "${pkgVersion}-SNAPSHOT-${env.BUILD_NUMBER}"
                    env.NEXUS_REPO = isMainBranch() ? 'cnam-releases' : 'cnam-snapshots'
                    currentBuild.displayName = "#${env.BUILD_NUMBER} ${env.APP_VERSION}"
                    echo "Version : ${env.APP_VERSION} -> depot Nexus ${env.NEXUS_REPO}"
                }
                sh 'mkdir -p reports'
            }
        }

        stage('Verify Tools') {
            steps {
                sh '''
                    set -eu
                    node --version
                    npm --version
                    docker --version
                    trivy --version
                    gitleaks version
                    dependency-check --version
                '''
            }
        }

        stage('Install Dependencies') {
            steps {
                sh 'npm ci'
            }
        }

        stage('Secrets Scan - gitleaks') {
            steps {
                sh '''
                    set -eu
                    gitleaks detect --source . --config .gitleaks.toml --redact \
                        --report-format json --report-path reports/gitleaks.json \
                        --exit-code 1
                '''
            }
        }

        stage('ESLint') {
            steps {
                sh 'npm run lint'
            }
        }

        stage('TypeScript') {
            steps {
                sh 'npx tsc --noEmit'
            }
        }

        stage('Unit Tests') {
            steps {
                sh 'npm run test:unit'
            }
        }

        stage('Integration Tests - UI') {
            steps {
                sh 'npm run test:integration'
            }
        }

        stage('Integration Tests - Database') {
            steps {
                sh '''
                    set -eu
                    docker rm -f cnam-pg-test 2>/dev/null || true
                    docker run -d --name cnam-pg-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:15-alpine
                    for i in $(seq 1 30); do
                        docker exec cnam-pg-test pg_isready -U postgres -h 127.0.0.1 && break
                        sleep 1
                    done
                    DATABASE_URL=postgres://postgres:test@localhost:55432/postgres npm run test:db
                '''
            }
            post {
                always {
                    sh 'docker rm -f cnam-pg-test || true'
                }
            }
        }

        stage('Coverage') {
            steps {
                // Echoue si la couverture de la logique metier passe sous 60 %
                sh 'npm run test:coverage'
            }
        }

        stage('Build') {
            steps {
                sh 'npm run build'
            }
        }

        stage('SonarQube Analysis') {
            steps {
                script {
                    def scannerHome = tool 'SonarScanner'
                    withSonarQubeEnv('SonarQube-CNAM') {
                        withEnv(["SCANNER_HOME=${scannerHome}"]) {
                            sh '''
                                set +x
                                set -eu
                                if [ -z "${SONAR_AUTH_TOKEN:-}" ]; then
                                    echo "ERREUR : SONAR_AUTH_TOKEN absent"
                                    exit 1
                                fi
                                export SONAR_TOKEN="$SONAR_AUTH_TOKEN"
                                "$SCANNER_HOME/bin/sonar-scanner" \
                                    -Dsonar.host.url="$SONAR_URL" \
                                    -Dsonar.projectVersion="$APP_VERSION"
                            '''
                        }
                    }
                }
            }
        }

        stage('Quality Gate') {
            steps {
                timeout(time: 10, unit: 'MINUTES') {
                    waitForQualityGate abortPipeline: true
                }
            }
        }

        stage('Dependency Scan - OWASP') {
            steps {
                withCredentials([string(credentialsId: 'nvd-api-key', variable: 'NVD_API_KEY')]) {
                    sh '''
                        set +x
                        set -eu
                        # Bloque sur CVSS >= 7 (HIGH/CRITICAL) dans les dependances de production.
                        # Les dependances de developpement (vitest, vite, eslint...) ne sont pas
                        # livrees dans l'image : voir docs/security/README.md.
                        dependency-check \
                            --project "CNAM Dashboard" \
                            --scan . \
                            --exclude "**/node_modules/**" \
                            --exclude "**/dist/**" \
                            --exclude "**/coverage/**" \
                            --nvdApiKey "$NVD_API_KEY" \
                            --nodeAuditSkipDevDependencies \
                            --nodePackageSkipDevDependencies \
                            --disableYarnAudit \
                            --disablePnpmAudit \
                            --failOnCVSS 7 \
                            --format HTML --format JUNIT --format JSON \
                            --out reports/dependency-check
                    '''
                }
            }
        }

        stage('Package & Publish to Nexus') {
            steps {
                withCredentials([usernamePassword(
                    credentialsId: 'nexus-credentials',
                    usernameVariable: 'NEXUS_USER',
                    passwordVariable: 'NEXUS_PASSWORD'
                )]) {
                    sh '''
                        set +x
                        set -eu
                        ARTIFACT="cnam-dashboard-${APP_VERSION}.tar.gz"
                        tar -czf "$ARTIFACT" -C dist .
                        shasum -a 256 "$ARTIFACT" > "$ARTIFACT.sha256"

                        for FILE in "$ARTIFACT" "$ARTIFACT.sha256"; do
                            curl --fail --show-error --silent --retry 3 \
                                -u "$NEXUS_USER:$NEXUS_PASSWORD" \
                                --upload-file "$FILE" \
                                "$NEXUS_URL/repository/$NEXUS_REPO/cnam-dashboard/$APP_VERSION/$FILE"
                        done

                        echo "Publie : $NEXUS_URL/repository/$NEXUS_REPO/cnam-dashboard/$APP_VERSION/$ARTIFACT"
                    '''
                }
                archiveArtifacts artifacts: 'cnam-dashboard-*.tar.gz*', fingerprint: true
            }
        }

        stage('Docker Build') {
            steps {
                sh '''
                    set -eu
                    docker build -t "$APP_IMAGE:$APP_VERSION" .
                    docker build -f docker/db/Dockerfile -t "$DB_IMAGE:$APP_VERSION" .
                '''
            }
        }

        stage('Image Scan - Trivy') {
            steps {
                sh '''
                    set -eu
                    for IMAGE in "$APP_IMAGE" "$DB_IMAGE"; do
                        trivy image --severity HIGH,CRITICAL --ignorefile .trivyignore \
                            --format json --output "reports/trivy-$IMAGE.json" \
                            "$IMAGE:$APP_VERSION"
                        trivy image --severity HIGH,CRITICAL --ignorefile .trivyignore \
                            --exit-code 1 \
                            "$IMAGE:$APP_VERSION"
                    done
                '''
            }
        }

        stage('Push to Registry') {
            steps {
                withCredentials([usernamePassword(
                    credentialsId: 'dockerhub-credentials',
                    usernameVariable: 'DOCKER_USER',
                    passwordVariable: 'DOCKER_PASS'
                )]) {
                    sh '''
                        set +x
                        set -eu
                        echo "$DOCKER_PASS" | docker login -u "$DOCKER_USER" --password-stdin

                        for IMAGE in "$APP_IMAGE" "$DB_IMAGE"; do
                            docker tag "$IMAGE:$APP_VERSION" "$DOCKER_USER/$IMAGE:$APP_VERSION"
                            docker push "$DOCKER_USER/$IMAGE:$APP_VERSION"
                        done

                        if [ "$NEXUS_REPO" = "cnam-releases" ]; then
                            for IMAGE in "$APP_IMAGE" "$DB_IMAGE"; do
                                docker tag "$IMAGE:$APP_VERSION" "$DOCKER_USER/$IMAGE:latest"
                                docker push "$DOCKER_USER/$IMAGE:latest"
                            done
                        fi
                    '''
                }
            }
            post {
                always {
                    sh 'docker logout || true'
                }
            }
        }

        stage('Deploy Kubernetes') {
            when {
                expression { isMainBranch() }
            }
            steps {
                timeout(time: 10, unit: 'MINUTES') {
                    withCredentials([
                        string(credentialsId: 'cnam-supabase-publishable-key', variable: 'SUPABASE_PUBLISHABLE_KEY'),
                        string(credentialsId: 'cnam-db-password', variable: 'POSTGRES_PASSWORD')
                    ]) {
                        sh '''
                            set +x
                            set -eu
                            minikube status

                            # Images versionnees chargees dans Minikube (imagePullPolicy: Never)
                            docker tag "$APP_IMAGE:$APP_VERSION" "$APP_IMAGE:main"
                            docker tag "$DB_IMAGE:$APP_VERSION" "$DB_IMAGE:1.0.0"
                            minikube image load "$APP_IMAGE:$APP_VERSION"
                            minikube image load "$APP_IMAGE:main"
                            minikube image load "$DB_IMAGE:1.0.0"

                            # Secrets crees depuis les credentials Jenkins (jamais dans Git)
                            kubectl create secret generic cnam-dashboard-secret \
                                --from-literal=SUPABASE_PUBLISHABLE_KEY="$SUPABASE_PUBLISHABLE_KEY" \
                                --dry-run=client -o yaml | kubectl apply -f -
                            kubectl create secret generic cnam-db-secret \
                                --from-literal=POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
                                --dry-run=client -o yaml | kubectl apply -f -

                            # Manifests : ConfigMap, Deployment, Service, StatefulSet PostgreSQL
                            kubectl apply -f k8s/

                            kubectl rollout status statefulset/cnam-db --timeout=180s

                            kubectl set image deployment/cnam-dashboard \
                                cnam-dashboard="$APP_IMAGE:$APP_VERSION"
                            kubectl annotate deployment/cnam-dashboard \
                                kubernetes.io/change-cause="Jenkins build $APP_VERSION" --overwrite
                            kubectl rollout status deployment/cnam-dashboard --timeout=180s

                            kubectl get pods,svc,statefulset,pvc -o wide
                        '''
                    }
                }
            }
        }

        stage('Smoke Tests') {
            when {
                expression { isMainBranch() }
            }
            steps {
                sh '''
                    set -eu
                    kubectl port-forward svc/cnam-dashboard 18080:80 > /dev/null 2>&1 &
                    PF_PID=$!
                    trap 'kill $PF_PID 2>/dev/null || true' EXIT
                    sleep 3
                    URL="http://127.0.0.1:18080"

                    echo "1. Sante de l'application"
                    curl -fsS --max-time 5 "$URL/healthz" | grep -q "ok"

                    echo "2. Configuration externe injectee (ConfigMap/Secret)"
                    curl -fsS --max-time 5 "$URL/env.js" | grep -q "SUPABASE_URL"

                    echo "3. Application servie"
                    curl -fsS --max-time 5 "$URL/" | grep -q '<div id="root">'

                    echo "4. Base de donnees : schema metier present"
                    TABLES=$(kubectl exec cnam-db-0 -- psql -U postgres -d cnam -tAc \
                        "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('reimbursements','insured_members','health_providers')")
                    [ "$TABLES" = "3" ]

                    echo "Smoke tests OK" | tee reports/smoke-tests.txt
                '''
            }
            post {
                failure {
                    echo 'Smoke tests en echec : retour a la version precedente'
                    sh 'kubectl rollout undo deployment/cnam-dashboard && kubectl rollout status deployment/cnam-dashboard --timeout=180s || true'
                }
            }
        }
    }

    post {
        always {
            junit allowEmptyResults: true, testResults: 'reports/*.xml, reports/dependency-check/*junit*.xml'
            archiveArtifacts allowEmptyArchive: true, artifacts: 'reports/**, coverage/lcov.info'
        }
        success {
            echo "CNAM Dashboard ${env.APP_VERSION} : pipeline DevSecOps reussi."
        }
        failure {
            echo "CNAM Dashboard ${env.APP_VERSION} : pipeline en echec, aucune etape aval executee."
        }
    }
}
