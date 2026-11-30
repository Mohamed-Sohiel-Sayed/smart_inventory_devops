// Smart Inventory CI/CD pipeline
//
// Current stages (step 3.2):  Prepare -> Build images -> Push images
// Coming later:               Test (3.4), Deploy to Kubernetes + verify (3.3)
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
    }

    post {
        always {
            // Don't leave the Docker Hub login saved on the Jenkins machine
            sh 'docker logout || true'
        }
        success {
            echo "Pushed ${env.IMAGE_PREFIX}-{inventory,alert,nginx}:${env.IMAGE_TAG}"
        }
    }
}
