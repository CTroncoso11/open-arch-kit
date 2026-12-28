workspace "Pedidos" {
    !identifiers hierarchical

    model {
        u = person "Usuario"
        shop = softwareSystem "Tienda" {
            web = container "Web" "" "Next.js" {
                -> shop.api "Llama a" "REST"
            }
            api = container "API" "" "Go" {
                this -> shop.db "Lee y escribe" "SQL"
                -> pay.gw "Cobra con" "HTTPS"
            }
            db = container "Base" "" "MongoDB" "Database"
        }
        pay = softwareSystem "Pagos" {
            gw = container "Gateway" "" "Kong"
        }
        u -> shop.web "Compra en"
        u -> shop.nada "Rompe"
    }
}
