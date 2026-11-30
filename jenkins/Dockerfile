# Jenkins controller with the tools our pipeline needs:
#   - docker CLI: to build and push images (talks to the host's Docker through a mounted socket)
#   - kubectl:    to deploy to Kubernetes
# Based on the official Jenkins guide: https://www.jenkins.io/doc/book/installing/docker/
FROM jenkins/jenkins:2.580.3-jdk21

USER root

# Docker CLI only (not the Docker engine): builds run on the host's Docker
RUN apt-get update && apt-get install -y lsb-release ca-certificates curl && \
    install -m 0755 -d /etc/apt/keyrings && \
    curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc && \
    chmod a+r /etc/apt/keyrings/docker.asc && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
    https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list && \
    apt-get update && apt-get install -y docker-ce-cli && \
    apt-get clean && rm -rf /var/lib/apt/lists/*

# kubectl, pinned so every rebuild of this image gets the same version
# Must stay within one minor version of the cluster; k3s is pinned to the v1.35 channel to match
ARG KUBECTL_VERSION=v1.35.0
RUN curl -fsSLo /usr/local/bin/kubectl \
      "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/$(dpkg --print-architecture)/kubectl" && \
    chmod +x /usr/local/bin/kubectl

USER jenkins

# Plugins installed at build time, so a rebuilt Jenkins always has them
RUN jenkins-plugin-cli --plugins \
      workflow-aggregator \
      git \
      github \
      credentials-binding \
      pipeline-stage-view \
      docker-workflow \
      ws-cleanup
