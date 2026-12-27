# Guía de Uso y Dosier de Producto para Web — Gestor Autónomo

> **Documento de traspaso para la web pública y ficha de Google Play Store.**  
> Toda la información recogida en esta guía refleja exclusivamente funcionalidades verificadas en el código fuente actual de **Gestor Autónomo** (identificador de paquete `es.obralocal.app`). No se describen sincronizaciones multi-dispositivo en la nube ni conexiones con bancos o con la Agencia Tributaria porque **no existen** en la arquitectura actual de la aplicación.

---

## 1. Resumen del producto y propuesta de valor

**Gestor Autónomo** es una aplicación Android *offline-first* pensada para autónomos y pequeñas empresas de oficios técnicos, instalaciones y reformas en España (fontanería, electricidad, calefacción/clima, albañilería, pintura y mantenimiento general).

### Propuesta de valor principal
> **Tu oficina de obra en el bolsillo: presupuestos, facturas, tickets, agenda, actas técnicas con firma y control de IVA/IRPF en tu propio teléfono, 100 % operativo sin cobertura y sin enviar tus datos de negocio a servidores externos.**

### Pilares diferenciales reales
* **Privacidad local total en el dispositivo:** Todos los datos de clientes, obras, presupuestos, facturas, tickets, fotos de diario, actas técnicas, tarifario y conversaciones se almacenan en una base de datos SQLite local (`Capacitor SQLite` en Android; `SQLite WASM + OPFS` en entorno web) y en el almacenamiento interno del terminal. No existe base de datos remota de clientes ni sincronización en la nube.
* **Funciona a pie de obra sin cobertura:** El asistente conversacional determinista en español, el reconocimiento óptico de tickets (Tesseract OCR en español), la generación de documentos PDF A4, la marca de agua fotográfica en Canvas, las notificaciones fiscales locales y la firma táctil en pantalla se ejecutan íntegramente en el dispositivo.
* **Control humano obligatorio antes de guardar o emitir:** El asistente propone borradores mediante fichas visuales interactivas (presupuestos, tickets, altas de cliente, partes de jornada o facturas), pero ninguna acción económica o documental crítica se guarda sin que el profesional la revise y confirme explícitamente.
* **Adaptación específica al mercado español:** Validación estricta de NIF/NIE/CIF, tipos de IVA españoles (21 %, 10 %, 4 % y 0 %), reserva configurable de IRPF, calendario orientativo de 13 modelos de la AEAT en Territorio Común y actas técnicas de puesta en marcha orientadas al REBT y al CTE DB HS-4.

---

## 2. Perfil de usuario y problemas que resuelve

### A quién va dirigida
* Instaladores electricistas, fontaneros, técnicos de climatización/calderas, reformistas, pintores y profesionales de mantenimiento en España que trabajan sobre el terreno (viviendas en reforma, sótanos, cuartos de calderas o locales sin cobertura).

### Problemas cotidianos que resuelve
1. **Presupuestos rápidos desde la propia obra:** En lugar de anotar medidas en un papel y pasarlas a limpio por la noche, el profesional dicta por voz o escribe lo que necesita el cliente y obtiene al instante una ficha editable con partidas de su propio tarifario y materiales, lista para previsualizar y exportar en PDF con su logotipo e IBAN.
2. **Saber cuánto dinero es realmente libre frente a Hacienda:** La **Hucha Fiscal** separa automáticamente en tiempo real el **Libre real (Disponible)** del dinero **Intocable para Hacienda** (IVA neto a reservar/compensar + reserva configurable de IRPF), cruzando lo cobrado con los tickets de gasto deducibles.
3. **Tickets de ferretería y suministros sin perderlos ni acumularlos:** Con dos toques desde la cámara o galería, el escáner OCR offline extrae proveedor, NIF/CIF, fecha, base, IVA y total, permite corregirlo si hace falta y lo imputa a una obra concreta o a gasto general dentro de su trimestre fiscal.
4. **Actas técnicas firmadas al momento:** Permite documentar la memoria técnica, las mediciones reglamentarias (electricidad REBT, fontanería/ACS o mixta), hasta 4 fotografías anexas y recoger la firma manuscrita en pantalla tanto del instalador como del cliente para entregar el acta en PDF en el acto.
5. **Respaldo documental ante incidencias:** El diario de obra sella automáticamente cada fotografía con la marca inferior `GESTOR AUTÓNOMO · Código de obra · Cliente · Fecha y hora`.

