# Kubernetes Deployment

## Prerequisites
- A running Kubernetes cluster.
- kubectl installed and configured.

## 1. Create the Namespace

```bash
kubectl apply -f k8s/00-namespace.yaml
```

## 2. Create the PostgreSQL Secret

Create the Secret before deploying the application:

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

**Note:** The PostgreSQL Secret is created separately and is not stored in this repository. Jenkins can create it automatically in a future CI/CD pipeline.