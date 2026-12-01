// Smart Inventory CI/CD pipeline
//
// Current stages (step 3.3):  Prepare -> Build images -> Push images -> Deploy -> Verify
// Coming later:               Unit tests before build, API tests after deploy (3.4)
//
// Quoting rule used throughout: shell commands are in SINGLE quotes ('...'), so the
// shell expands $VARIABLES at run time. With double quotes, Groovy would paste the
// values into the command text first, which can leak secrets into logs.

pipeline {
    agent any

    options {
        buildDiscarder(logRotator(numToKeepStr: '20'))  // keep the last 20 builds only
        disableConcurrentBuilds()                        // one build at a time
        timeout(time: 30, unit: 'MINUTES')               // stop a stuck build
    }

    triggers {
        // Check GitHub for new commits about every 5 minutes. A local Jenkins can't
        // receive GitHub webhooks; on AWS (stage 6) this becomes an instant webhook.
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
                script {
                    try {
                        // Wait until every Deployment has its new pods running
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
                    } catch (err) {
                        // Roll our three services back to the version that ran before this build.
                        // On the very first deploy there is nothing to go back to, hence "|| true".
                        echo 'Verification failed: rolling back to the previous version'
                        sh '''
                            for d in inventory alert nginx; do
                                kubectl -n "$K8S_NAMESPACE" rollout undo deployment/$d || true
                            done
                        '''
                        throw err   // still mark the build as failed
                    }
                }
            }
        }
    }

    post {
        always {
            // Don't leave the Docker Hub login saved on the Jenkins machine
            sh 'docker logout || true'
        }
        success {
            echo "Deployed ${env.IMAGE_PREFIX}-{inventory,alert,nginx}:${env.IMAGE_TAG} to ${env.APP_URL}"
        }
    }
}