---

## 3. Guía paso a paso por módulo

### 3.1. Creación de cuenta, acceso y personalización inicial (*Onboarding*)
1. **Registro e inicio de sesión (`AuthScreen`):**
   * El usuario introduce su nombre o nombre comercial, correo electrónico y contraseña (mínimo 6 caracteres).
   * Cuando la configuración de autenticación está activa, el alta, el inicio de sesión y el restablecimiento de contraseña por correo se gestionan mediante **Firebase Authentication**, sincronizando la ficha de acceso en SQLite local. Si posteriormente el dispositivo está sin cobertura (sótano u obra) y ya existe una cuenta local en ese teléfono, la app permite iniciar sesión offline comprobando la credencial almacenada localmente.
   * La autenticación solo cubre la identidad de acceso (y, en Android Play Store, la comprobación de suscripción mediante Google Play Billing / RevenueCat con un margen offline de hasta 72 horas); **los datos de clientes, obras y facturación no salen del dispositivo**.
2. **Asistente inicial en 2 pasos (`OnboardingWizard`):**
   * **Paso 1 (Identidad y PDF):** Nombre o razón social, NIF/NIE/CIF (validado por dígito de control), teléfono, domicilio fiscal, IBAN para cobros, carga de logotipo propio (PNG/JPG/WebP) y elección de paleta de color para los PDFs (6 paletas disponibles).
   * **Paso 2 (Tarifa, impuestos, horario y arranque rápido):** Tarifa base por hora (€/h), IVA por defecto, % de reserva de IRPF, horario laboral habitual (días y turnos de mañana/tarde), activación rápida de plantillas predefinidas de partidas, importador offline de tarifas/presupuestos anteriores (PDF, imagen, TXT o CSV) y opción directa de restaurar una copia de seguridad previa.

### 3.2. Inicio y navegación general (`HomeHubView`)
* La pantalla principal muestra el saludo personalizado con el distintivo **«100 % Local · Sin nube»**, un resumen en vivo de la **Hucha Fiscal** del trimestre actual (dos tarjetas tipo nota: *Libre real* en verde y *Hacienda Intocable* en amarillo, más barra proporcional), la tarjeta destacada de acceso al **Asistente de Obra**, avisos de plazos fiscales próximos y la cuadrícula de módulos.
* La barra inferior fija mantiene siempre accesibles tres acciones con una mano: **Inicio**, **Voz** (botón central flotante para dictado global desde cualquier pantalla) y **Volver** (respetando la prioridad de cierre de modales/cajones en Android). En la cabecera están el **menú lateral** (hilos de conversación, herramientas y ajustes) y el botón rápido de **Cámara / Escáner**.

### 3.3. Asistente por voz y texto con revisión humana (`GlobalVoiceOverlay` y `ChatTimelineView`)
1. Pulsa **Voz** desde cualquier pantalla (o escribe directamente en la barra inferior del chat).
2. En Android utiliza el reconocimiento de voz nativo en español (`es-ES`), permitiendo hacer pausas y revisar o editar el texto transcrito antes de pulsar **Enviar**.
3. El motor determinista offline interpreta intenciones en español sin enviar audio ni textos de negocio a internet:
   * **Crear presupuestos** (*«Presupuesto para Marta Ruiz: 2 puntos de luz a 65 euros»*).
   * **Registrar tickets/gastos** (*«Gasto en Obramat de 85,50 euros»*).
   * **Consultar la Hucha Fiscal y cobros** (*«¿Cuánto me falta por cobrar?»*, *«Enséñame la hucha fiscal»*).
   * **Emitir anticipos o facturas** y **consultar datos de clientes u obras**.
   * **Planificar citas, jornadas o añadir notas al diario de obra**.
4. **Freno de mano humano (HITL):** Cuando una orden implica crear o modificar registros, el asistente no ejecuta a ciegas: abre una ficha interactiva a pantalla completa (por ejemplo `QuoteBuilderWidget` o `TicketOcrValidatorWidget`) para revisar precios, partidas o cliente y aprobar o descartar.
5. Además, cada respuesta del asistente incluye la opción visible **«Reportar respuesta»** para marcar incidencias localmente (cumplimiento de transparencia en IA generativa/asistida).

