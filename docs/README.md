# Capiradar PWA (app web estática)

Aplicación original de seguimiento AIS de cuatro ferris del Río de la Plata. No requiere servidor de aplicación ni instalación de dependencias de desarrollo. El mapa usa MapLibre 4.7.1 (CDN con integridad SRI) y teselas OpenStreetMap. Datos AIS en vivo por HTTPS; no hay datos simulados en la aplicación. Los ejemplos sintéticos solo están en los tests.

## Ejecutar localmente en Windows

Desde PowerShell, situado en el directorio raíz del repositorio:

```powershell
py -m http.server 8080 --directory docs
```

Abrir http://localhost:8080/ en el navegador. No abrir index.html como file://. Para uso desde otros dispositivos y para instalación PWA se necesita HTTPS (localhost es excepción de desarrollo). En Chrome para Android, el botón Instalar o el menú «Añadir a pantalla de inicio» habilita la instalación cuando se satisfacen los requisitos del navegador. El service worker solo guarda los archivos locales de interfaz, no las respuestas AIS ni teselas de terceros.

## Publicación

El contenido de `docs/` puede desplegarse en cualquier alojamiento de archivos estáticos HTTPS. Para GitHub Pages, elegir la rama que contiene esta carpeta y `/docs` en Settings → Pages. GitHub Free no ofrece Pages para repositorios privados; mantener Capiradar privado, salvo autorización explícita para cambiar visibilidad, o usar un alojamiento estático autorizado. El código Android sigue independiente. No hace falta compilar el sitio ni ejecutar Node en el servidor.

## Proveedores

- Open Waters AIS, predeterminado: REST anónimo, CORS abierto. Una consulta a los cuatro MMSI cada 15 segundos con la app visible. La política de User-Agent exime a navegadores. La fecha usada es `position_at`, no la hora de descarga. No se exige cuenta ni credenciales. https://openwaters.io/api/ais/ y https://openwaters.io/api/user-agent/
- AISHub: requiere clave de contribuidor; solo en memoria durante la sesión; consulta HTTPS cada 65 segundos como máximo. El endpoint sin credenciales no devolvió CORS, por lo que no hay garantía de que una solicitud autenticada sea accesible desde navegador. No se usa proxy ni se incluye la clave en archivos o logs. https://www.aishub.net/api
- AISStream: se conserva en el selector como opción no operativa debido a su cierre anunciado y prohibición de conexiones directas de navegador. https://aisstream.io/

Los datos de los cuatro ferris se recibieron vía Open Waters el 30/12/2026; el origen era AISHub, fuente que deja de alimentar Open Waters el 1/1/2027. Hay que volver a verificar la cobertura. Si no hay señal reciente, se conserva únicamente la última posición conocida, atenuada, con edad y proveedor; no se simula el movimiento.

## Límites

Historial IndexedDB, retención de 30 días (limpieza al abrir), eventos y ETA inferidos. El perímetro portuario de 1 km es aproximado; no representa amarre confirmado. ETA por distancia geodésica y velocidad actual, no ruta oficial. Los horarios se ingresan manualmente tras consultar la página oficial; no se automatiza la descarga ni se reutiliza la tabla de la compañía. Ajuste de demora solo con salida cargada y asociación inferida. No usar para navegación marítima. Actualización en primer plano: el teléfono puede suspender la PWA al bloquear pantalla.

Atribución: © OpenStreetMap contributors; Open Waters AIS, fuentes individuales con atribución en el detalle del barco. Los datos no se redistribuyen en esta aplicación. No se solicitan permisos de ubicación.

## Pruebas

```bash
node --test docs/tests/ais.test.mjs
```

Cubre las fechas reales de posición, valores AIS no disponibles, barcos desconocidos, posiciones inválidas, antigüedad, detección de eventos y huecos de cobertura.
