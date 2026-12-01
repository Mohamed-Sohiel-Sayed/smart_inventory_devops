# Firewall rules from Architecture section 5.

resource "aws_security_group" "jenkins" {
  name        = "${var.project}-jenkins"
  description = "Jenkins server"
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${var.project}-jenkins" }
}

resource "aws_security_group" "k3s" {
  name        = "${var.project}-k3s"
  description = "k3s server"
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${var.project}-k3s" }
}

# SSH: team only
resource "aws_vpc_security_group_ingress_rule" "jenkins_ssh" {
  for_each = toset(var.team_cidrs)

  security_group_id = aws_security_group.jenkins.id
  description       = "SSH from the team"
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
}

resource "aws_vpc_security_group_ingress_rule" "k3s_ssh" {
  for_each = toset(var.team_cidrs)

  security_group_id = aws_security_group.k3s.id
  description       = "SSH from the team"
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
}

# Jenkins UI: team only
resource "aws_vpc_security_group_ingress_rule" "jenkins_ui" {
  for_each = toset(var.team_cidrs)

  security_group_id = aws_security_group.jenkins.id
  description       = "Jenkins UI from the team"
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 8080
  to_port           = 8080
}

# Dashboard: everyone
resource "aws_vpc_security_group_ingress_rule" "k3s_http" {
  security_group_id = aws_security_group.k3s.id
  description       = "Dashboard"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}

# Grafana (monitoring dashboards): team only
resource "aws_vpc_security_group_ingress_rule" "k3s_grafana" {
  for_each = toset(var.team_cidrs)

  security_group_id = aws_security_group.k3s.id
  description       = "Grafana from the team"
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 3000
  to_port           = 3000
}

# Kubernetes API: Jenkins only. This matches traffic sent to the k3s PRIVATE IP.
resource "aws_vpc_security_group_ingress_rule" "k3s_api_from_jenkins" {
  security_group_id            = aws_security_group.k3s.id
  description                  = "Kubernetes API from Jenkins"
  referenced_security_group_id = aws_security_group.jenkins.id
  ip_protocol                  = "tcp"
  from_port                    = 6443
  to_port                      = 6443
}

# Outbound: needed to download packages and images
resource "aws_vpc_security_group_egress_rule" "jenkins_all" {
  security_group_id = aws_security_group.jenkins.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

resource "aws_vpc_security_group_egress_rule" "k3s_all" {
  security_group_id = aws_security_group.k3s.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}