### 3.4. Presupuestos, facturas correlativas y PDFs (`QuotesView`, `QuoteDetailView`, `InvoiceDetailView`)
1. **Presupuestos (`PRE-YYYY-XXX`):**
   * Soportan **4 modalidades de cobro** configurables por defecto o por obra: *Solo partidas*, *Partidas + Precio por hora*, *Partidas + Fijo de mano de obra* y *Solo mano de obra* (por horas o precio cerrado).
   * Permiten añadir partidas desde el **Tarifario**, materiales del **Catálogo de Materiales** o líneas manuales, configurar validez en días, métodos de pago (transferencia con IBAN, efectivo, Bizum, tarjeta), fraccionamiento de pagos (hasta 4 hitos que suman 100 %) y anexos adjuntos.
   * Estados completos: `Borrador`, `Enviado`, `Aceptado` y `Rechazado`.
2. **Facturación correlativa (`ANT-YYYY-XXX` y `FAC-YYYY-XXX`):**
   * Desde un presupuesto aceptado u obra, el profesional puede emitir **Factura de anticipo** (por defecto 40 %, serie `ANT`), **Factura final de liquidación** (descontando automáticamente base e IVA del anticipo vinculado) o **Factura completa** (serie `FAC`).
   * Cada factura exige datos fiscales válidos (NIF/CIF y domicilio) de emisor y cliente, controla el vencimiento y permite marcar el **cobro real** con fecha y trimestre de imputación (`Pendiente de cobro`, `Pagado`, `Vencido`).
3. **Generación y envío de PDF:**
   * Motor local con `pdfmake` en A4 con el logotipo del autónomo, datos fiscales, paleta elegida, desglose por partidas e IVA e IBAN. Incluye **vista previa integrada** (`DocumentPreviewModal`) y botón para compartir por el selector nativo del sistema (WhatsApp, correo, etc.).
   * También permite generar un **Parte / Orden de trabajo en PDF** sin precios para llevar a obra.

### 3.5. Obras y diario fotográfico con marca de agua (`JobsView` y `JobDetailDrawer`)
* Cada obra (`OBR-YYYY-XXX`) sigue su ciclo (`Pendiente`, `En curso`, `Finalizado`, `Cancelado`) y centraliza en un único expediente: cliente, dirección, fechas, comparativa de horas planificadas vs. reales, presupuestos, facturas, tickets imputados, actas técnicas y **análisis de rentabilidad neta** de la obra.
* **Diario de obra:** Permite registrar entradas clasificadas como `Antes`, `Después` o `Nota`. Al capturar o adjuntar una foto desde la app, se comprime localmente (máx. 1600 px JPEG) y Canvas estampa de forma automática una banda inferior con:  
  `GESTOR AUTÓNOMO · [Código de obra] · [Cliente] · [Fecha y hora]`.

### 3.6. Escáner OCR de tickets de gasto (`TicketOcrValidatorWidget` y `TicketDetailView`)
1. Desde el botón superior de cámara o desde la Hucha Fiscal, elige **Escanear ticket de gasto** (cámara, escáner documental multi-página o galería) o **Alta manual**.
2. **Tesseract OCR offline en español** procesa la imagen en el dispositivo y extrae proveedor, NIF/CIF, fecha, base imponible, tipo de IVA (`0 %`, `4 %`, `10 %`, `21 %` o `mixed`) y total.
3. Antes de guardar, la ficha de revisión permite corregir cualquier campo, elegir categoría (`materiales`, `combustible`, `herramientas`, `subcontrata`, `otros`) e imputar el ticket a una obra concreta o a gasto general. Los documentos y justificantes escaneados también pueden organizarse en la **Carpeta de Documentos** por categorías.

### 3.7. Hucha Fiscal (`FiscalDashboardView`)
* Panel trimestral (`YYYY-T1` a `T4`) que calcula en tiempo real:
  * **Hacienda Intocable:** Suma de IVA neto a reservar (IVA repercutido en facturas menos IVA soportado en tickets deducibles; si es negativo muestra IVA a compensar) + reserva de IRPF (porcentaje configurable sobre el rendimiento neto; por defecto 20 %).
  * **Libre real (Disponible):** Dinero cobrado en el trimestre menos gastos deducibles y reserva fiscal.
  * **Gráfico de reparto de cada euro** (% beneficio limpio, % gastos, % IVA + IRPF).
  * **Resumen de cobros** (cobrado en el trimestre, cobros de trimestres anteriores, pendiente de cobro y vencido) y **rentabilidad desglosada por obra**.

