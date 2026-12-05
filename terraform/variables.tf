variable "region" {
  description = "AWS region."
  type        = string
  default     = "eu-north-1"
}

variable "project" {
  description = "Prefix for resource names and tags."
  type        = string
  default     = "smart-inventory"
}

variable "team_cidrs" {
  description = "Team public IPs allowed to use SSH and the Jenkins UI, e.g. [\"203.0.113.10/32\"]."
  type        = list(string)

  validation {
    condition = length(var.team_cidrs) > 0 && alltrue([
      for c in var.team_cidrs : can(cidrnetmask(c)) && !endswith(c, "/0")
    ])
    error_message = "List at least one IPv4 CIDR. Opening SSH to the whole internet is not allowed."
  }
}

variable "public_key_path" {
  description = "SSH public key installed on both servers."
  type        = string
  default     = "~/.ssh/smart-inventory.pub"
}

variable "private_key_path" {
  description = "Matching private key. Only its path is written to the Ansible inventory."
  type        = string
  default     = "~/.ssh/smart-inventory"
}

# D-11 (Proposed)
variable "jenkins_instance_type" {
  type    = string
  default = "t3.small"
}

variable "k3s_instance_type" {
  description = "Needs about 4 GB of RAM. Our AWS account is on the Free plan, which refuses t3.medium, so the default is c7i-flex.large (same 4 GB, allowed on the Free plan)."
  type        = string
  default     = "c7i-flex.large"
}

variable "root_volume_gb" {
  description = "Disk size of each server."
  type        = number
  default     = 20
}

variable "vpc_cidr" {
  type    = string
  default = "10.0.0.0/16"
}

variable "public_subnet_cidrs" {
  description = "Subnet A (jenkins) and subnet B (k3s)."
  type        = list(string)
  default     = ["10.0.1.0/24", "10.0.2.0/24"]

  validation {
    condition     = length(var.public_subnet_cidrs) == 2
    error_message = "Exactly two subnets are expected."
  }
}

variable "allow_github_webhooks" {
  description = "Let GitHub's webhook servers reach Jenkins on port 8080, so a push starts a build at once. The IP ranges are read from https://api.github.com/meta."
  type        = bool
  default     = true
}
