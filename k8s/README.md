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

**Image tags:** the manifests name a real, already-pushed image tag so a manual `kubectl apply -f k8s/` works.
On each deploy, the pipeline replaces that tag with the tag of the commit it just built, then applies all manifests.