### 3.8. Agenda y Calendario Fiscal orientativo de 13 modelos AEAT (`CalendarScheduleView`)
* Reúne 4 pestañas: **Mes**, **Semana**, **Obras** y **Hacienda**.
* Permite planificar obras (aplicando automáticamente tu horario laboral por defecto), registrar citas de duración inferior a un día y anotar **partes de jornada** con horas reales trabajadas y motivo de desviación.
* **Calendario Fiscal (Territorio Común — AEAT):**
  * Incluye **13 modelos fiscales españoles** activables según tu situación:
    * *Trimestrales:* `Mod. 303` (IVA), `Mod. 130` (IRPF Estimación Directa), `Mod. 131` (Módulos), `Mod. 111` (Retenciones trabajo/profesionales), `Mod. 115` (Alquileres), `Mod. 349` (Operaciones intracomunitarias) y `Mod. 309` (IVA no periódico).
    * *Anuales / Puntuales:* `Mod. 390` (Resumen anual IVA), `Mod. 190` (Resumen anual 111), `Mod. 180` (Resumen anual 115), `Mod. 347` (Operaciones > 3.005,06 €), `Mod. 100` (Renta) y `Mod. 102` (2.º plazo Renta).
  * Ajusta vencimientos a días hábiles considerando fines de semana y festivos nacionales en España, muestra fechas límite orientativas de domiciliación bancaria y permite marcar cada obligación como `Pendiente`, `Presentado` o `No aplica`.
  * En Android programa **notificaciones locales a las 09:00** (sin internet) para avisar antes de que venza cada plazo.

### 3.9. Actas Técnicas de Puesta en Marcha y firma en pantalla (`ActasView` y `ActaPuestaEnMarchaView`)
* Diseñadas para dejar constancia técnica al finalizar una instalación en **Electricidad** (REBT), **Fontanería y ACS** (CTE DB HS-4) o **Mixta**, bajo cuatro tipos de actuación (*Obra nueva*, *Reforma integral*, *Modificación parcial*, *Reparación / Sustitución*).
* Pueden completarse de dos modos intercambiables: **Modo Guiado (Asistente paso a paso)** o **Rellenar Libremente** en 7 bloques colapsables:
  1. Identificación y trazabilidad (código correlativo `ACT-YYYY-XXX`, fecha, ubicación).
  2. Datos de empresa instaladora (registro, técnico, DNI, carné) y cliente.
  3. Memoria técnica (tensión 230V/400V, IGA, sobretensiones, diferencial, tabla de circuitos; o redes AFCH/ACS/Retorno/Saneamiento, material y diámetros).
  4. Protocolo de verificación y pruebas en obra (aislamiento en MΩ, tierra en Ω, disparo diferencial en ms, tensión comprobada; o presión de prueba en bar, duración, estanqueidad, presión de servicio, temperatura ACS) con dictamen **APTO**.
  5. Hasta **4 fotografías anexas** con pie de foto.
  6. Cláusulas de conformidad, recepción del cliente, instrucciones de mantenimiento y garantía configurable (por defecto 24 meses).
  7. **Firma manuscrita digital en pantalla** (`SignaturePadModal`) para instalador y cliente, generando el **Acta oficial en PDF** lista para previsualizar o compartir.

