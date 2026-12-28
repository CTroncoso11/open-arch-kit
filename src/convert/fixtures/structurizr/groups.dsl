workspace {
    model {
        enterprise "Acme" {
            group "Tiendas" {
                balanza = softwareSystem "Balanza de tienda" "Pesaje y etiquetas." "Device"
                caja = softwareSystem "POS" "Punto de venta."
            }
            group "Central" {
                group "Catálogo" {
                    catalogo = softwareSystem "Core Catálogo" "Precios y productos." {
                        ingest = container "Ingesta" "Lee Pub/Sub por lotes." "NestJS"
                        pg = container "Base de datos" "Tabla consolidada." "PostgreSQL" "Database"
                        bus = container "Eventos" "Publica cambios." "Pub/Sub" "Queue"
                    }
                }
                erp = softwareSystem "SAP" "ERP corporativo." "External"
            }
        }
        proveedor = person "Proveedor" "Envía listas de precios." "External Person"

        erp -> ingest "Publica maestros" "Pub/Sub"
        ingest -> pg "Upsert" "SQL"
        ingest -> bus "Publica cambios"
        bus -> balanza "Sincroniza precios" "HTTP"
        caja -> pg "Consulta precios"
        proveedor -> erp "Carga listas"
        catalogo -> caja "Expone precios"
    }
}
