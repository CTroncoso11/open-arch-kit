workspace "Despliegue AWS" {
    model {
        live = deploymentEnvironment "Producción" {
            deploymentNode "Amazon Web Services" {
                tags "Amazon Web Services - Cloud"
                region = deploymentNode "us-east-1" {
                    dns = infrastructureNode "Route 53" {
                        tags "Amazon Web Services - Route 53"
                    }
                    lb = infrastructureNode "Balanceador" "Distribuye tráfico" "Elastic Load Balancer"
                    asg = deploymentNode "Autoscaling" "" "EC2" {
                        web = infrastructureNode "Servidor web" "" "Amazon EC2"
                    }
                    rds = deploymentNode "Amazon RDS" {
                        primary = infrastructureNode "MySQL primaria" "" "MySQL 8"
                        replica = infrastructureNode "MySQL réplica" "" "MySQL 8"
                    }
                }
            }
            dns -> lb "Envía solicitudes a" "HTTPS"
            lb -> web "Reparte" "HTTPS"
            web -> primary "Lee y escribe" "MySQL/TLS"
            primary -> replica "Replica"
            web -> rds "Consulta"
        }
        staging = deploymentEnvironment "Staging" {
            deploymentNode "Laptop"
        }
    }
    views {
        deployment * "Producción" {
            include *
        }
    }
}