### 3.10. Copias de seguridad cifradas (`AES-256-GCM`) y eliminación de cuenta (`SettingsSheet`)
* **Copia de seguridad local portátil (`obralocal-backup-v1`):**
  * Desde **Ajustes > Copia de seguridad y restauración**, el usuario puede exportar toda su base de datos (ajustes, perfil de instalador, contadores correlativos, clientes, tarifario, materiales, obras, presupuestos, partidas, facturas, tickets, diario de obra, correcciones, agenda, estados fiscales y actas, junto con logotipo y firmas en base64) a un archivo `.json`.
  * Si se introduce una contraseña opcional, el archivo se cifra en el dispositivo mediante **PBKDF2-SHA256** (210.000 iteraciones y *salt* aleatorio de 16 bytes) + **AES-256-GCM** (IV aleatorio de 12 bytes). Al restaurar la copia en otro teléfono o tras reinstalar, basta seleccionar el `.json` e introducir la contraseña.
  * *Nota sobre archivos adjuntos:* los ficheros locales referenciados por ruta interna (PDFs generados o fotos guardadas en carpetas del dispositivo) residen en el almacenamiento local del terminal y no se empaquetan dentro del JSON si no están embebidos como imagen codificada.
  * También existe la opción **«Empezar en limpio»** para reiniciar la base de datos con contadores a cero (o personalizados para continuar la numeración previa del año).
* **Eliminación de cuenta y datos locales:**
  * Desde **Ajustes > Cuenta y suscripción**, el usuario puede pulsar **«Eliminar cuenta»**, reautenticarse por seguridad si Firebase lo solicita y elegir si desea **borrar también todos los datos locales** del teléfono (obras, clientes, facturas, actas y carpeta de documentos).
  * La interfaz recuerda de forma explícita que eliminar la cuenta de acceso **no cancela automáticamente** una suscripción activa en Google Play, facilitando un acceso directo a la gestión de suscripciones de Google Play Store.

---

## 4. Tabla de mapeo visual para la web

Todas las capturas están en `docs/web-kit/screenshots/` en formato PNG opaco de 24 bits (`RGB`), resolución exacta `1080 × 1920 px` (relación 9:16), listas tanto para la web pública como para la ficha de Google Play Store.

| Archivo | Pantalla real capturada | Título sugerido | Frase corta de beneficio | Sección recomendada en la landing |
| :--- | :--- | :--- | :--- | :--- |
| `01-inicio.png` | `HomeHubView` (`#/inicio`) | **Tu oficina de obra en un vistazo** | Controla tu dinero libre real, lo reservado para Hacienda y tus módulos activos sin depender de internet. | **Hero** |
| `02-asistente-voz.png` | `ChatTimelineView` (`#/asistente`) | **Dicta por voz, revisa y genera el PDF** | Pide un presupuesto o consulta tus cobros en lenguaje natural y confirma siempre antes de guardar. | **Flujo de uso** |
| `03-presupuestos.png` | `QuoteDetailView` (`#/presupuestos/...`) | **Presupuestos claros con partidas e IVA** | Desglosa trabajos, materiales, base imponible, IVA aplicable y total listo para enviar en PDF. | **Funcionalidades** |
| `04-facturas.png` | `InvoiceDetailView` (`#/facturas/...`) | **Facturas correlativas y control de cobro** | Emite anticipos o facturas finales con tu NIF e IBAN y marca al instante cuándo las cobras. | **Funcionalidades** |
| `05-obras-diario.png` | `JobDetailDrawer` (`#/obras?job=...`) | **Cada obra con su diario y gastos al día** | Reúne actas, facturas, tickets de material y notas cronológicas del avance en un mismo expediente. | **Flujo de uso** |
| `06-hucha-fiscal.png` | `FiscalDashboardView` (`#/hucha`) | **Hucha Fiscal: Libre real vs. Hacienda** | Separa automáticamente IVA e IRPF de cada euro cobrado para llegar sin sustos al trimestre. | **Funcionalidades** (y bloque destacado secundario en Hero) |
| `07-calendario-fiscal.png` | `CalendarScheduleView` (`#/calendario?tab=hacienda`) | **13 modelos AEAT y avisos locales** | Activa solo tus modelos fiscales y consulta plazos orientativos ajustados a días hábiles sin conexión. | **Funcionalidades** |
| `08-actas-tecnicas.png` | `ActaPuestaEnMarchaView` (`#/actas/...`) | **Actas técnicas con doble firma en pantalla** | Documenta pruebas reglamentarias REBT o CTE y recoge la firma del instalador y del cliente al terminar. | **Funcionalidades** / Diferenciador instaladores |
| `09-clientes-tarifario.png` | `ClientsView` (`#/clientes`) | **Tus clientes y datos fiscales siempre a mano** | Fichas locales con NIF/CIF validado, dirección de obra e historial completo de presupuestos y trabajos. | **Privacidad / Offline** (y directorio de uso) |

