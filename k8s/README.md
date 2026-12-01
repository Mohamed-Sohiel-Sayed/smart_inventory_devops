# Kubernetes Deployment

## Prerequisites
- A running Kubernetes cluster.
- kubectl installed and configured.

## 1. Create the Namespace

```bash
kubectl apply -f k8s/00-namespace.yaml
```

## 2. Create the PostgreSQL Secret

The Jenkins pipeline creates this Secret automatically from its `postgres-password` credential.
Only for a manual deployment (without Jenkins), create it yourself before deploying the application:

```bash
kubectl create secret generic postgres-secret \
  -n graduation-app \
  --from-literal=POSTGRES_PASSWORD='choose-a-password'
```

Replace `choose-a-password` with a secure password.

## 3. Deploy the Application

```bash
kubectl apply -f k8s/
```

**Health checks:** each Deployment has two probes.
- **Readiness** (`/ready`, or `pg_isready` for PostgreSQL): the pod only receives traffic once it can do real work, e.g. inventory can reach the database. During an update, the old pod keeps serving until the new one is ready.
- **Liveness** (`/health`): Kubernetes restarts the container only if the process itself stops answering. It deliberately doesn't check the database, so a database outage doesn't cause a restart loop.

Each container also has resource **requests** (reserved for it) and **limits** (the most it may use), so one component can't starve the others on our single node.
The inventory and alert pods carry `prometheus.io/*` annotations, so Prometheus finds their `/metrics` automatically.

## 4. Check the Pods

```bash
kubectl get pods -n graduation-app
```

Wait until all four application pods are Running:
- PostgreSQL
- Inventory
- Alert
- Nginx

## 5. Access the Dashboard

For a cluster with a LoadBalancer implementation, access the dashboard using the external IP shown by:

```bash
kubectl get svc nginx -n graduation-app
```

On Docker Desktop, check the LoadBalancer address and port provided by the local cluster.

**Note:** The PostgreSQL Secret is not stored in this repository. The Jenkins pipeline creates it on every deploy.

**Image tags:** deployments normally go through Jenkins, which replaces the image tag in these files with the tag of the commit it just built, then applies all manifests.
The tag written in the files can therefore be older than what is running. For a manual `kubectl apply -f k8s/`, first change it to a recent tag from Docker Hub (`mss240/smart-inventory-*`): the health checks need `/ready`, which images older than `bd18556` don't have.