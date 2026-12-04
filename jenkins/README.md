# Jenkins (lab setup)

Jenkins runs as a Docker container built from this folder.

| File | Purpose |
|------|---------|
| `Dockerfile` | Official Jenkins image + Docker CLI + kubectl + the plugins our pipeline uses |
| `docker-compose.yml` | Runs the container: web UI on port 8080, data kept in a volume, access to the host's Docker |

## Start it

On a Linux machine (or WSL) with Docker:

**One-time setup on each machine**

```bash
cd jenkins
cp .env.example .env
getent group docker | cut -d: -f3
```

Then edit `.env`:
- `DOCKER_GID`: the number the last command prints
- `KUBECONFIG_FILE`: path to the cluster's kubeconfig on this machine (see "Cluster access" below)
- `APP_URL`: where the deployed app answers
- `TZ` (optional): time zone for the logs

`.env` is ignored by Git, because the values differ per machine. On AWS, Ansible writes it.

**Start or update Jenkins**

```bash
docker compose up -d --build
```

After that, Jenkins starts by itself whenever Docker starts (`restart: unless-stopped`).
Other useful commands, all run from this folder: `docker compose ps`, `docker compose logs -f`, `docker compose down`.

Open `http://<machine-ip>:8080` (or `http://localhost:8080` on the same machine).
On a brand-new Jenkins, the first-time admin password is printed by:

```bash
docker exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword
```

## Cluster access

Jenkins deploys with `kubectl`, which reads the cluster's kubeconfig mounted at `/etc/kube/config` (decision D-28).
For a local k3s VM, copy the file from the VM and replace `127.0.0.1` with the VM's address.
Run this **on the Jenkins machine** (e.g. WSL), not on the VM, and **before** starting Jenkins.
If the file is missing when Jenkins starts, Docker creates an empty *directory* with that name instead,
and the mount fails with "is a directory". To recover: `docker compose down`, delete that directory, copy the file, start again.

```bash
mkdir -p ~/.kube
scp <user>@<vm-ip>:/etc/rancher/k3s/k3s.yaml ~/.kube/k3s-lab.yaml
sed -i 's/127.0.0.1/<vm-ip>/' ~/.kube/k3s-lab.yaml
chmod 600 ~/.kube/k3s-lab.yaml
```

Check from inside Jenkins: `docker exec jenkins kubectl get nodes`

## Credentials the pipeline needs

Add these in **Manage Jenkins → Credentials → System → Global credentials → Add Credentials**:

| ID | Kind | Value | Used for |
|----|------|-------|----------|
| `dockerhub` | Username with password | Docker Hub username + access token | Pushing images |
| `postgres-password` | Secret text | The database password | Creating the `postgres-secret` in Kubernetes |
| `grafana-admin-password` | Secret text | Grafana's `admin` password | Creating the `grafana-admin` Secret for Grafana |

The IDs must match exactly; the `Jenkinsfile` refers to them by ID.
Keep `postgres-password` the same once the database exists: PostgreSQL only reads the password
when it creates its data folder, so changing it later locks the app out of an existing database.

## Why it's built this way

- **Jenkins in a container, not installed on the OS:** the exact same setup runs on the lab VM and on the AWS server, and it can be rebuilt any time from this folder.
- **Docker socket mounted:** Jenkins uses the host's Docker to build images instead of running Docker inside Docker, which is simpler and faster. Trade-off: anything with access to that socket effectively has root on the host, so only trusted people get Jenkins admin access.
- **`DOCKER_GID` in `.env`:** the container needs the host's `docker` group ID to be allowed to use the socket. It differs per machine, so it lives in an uncommitted `.env` file rather than in `docker-compose.yml`.
- **Pinned versions** (Jenkins, kubectl): rebuilding the image tomorrow gives the same result as today.
- **Kubeconfig mounted read-only, not stored in Jenkins:** it can be created automatically (Ansible does it on AWS), so a rebuilt Jenkins needs no manual credential setup.
