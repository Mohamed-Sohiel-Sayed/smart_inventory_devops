# Monitoring

Prometheus collects metrics; Grafana shows them as dashboards. Everything here is deployed by the
Jenkins pipeline's **Monitoring** stage on every build, into the `monitoring` namespace.

| File | What it is |
|------|-----------|
| `00-namespace.yaml` | The `monitoring` namespace |
| `prometheus-rbac.yaml` | Read-only access to the Kubernetes API, so Prometheus can find pods and nodes |
| `prometheus-config.yaml` | What to collect (`prometheus.yml`) and the alert rules (`alert-rules.yml`) |
| `prometheus.yaml` | The Prometheus server (keeps 2 days of data, lost if its pod is replaced) |
| `node-exporter.yaml` | The server's own CPU, memory, disk and network ("system metrics") |
| `grafana-config.yaml` | Grafana's data source and where it loads dashboards from |
| `grafana.yaml` | Grafana, on port 3000 of the server |
| `dashboards/*.json` | The dashboards, as code. Jenkins loads them into the `grafana-dashboards` ConfigMap |

## What is collected

- **Our services:** every pod with the annotation `prometheus.io/scrape: "true"` (inventory, alert) is found automatically. Their `/metrics` give requests, errors, response times, low-stock items and active alerts.
- **Containers:** CPU and memory of every pod, from the kubelet's built-in cAdvisor.
- **The server:** node-exporter.

## Dashboards

Open `http://<server-ip>:3000` (locally `http://192.168.1.82:3000`), log in as `admin` with the password
stored in the Jenkins credential `grafana-admin-password`. The folder **Smart Inventory** has:

- **Smart Inventory: Application:** services up/down, requests, errors (user requests only), response times, stock checks, readiness failures ("Not ready"), firing alerts.
- **Smart Inventory: Pods and Server:** CPU and memory per pod, and the server's CPU, memory, disk and network.

Dashboards are read-only in Grafana. To change one, edit it in Grafana, use **Export → Save to file**,
replace the JSON in `dashboards/`, and open a pull request.

## Alert rules

| Alert | Fires when |
|-------|-----------|
| `InventoryServiceDown` / `AlertServiceDown` | No pod of that service has answered Prometheus for 30 s |
| `HighErrorRate` | More than 5% of a service's requests fail (HTTP 5xx) for 1 min (health checks not counted) |
| `ServiceNotReady` | A service keeps failing its readiness check (`/ready`) for 2 min, e.g. inventory can't reach the database. A start or deploy takes seconds, so it doesn't fire for those |
| `LowStock` | At least one item is at or below its minimum for 1 min |

Firing alerts appear in the **Firing alerts** table on the application dashboard. The **System problems** counter at the top counts only critical and warning alerts, so the informational `LowStock` alert doesn't turn it red.
To test one: `kubectl -n graduation-app scale deployment/alert --replicas=0`, wait about a minute,
then scale it back to 1.

## Prometheus UI

Prometheus is reachable inside the cluster only. To open its own UI:

```bash
kubectl -n monitoring port-forward svc/prometheus 9090:9090
```

then open `http://localhost:9090` (**Status → Targets** shows what is being collected).
