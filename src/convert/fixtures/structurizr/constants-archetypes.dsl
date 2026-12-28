workspace "Eventos" {
    !const ORG "Acme"
    !constant BROKER "Kafka"

    model {
        archetypes {
            service = container {
                technology "Spring Boot"
                tags "Servicio"
            }
            store = container {
                tags "Database"
            }
            https = -> {
                technology "HTTPS"
            }
        }
        cliente = person "Cliente de ${ORG}" {
            description "Compra online."
        }
        legado = softwareSystem "Sistema legado" {
            location external
            url "https://legacy.example.com"
            properties {
                "owner" "TI"
            }
        }
        plataforma = softwareSystem "Plataforma ${ORG}" {
            pedidos = service "Pedidos"
            stock = service "Stock" {
                technology "Quarkus"
                tags "Interno"
            }
            broker = container "Broker" "Eventos de dominio" "${BROKER}"
            bd = store "Base de pedidos" "" "Redis"
        }
        cliente --https-> pedidos "Crea pedidos"
        pedidos -> broker "Publica" {
            tags "Async"
            technology "${BROKER}"
        }
        broker -> stock "Consume"
        pedidos -> bd "Guarda" "${DESCONOCIDA}"
        stock -> legado "Sincroniza" "SOAP"
        !include otros.dsl
    }
}
