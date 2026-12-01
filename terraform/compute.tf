# Two servers: Jenkins and k3s (D-10), Ubuntu 24.04 LTS (D-19).

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

resource "aws_key_pair" "team" {
  key_name   = var.project
  public_key = file(pathexpand(var.public_key_path))
}

locals {
  servers = {
    jenkins = {
      instance_type     = var.jenkins_instance_type
      subnet_id         = aws_subnet.public[0].id
      security_group_id = aws_security_group.jenkins.id
    }
    k3s = {
      instance_type     = var.k3s_instance_type
      subnet_id         = aws_subnet.public[1].id
      security_group_id = aws_security_group.k3s.id
    }
  }
}

resource "aws_instance" "server" {
  for_each = local.servers

  ami                    = data.aws_ami.ubuntu.id
  instance_type          = each.value.instance_type
  subnet_id              = each.value.subnet_id
  vpc_security_group_ids = [each.value.security_group_id]
  key_name               = aws_key_pair.team.key_name

  root_block_device {
    volume_size = var.root_volume_gb
    volume_type = "gp3"
    encrypted   = true
  }

  metadata_options {
    http_tokens = "required"
  }

  # T instances can bill extra for sustained CPU use. "standard" slows them
  # down instead. Other families don't accept this setting.
  dynamic "credit_specification" {
    for_each = startswith(each.value.instance_type, "t") ? [1] : []

    content {
      cpu_credits = "standard"
    }
  }

  tags = {
    Name = "${var.project}-${each.key}"
    role = each.key
  }

  # A newer Ubuntu image must not replace a running server (and its data).
  lifecycle {
    ignore_changes = [ami]
  }

  # Servers need their route to the internet before anything configures them.
  depends_on = [aws_route_table_association.public]
}
