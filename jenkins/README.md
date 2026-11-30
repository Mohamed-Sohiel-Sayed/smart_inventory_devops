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

Put the number the last command prints into `.env` as `DOCKER_GID=...`.
`.env` is ignored by Git, because the value differs per machine.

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

## Why it's built this way

- **Jenkins in a container, not installed on the OS:** the exact same setup runs on the lab VM and on the AWS server, and it can be rebuilt any time from this folder.
- **Docker socket mounted:** Jenkins uses the host's Docker to build images instead of running Docker inside Docker, which is simpler and faster. Trade-off: anything with access to that socket effectively has root on the host, so only trusted people get Jenkins admin access.
- **`DOCKER_GID` in `.env`:** the container needs the host's `docker` group ID to be allowed to use the socket. It differs per machine, so it lives in an uncommitted `.env` file rather than in `docker-compose.yml`.
- **Pinned versions** (Jenkins, kubectl): rebuilding the image tomorrow gives the same result as today.