---

## 5. Preguntas frecuentes (FAQ) reales

### ¿Funciona realmente sin internet?
**Sí.** Toda la operativa diaria —base de datos SQLite local, creación de presupuestos y facturas, generación de PDFs, escáner OCR de tickets, cálculo de la Hucha Fiscal, diario fotográfico con marca de agua, agenda, actas técnicas con firma en pantalla y notificaciones locales— funciona al 100 % sin conexión, incluso en sótanos, garajes o viviendas sin cobertura. Solo necesitas internet puntualmente para iniciar sesión por primera vez / recuperar contraseña (Firebase Auth), verificar o gestionar la suscripción en Google Play (con un margen offline integrado de hasta 72 horas) o compartir un PDF por WhatsApp/correo si lo envías en ese momento.

### ¿Dónde se guardan mis clientes, presupuestos, facturas y tickets?
**Únicamente en tu teléfono.** Gestor Autónomo no sube tus clientes, importes, tickets ni fotografías a ningún servidor propio ni sincroniza datos entre varios dispositivos. Si desinstalas la app o cambias de móvil sin haber exportado antes una copia de seguridad, esos datos locales no se pueden recuperar desde la nube.

### ¿Cómo cambio de móvil o hago una copia de seguridad?
Desde **Ajustes > Copia de seguridad y restauración** puedes pulsar **Exportar copia** para generar un archivo `.json` con toda tu base de datos y configuración. Si introduces una contraseña antes de exportar, la copia se cifra localmente con **AES-256-GCM** y derivación **PBKDF2-SHA256** (210.000 iteraciones). Guarda ese archivo en tu ordenador, disco externo o nube personal y recupéralo en el nuevo dispositivo con **Importar copia** (o desde el asistente de bienvenida inicial).

### ¿Se conecta con mi banco o presenta los impuestos ante Hacienda (AEAT)?
**No.** Gestor Autónomo no tiene conexión bancaria (no lee movimientos ni saldos de tu cuenta) ni está conectada con la Sede Electrónica de la AEAT. Los importes de cobro los marcas tú manualmente en cada factura, y los cálculos fiscales y fechas de modelos son **herramientas de apoyo y organización personal**.

### ¿Sustituye esta aplicación a un gestor o asesor fiscal?
**No.** Ni la Hucha Fiscal ni el Calendario Fiscal sustituyen el criterio de un asesor fiscal, contable o gestor administrativo, ni la app está afiliada o vinculada a la Agencia Estatal de Administración Tributaria (AEAT). Los plazos fiscales mostrados son orientativos para Territorio Común (teniendo en cuenta festivos nacionales, pero pudiendo variar según festivos autonómicos o locales y normativa específica de tu actividad o territorio foral). La revisión y presentación oficial de declaraciones corresponde siempre al contribuyente o a su asesor.

### ¿Cómo elimino mi cuenta y qué pasa con mi suscripción?
Puedes eliminar tu cuenta desde **Ajustes > Cuenta y suscripción > Eliminar cuenta**, eligiendo si además deseas borrar todos los datos locales del dispositivo. Importante: **eliminar tu cuenta en la app no cancela automáticamente una suscripción activa** en Google Play; debes cancelarla previamente desde **Google Play Store > Pagos y suscripciones** (dispones de un enlace directo desde los propios ajustes de la app).

---

## 6. Estado actual y nota de precios

* **Estado actual del producto:** La aplicación se encuentra actualmente en **Beta cerrada en Google Play** (`es.obralocal.app`) para dispositivos Android, con acceso mediante invitación de prueba durante la fase de validación previa al lanzamiento público en España.
* **Planes y precios futuros:**

> `[ESPACIO EDITABLE PARA PLANES Y PRECIOS DE LANZAMIENTO]`  
> *Completa aquí las condiciones comerciales definitivas cuando se cierre la Beta cerrada y se publique en Producción en Google Play:*
> * **Prueba gratuita:** `[Ej. 7 días gratis / por definir]`
> * **Plan Mensual:** `[Precio mensual editable €/mes, IVA incluido]`
> * **Plan Anual:** `[Precio anual editable €/año, IVA incluido]`
> * **Gestión y cancelación:** `[Enlace o texto legal sobre suscripción en Google Play]`
