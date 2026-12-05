# Terraform: AWS infrastructure

Creates the VPC, two public subnets, security groups, and two Ubuntu 24.04
servers (Jenkins and k3s), and writes `ansible/inventory.aws.ini`.

It does not install any software. That is Ansible's job (D-09).

## Before you start

- Terraform 1.11 or newer
- AWS CLI v2, signed in as a non-root IAM user
- Choose the profile: `export AWS_PROFILE=<profile>`, then check the account
  with `aws sts get-caller-identity`
- An SSH key: `ssh-keygen -t ed25519 -f ~/.ssh/smart-inventory`

All commands below run from this `terraform/` folder.

## 1. Once per AWS account: state bucket and cost alert

```bash
terraform -chdir=bootstrap init
terraform -chdir=bootstrap apply -var 'alert_email=<your-email>'
```

Run this once, by one person. Its state stays on that person's computer in
`bootstrap/terraform.tfstate`. Keep that file.

## 2. Configure

```bash
cp terraform.tfvars.example terraform.tfvars   # set team_cidrs
cp backend.hcl.example backend.hcl             # set the bucket name
terraform init -backend-config=backend.hcl
```

## 3. Create

```bash
terraform plan -out=tfplan   # read it before applying
terraform apply tfplan
```

Check SSH access:

```bash
ssh -i ~/.ssh/smart-inventory ubuntu@$(terraform output -raw jenkins_public_ip)
ssh -i ~/.ssh/smart-inventory ubuntu@$(terraform output -raw k3s_public_ip)
```

## 4. Destroy when you stop working

```bash
terraform destroy
```

This removes the servers and **all data on them**, including Jenkins settings
and the database. The state bucket stays. Server IPs change on the next apply.

## Good to know

- All teammates must be listed in one shared `team_cidrs`. Applying with only
  your own IP removes everyone else's access.
- One SSH key is shared by the team. Send the private key over a secure
  channel, never through Git.
- If SSH times out, your public IP has probably changed. Update `team_cidrs`
  and apply again.
- Port 6443 is open to Jenkins only, over the k3s **private** IP. To use
  `kubectl` from a laptop, go through an SSH tunnel.
- Grafana is reachable on port 3000 of the k3s server, from `team_cidrs` only.
- Port 8080 is also open to **GitHub's webhook servers** (only them), so a push starts a
  Jenkins build at once. Their IP ranges are read from https://api.github.com/meta during
  `plan`, so they stay current. Turn it off with `allow_github_webhooks = false`.
  The webhook address is in the `github_webhook_url` output; see `jenkins/README.md`.
