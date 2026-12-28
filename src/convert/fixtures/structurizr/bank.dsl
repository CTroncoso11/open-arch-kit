/*
 * Banco por internet: contexto, contenedores y componentes en un solo modelo.
 */
workspace "Banca digital" "Sistema de banca por internet." {

    model {
        cliente = person "Cliente" "Cliente con cuentas en el banco." "Customer"

        group "Banco" {
            soporte = person "Soporte" "Atiende consultas."
            core = softwareSystem "Core bancario" "Cuentas y transacciones." "Existing System"
            correo = softwareSystem "Correo" "Microsoft Exchange." "Existing System"

            banca = softwareSystem "Banca por internet" "Consulta de saldos y pagos." {
                spa = container "SPA" "Funcionalidad en el navegador." "JavaScript y Angular" "Web Browser"
                movil = container "App móvil" "Subconjunto de funciones." "Xamarin" "Mobile App"
                api = container "API" "API JSON/HTTPS." "Java y Spring MVC" {
                    login = component "Login" "Inicio de sesión." "Spring MVC Rest Controller"
                    cuentas = component "Cuentas" "Resumen de cuentas." "Spring MVC Rest Controller"
                    seguridad = component "Seguridad" "Credenciales y sesiones." "Spring Bean"
                    fachada = component "Fachada core" "Fachada del core bancario que traduce llamadas XML del mainframe a objetos de dominio de la API." "Spring Bean"
                }
                db = container "Base de datos" "Usuarios y accesos." "PostgreSQL 15" "Database"
            }
        }

        # contexto
        cliente -> banca "Consulta saldos y paga con"
        banca -> core "Obtiene cuentas de"
        banca -> correo "Envía correos con"
        correo -> cliente "Envía correos a"
        cliente -> soporte "Pregunta a" "Teléfono"
        soporte -> core "Usa"

        # contenedores
        cliente -> spa "Usa"
        cliente -> movil "Usa"
        api -> correo "Envía correos con" "SMTP"

        # componentes
        spa -> login "Llama a" "JSON/HTTPS"
        spa -> cuentas "Llama a" "JSON/HTTPS"
        movil -> login "Llama a" "JSON/HTTPS"
        login -> seguridad "Usa"
        cuentas -> fachada "Usa"
        seguridad -> db "Lee y escribe" "JDBC"
        fachada -> core "Llama a" "XML/HTTPS"

        deploymentEnvironment "Producción" {
            deploymentNode "Datacenter" {
                containerInstance api
            }
        }
    }

    views {
        systemContext banca "Contexto" {
            include *
            autolayout lr
        }
        container banca "Contenedores" {
            include *
        }
        dynamic api "Login" {
            spa -> login "Envía credenciales"
        }
        styles {
            element "Database" {
                shape cylinder
                background #1168bd
            }
        }
        theme default
    }
}
