# The Ansible inventory is written by Terraform (D-18).
resource "local_file" "ansible_inventory" {
  filename        = "${path.module}/../ansible/inventory.aws.ini"
  file_permission = "0644"

  content = templatefile("${path.module}/templates/inventory.ini.tftpl", {
    jenkins_public_ip = aws_instance.server["jenkins"].public_ip
    k3s_public_ip     = aws_instance.server["k3s"].public_ip
    k3s_private_ip    = aws_instance.server["k3s"].private_ip
    private_key_path  = var.private_key_path
  })
}

output "jenkins_public_ip" {
  value = aws_instance.server["jenkins"].public_ip
}

output "k3s_public_ip" {
  value = aws_instance.server["k3s"].public_ip
}

output "k3s_private_ip" {
  description = "Jenkins must use this address to reach the Kubernetes API."
  value       = aws_instance.server["k3s"].private_ip
}

output "jenkins_url" {
  value = "http://${aws_instance.server["jenkins"].public_ip}:8080"
}

# Paste into GitHub: repository Settings > Webhooks (changes with every new Jenkins server)
output "github_webhook_url" {
  value = "http://${aws_instance.server["jenkins"].public_ip}:8080/github-webhook/"
}

output "dashboard_url" {
  value = "http://${aws_instance.server["k3s"].public_ip}"
}
