// Smart Inventory CI/CD pipeline
//
// Stages: Prepare -> Unit tests -> Build images -> Push images -> Monitoring -> Deploy -> Verify -> API tests
//
// Two safety gates (decision D-29):
//   - Unit tests fail      -> the pipeline stops before building: nothing is pushed or deployed.
//   - Verify or API tests fail -> the new version is already running, so Jenkins rolls our
//                             three services back to the previous version (rollback() below).
//
// Quoting rule used throughout: shell commands are in SINGLE quotes ('...'), so the
// shell expands $VARIABLES at run time. With double quotes, Groovy would paste the
// values into the command text first, which can leak secrets into logs.

// Roll inventory, alert and nginx back to the version that ran before this build.
// On the very first deploy there is nothing to go back to, hence "|| true".
def rollback() {
    echo 'Rolling back to the previous version'
    sh '''
        for d in inventory alert nginx; do
            kubectl -n "$K8S_NAMESPACE" rollout undo deployment/$d || true
        done
        for d in inventory alert nginx; do
            kubectl -n "$K8S_NAMESPACE" rollout status deployment/$d --timeout=180s || true
        done
    '''
}

pipeline {
    agent any

    options {
        buildDiscarder(logRotator(numToKeepStr: '20'))  // keep the last 20 builds only
        disableConcurrentBuilds()                        // one build at a time
        timeout(time: 30, unit: 'MINUTES')               // stop a stuck build
    }

    triggers {
        // On AWS, GitHub calls Jenkins the moment something is pushed (webhook to
        // /github-webhook/, see jenkins/README.md). Jenkins registers this trigger
        // after the job's first build, so run the first build by hand.
        githubPush()
        // Fallback: check GitHub for new commits about every 5 minutes. This is the only
        // trigger that works on a local Jenkins, which GitHub can't reach.
        pollSCM('H/5 * * * *')
    }

    environment {
        // Images are named <IMAGE_PREFIX>-inventory, -alert, -nginx on Docker Hub
        IMAGE_PREFIX = 'mss240/smart-inventory'
        K8S_NAMESPACE = 'graduation-app'
        // APP_URL (where the deployed app answers) comes from the Jenkins container's
        // environment, set per machine in jenkins/.env
    }

    stages {
        stage('Prepare') {
            steps {
                script {
                    // Tag every image with the short Git commit ID (decision D-12),
                    // so we always know which code an image was built from.
                    env.COMMIT_SHA = sh(script: 'git rev-parse HEAD', returnStdout: true).trim()
                    env.IMAGE_TAG  = env.COMMIT_SHA.substring(0, 7)
                }
                echo "Building commit ${env.COMMIT_SHA} as tag ${env.IMAGE_TAG}"
            }
        }

        stage('Unit tests') {
            steps {
                // Each service's Dockerfile has a "test" stage: build it, then run it.
                // Both services are tested even if the first one fails, so the log shows
                // every failing test at once; the stage then fails if either did.
                sh '''
                    failed=0
                    for svc in inventory alert; do
                        echo "===== Unit tests: $svc ====="
                        docker build --target test -t "smart-inventory-$svc-test:$IMAGE_TAG" "services/$svc"
                        docker run --rm "smart-inventory-$svc-test:$IMAGE_TAG" || failed=1
                    done
                    exit $failed
                '''
            }
        }

        stage('Build images') {
            steps {
                // The label records the full commit inside each image's metadata
                sh '''
                    docker build -t "$IMAGE_PREFIX-inventory:$IMAGE_TAG" \
                        --label org.opencontainers.image.revision="$COMMIT_SHA" \
                        services/inventory

                    docker build -t "$IMAGE_PREFIX-alert:$IMAGE_TAG" \
                        --label org.opencontainers.image.revision="$COMMIT_SHA" \
                        services/alert

                    docker build -t "$IMAGE_PREFIX-nginx:$IMAGE_TAG" \
                        --label org.opencontainers.image.revision="$COMMIT_SHA" \
                        -f nginx/Dockerfile .
                '''
            }
        }

        stage('Push images') {
            steps {
                // 'dockerhub' is the ID of the credential stored in Jenkins.
                // The token is only available inside this block and is masked in logs.
                withCredentials([usernamePassword(credentialsId: 'dockerhub',
                                                  usernameVariable: 'DOCKERHUB_USER',
                                                  passwordVariable: 'DOCKERHUB_TOKEN')]) {
                    sh 'echo "$DOCKERHUB_TOKEN" | docker login -u "$DOCKERHUB_USER" --password-stdin'
                    sh '''
                        docker push "$IMAGE_PREFIX-inventory:$IMAGE_TAG"
                        docker push "$IMAGE_PREFIX-alert:$IMAGE_TAG"
                        docker push "$IMAGE_PREFIX-nginx:$IMAGE_TAG"
                    '''
                }
            }
        }

        stage('Monitoring') {
            steps {
                // Prometheus, node-exporter and Grafana from monitoring/ (decision D-14).
                // Applied on every build: when nothing changed, kubectl reports "unchanged"
                // and nothing restarts. Runs before Deploy so the deploy itself shows in Grafana.
                withCredentials([string(credentialsId: 'grafana-admin-password', variable: 'GRAFANA_PASSWORD')]) {
                    sh '''
                        # kubectl's output is collected in build/monitoring.txt to see what changed.
                        # Emptied first, because Jenkins keeps the workspace between builds.
                        mkdir -p build && : > build/monitoring.txt
                        kubectl apply -f monitoring/00-namespace.yaml
                        kubectl create secret generic grafana-admin -n monitoring \
                            --from-literal=admin-password="$GRAFANA_PASSWORD" \
                            --dry-run=client -o yaml | kubectl apply -f - >> build/monitoring.txt
                    '''
                }
                sh '''
                    # Dashboards are kept as JSON files in Git; load them into a ConfigMap
                    kubectl create configmap grafana-dashboards -n monitoring \
                        --from-file=monitoring/dashboards/ \
                        --dry-run=client -o yaml | kubectl apply -f - >> build/monitoring.txt
                    kubectl apply -f monitoring/ >> build/monitoring.txt
                    cat build/monitoring.txt

                    # Prometheus and Grafana read their settings only at start-up:
                    # restart them when their configuration changed in this build.
                    if grep -q 'configmap/prometheus-config configured' build/monitoring.txt; then
                        kubectl -n monitoring rollout restart deployment/prometheus
                    fi
                    if grep -Eq '(configmap/grafana-(provisioning|dashboards)|secret/grafana-admin) configured' build/monitoring.txt; then
                        kubectl -n monitoring rollout restart deployment/grafana
                    fi
                    for d in prometheus grafana; do
                        kubectl -n monitoring rollout status deployment/$d --timeout=180s
                    done
                    kubectl -n monitoring rollout status daemonset/node-exporter --timeout=120s
                '''
            }
        }

        stage('Deploy') {
            steps {
                // 1. Namespace first, because the Secret lives inside it.
                // 2. The database password comes from the Jenkins credential 'postgres-password'
                //    (decision D-22: no secrets in Git). "create --dry-run | apply" creates the
                //    Secret the first time and updates it on later runs instead of failing.
                withCredentials([string(credentialsId: 'postgres-password', variable: 'DB_PASSWORD')]) {
                    sh '''
                        kubectl apply -f k8s/00-namespace.yaml
                        kubectl create secret generic postgres-secret -n "$K8S_NAMESPACE" \
                            --from-literal=POSTGRES_PASSWORD="$DB_PASSWORD" \
                            --dry-run=client -o yaml | kubectl apply -f -
                    '''
                }
                // 3. Copy the manifests, put this build's tag on our three images
                //    (postgres:16-alpine is left alone), and apply everything.
                //    Git keeps describing what runs; only the tag is filled in here.
                sh '''
                    rm -rf build/k8s && mkdir -p build/k8s
                    cp k8s/*.yaml build/k8s/
                    sed -i -E "s#(image: $IMAGE_PREFIX-[a-z]+):[^[:space:]]+#\\1:$IMAGE_TAG#" build/k8s/*.yaml
                    echo "Images to deploy:" && grep -h 'image:' build/k8s/*.yaml
                    kubectl apply -f build/k8s/
                '''
            }
        }

        stage('Verify') {
            steps {
                // Wait until every Deployment's new pods pass their readiness probes
                sh '''
                    for d in postgres inventory alert nginx; do
                        kubectl -n "$K8S_NAMESPACE" rollout status deployment/$d --timeout=180s
                    done
                '''
                // Smoke test through Nginx, like a user would: the dashboard and the API
                // must answer. Retries because Nginx may need a few seconds after rollout.
                sh '''
                    for i in 1 2 3 4 5 6; do
                        if curl -fsS -o /dev/null "$APP_URL/" && curl -fsS "$APP_URL/api/items" > /dev/null; then
                            echo "Smoke test passed: $APP_URL"
                            exit 0
                        fi
                        echo "App not answering yet (attempt $i/6), retrying in 5 s"
                        sleep 5
                    done
                    echo "Smoke test failed: $APP_URL"
                    exit 1
                '''
            }
            post {
                failure { script { rollback() } }
            }
        }

        stage('API tests') {
            steps {
                // Mariana's tests in tests/api/, run from a throwaway Node container
                // against the app that was just deployed (BASE_URL = APP_URL).
                sh '''
                    if ! ls tests/api/*.test.js > /dev/null 2>&1; then
                        echo "No API tests in tests/api/ yet: skipping"
                        exit 0
                    fi
                    docker build -t "smart-inventory-api-tests:$IMAGE_TAG" tests
                    docker run --rm -e BASE_URL="$APP_URL" "smart-inventory-api-tests:$IMAGE_TAG"
                '''
            }
            post {
                failure { script { rollback() } }
            }
        }
    }

    post {
        always {
            // Don't leave the Docker Hub login saved on the Jenkins machine
            sh 'docker logout || true'
            // Free disk space (the AWS servers have 20 GB): remove this build's images.
            // They are on Docker Hub already; Docker's build cache keeps later builds fast.
            sh '''
                docker rmi "smart-inventory-inventory-test:$IMAGE_TAG" "smart-inventory-alert-test:$IMAGE_TAG" \
                    "smart-inventory-api-tests:$IMAGE_TAG" \
                    "$IMAGE_PREFIX-inventory:$IMAGE_TAG" "$IMAGE_PREFIX-alert:$IMAGE_TAG" \
                    "$IMAGE_PREFIX-nginx:$IMAGE_TAG" > /dev/null 2>&1 || true
                docker image prune -f > /dev/null || true
            '''
        }
        success {
            echo "Deployed ${env.IMAGE_PREFIX}-{inventory,alert,nginx}:${env.IMAGE_TAG} to ${env.APP_URL}"
        }
    }
}
