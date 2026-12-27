# CONTEXTO_WEB.md — Fuente de verdad para la web oficial y posicionamiento de **Gestor Autónomo**

> **Propósito de este documento:** Servir como única fuente de verdad comercial, funcional y visual para diseñar en un proyecto aparte la página web oficial de la aplicación, así como su estrategia de posicionamiento (SEO, GEO, chatbots y ASO). Toda la información aquí recogida ha sido verificada directamente en el código actual de la aplicación (versión **1.6.2**, compilación Android `11`). Todo lo que no figura implementado o requiere decisión comercial aparece marcado como **`[Por confirmar]`**.

---

## 1. Identidad de la app

* **Nombre del producto:** **Gestor Autónomo**
  * *Nota interna de marca:* En el código base, el identificador de paquete Android (`es.obralocal.app`) y el nombre interno del proyecto (`obralocal-ai`) conservan la denominación original **ObraLocal AI**, aunque toda la interfaz visible, el manifiesto web, los PDFs generados y las compilaciones Android utilizan **Gestor Autónomo**. `[Por confirmar]` si la marca pública en la web, dominio y tiendas será exclusivamente **Gestor Autónomo** o si se vinculará con **ObraLocal**.
* **Plataformas disponibles actualmente:**
  * **Android (app nativa):** Compilada y empaquetada mediante Capacitor, con instaladores APK generados hasta la versión `1.6.2` (`releases/GestorAutonomo-v1.6.2.apk`) y sistema integrado de aviso y descarga de actualizaciones dentro de la propia app.
  * **Web / PWA (Aplicación Web Progresiva):** Arranque inmediato en navegador con soporte de almacenamiento local persistente y funcionamiento sin conexión tras la primera carga.
  * **iOS (iPhone / iPad):** `[Por confirmar]` Existen referencias de configuración en el proyecto, pero **no hay carpeta ni compilación iOS generada** en el estado actual del repositorio.
* **Propuesta principal en una frase:**
  > **Tu oficina de obra en el bolsillo: presupuestos, facturas, tickets, agenda, actas técnicas y previsión de impuestos en tu móvil, 100 % sin conexión y sin enviar tus datos a la nube.**
* **Público objetivo (autónomo / profesional al que va dirigida):**
  * Autónomos y pequeñas empresas de **oficios técnicos, instalaciones y reformas en España** (fontanería, calefacción, electricidad, albañilería, pintura y mantenimiento general).
  * Especialmente diseñada para el profesional que trabaja **a pie de obra** (sótanos, cuartos de calderas, viviendas en reforma con mala cobertura, con las manos ocupadas o poco tiempo para sentarse frente al ordenador al final del día).
  * Adaptada al sistema fiscal y documental español (NIF/CIF, IVA al 21 % / 10 % / 4 % / 0 %, reserva de IRPF, calendario de modelos de Hacienda/AEAT, boletines/actas de puesta en marcha según REBT y CTE).

---

## 2. Problemas que resuelve

El proyecto ataca directamente las fricciones cotidianas del autónomo técnico en obra:

1. **"He cobrado 2.000 €, pero no sé cuánto es realmente mío y cuánto es de Hacienda":**
   * Elimina el susto del trimestre separando automáticamente en tiempo real el **dinero libre real** del **dinero intocable para impuestos** (IVA neto a reservar + reserva configurable de IRPF, por defecto 20 %), descontando además los gastos deducibles de la obra y del trimestre.
2. **Perder horas por la noche pasando presupuestos y facturas a limpio:**
   * Permite dictar por voz o escribir con lenguaje natural lo que necesita el cliente (por ejemplo: *"Presupuesto para reforma de baño: 1 plato de ducha"*) y generar en segundos un borrador editable con precios de tu propio tarifario, listo para convertir en PDF profesional con tu logotipo e IBAN.
3. **Tickets de ferretería y suministros perdidos, arrugados o sin contabilizar:**
   * Con dos toques (Cámara -> Escanear ticket), la app lee el ticket sin internet, extrae importes e IVA, lo vincula a una obra o a "Gasto general" y lo archiva en su trimestre fiscal correspondiente.
4. **Miedo a que una app o IA "haga cosas por su cuenta":**
   * Ninguna acción crítica (guardar un presupuesto, archivar un gasto, emitir una factura correlativa o compartir un documento con el cliente) se ejecuta a ciegas: el asistente siempre presenta una **ficha visual previa para revisar, editar y confirmar** antes de guardar.
5. **Trabajar en obras sin cobertura o depender de suscripciones en la nube:**
   * Todo funciona en el propio teléfono (base de datos local, lectura de tickets, generación de PDFs y dictado). No hay servidores externos ni cuotas de nube detrás de tus presupuestos o clientes.
6. **Olvidar plazos trimestrales o anuales de Hacienda:**
   * Incluye un calendario fiscal español configurable con recordatorios locales (a las 09:00 en Android) adaptados a los modelos que realmente presenta cada autónomo.
7. **Falta de respaldo técnico y fotográfico ante reclamaciones de clientes:**
   * Permite hacer fotos de obra con marca de agua automática (nombre de la app, código de obra, cliente y fecha/hora) y emitir **Actas técnicas de puesta en marcha** (electricidad, fontanería o mixtas) con firma manuscrita en pantalla de instalador y cliente.

---

## 3. Funcionalidades reales (verificadas en la app actual)

> Todas las funcionalidades listadas a continuación existen y están implementadas hoy en el código fuente.

### 3.1. Funcionalidades principales

1. **Hucha Fiscal y Control Económico Trimestral:**
   * Cálculo en tiempo real de **Dinero Libre Real (Disponible)** frente a **Hacienda (Intocable)** por trimestre (`YYYY-T1` a `T4`), mostrando una barra visual de proporción (% tuyo vs. % IVA + IRPF).
   * Desglose de IVA repercutido en facturas, IVA soportado en tickets deducibles, IVA neto a reservar o compensar, y cálculo configurable de reserva de IRPF.
   * Seguimiento de cobrado en el trimestre, cobros de trimestres anteriores y facturas pendientes de cobro o vencidas.
   * **Análisis de rentabilidad por obra:** Comparativa de base presupuestada, facturada, gastos en tickets, horas reales trabajadas y beneficio neto por cada obra.

2. **Asistente de Obra Conversacional (Voz y Texto, 100 % Local):**
   * Barra global de **Voz** siempre accesible desde cualquier pantalla, con dictado continuo en español que permite hacer pausas, revisar y editar el texto antes de enviarlo.
   * Reconocimiento de intenciones en español sin conexión para: crear presupuestos, registrar tickets, consultar la Hucha Fiscal, emitir facturas/anticipos, registrar fotos/notas en el diario de obra, planificar trabajos u horas en agenda, crear clientes o responder consultas sobre tus propios datos guardados.
   * **Desambiguación guiada:** Si dices un nombre ambiguo o incompleto, el asistente te pregunta con botones claros a qué cliente, obra o presupuesto te refieres.
   * **Control humano obligatorio:** Las acciones importantes abren tarjetas editables de revisión (aprobar, editar o cancelar) antes de aplicarse.

3. **Presupuestos Profesionales y Modalidades de Cobro Flexibles:**
   * Creación por voz, texto o formulario manual, con búsqueda rápida en tu **Tarifario** y catálogo de **Materiales**.
   * **4 modalidades de cobro configurables** (por defecto en Personalización y ajustables por obra/presupuesto):
     1. *Solo partidas / Tarifario* (partidas con precio unitario).
     2. *Partidas + Precio por hora* (suma de partidas + horas estimadas × tarifa/hora).
     3. *Partidas + Fijo de mano de obra* (suma de partidas + importe cerrado).
     4. *Solo mano de obra* (por horas o precio cerrado, ocultando desglose unitario si se prefiere).
   * Gestión de **validez del presupuesto** (días de vigencia), **métodos de pago aceptados** (transferencia con IBAN automático, efectivo, Bizum, tarjeta), **calendario de hitos/plazos de pago** (ej. 40 % anticipo / 60 % al finalizar) y **anexos en imagen** extraídos o adjuntados.
   * Estados completos (`Borrador`, `Enviado`, `Aceptado`, `Rechazado`) y conversión directa a obra/facturación.
   * **Generación de PDF profesional** (A4, con tu logotipo, datos fiscales, colores claros y pie de página) con vista previa y botón para compartir directamente por WhatsApp o el menú compartir del dispositivo.

4. **Gestión Integral de Obras (Expedientes):**
   * Ciclo completo de obra (`Pendiente`, `En curso`, `Finalizado`, `Cancelado`) con código correlativo automático (`OBR-YYYY-XXX`).
   * Ficha única por obra que agrupa: cliente, dirección, fechas y horas planificadas vs. reales, presupuesto(s) vinculado(s), facturas emitidas, tickets de gasto, diario fotográfico, actas técnicas y rentabilidad de la obra.
   * Generación de **Parte / Orden de Trabajo en PDF** (sin precios, pensado para llevar a obra o entregar al operario/técnico).

5. **Facturación Correlativa (Anticipos y Facturas Finales/Completas):**
   * Emisión guiada con confirmación previa de **Facturas de anticipo** (por ejemplo 40 %, serie `ANT-YYYY-XXX`), **Facturas finales de liquidación** (descontando automáticamente el anticipo ya facturado) o **Facturas completas** (serie `FAC-YYYY-XXX`).
   * Control de estado de cobro (`Pendiente de cobro`, `Pagado` con fecha real de cobro y trimestre de imputación, `Vencido`), previsualización PDF y envío directo al cliente.

6. **Escáner de Tickets de Gasto con OCR Offline:**
   * Captura desde cámara o galería con extracción automática sin internet (Tesseract en español) de proveedor, NIF/CIF, fecha, base imponible, IVA (21 %, 10 %, 4 %, 0 %) y total.
   * Ficha de revisión para corregir cualquier dato, categorizar el gasto (Materiales, Combustible, Herramientas, Subcontrata, Otros) y asignarlo a una obra concreta o a "Gasto general".
   * También permite alta manual rápida de tickets sin foto.

7. **Agenda, Calendario y Partes de Jornada:**
   * Cuatro vistas integradas en Calendario: **Mes**, **Semana**, **Obras** y **Hacienda**.
   * Horario laboral habitual configurable (días laborables, turno de mañana y turno de tarde) que se aplica automáticamente al crear obras con fechas.
   * Registro rápido de citas de menos de un día (selector de duración) y **partes de jornada** con comparativa de horas planificadas frente a horas reales trabajadas (y dictado por voz en formularios).

8. **Calendario Fiscal Español (AEAT) y Alertas Locales:**
   * Seguimiento de **13 modelos fiscales españoles** activables según el perfil del autónomo:
     * *Trimestrales:* Mod. 303 (IVA), Mod. 130 (IRPF Estimación Directa), Mod. 131 (Módulos), Mod. 111 (Retenciones profesionales/nóminas), Mod. 115 (Alquileres), Mod. 349 (Intracomunitarias), Mod. 309 (IVA no periódico).
     * *Anuales / Puntuales:* Mod. 390 (Resumen IVA), Mod. 190, Mod. 180, Mod. 347 (Operaciones > 3.005,06 €), Mod. 100 (Renta), Mod. 102 (2.º plazo Renta).
   * Ajuste automático a días hábiles considerando fines de semana y festivos nacionales en España, más fechas límite de domiciliación bancaria.
   * Banners de alerta en Inicio y Agenda + **notificaciones locales programadas en Android** (a las 09:00, sin internet), pudiendo marcar cada modelo como *Presentado* o *No aplica*.

9. **Actas Técnicas de Puesta en Marcha y Firma en Pantalla:**
   * Especialidades cubiertas: **Electricidad** (REBT), **Fontanería y ACS** (CTE DB HS-4) o **Mixta**.
   * Dos formas de rellenarlas: **Modo libre por bloques** o **Asistente guiado paso a paso** (por chat o voz).
   * Incluye: datos de empresa instaladora y técnico autorizado (carné y registro), memoria técnica (tensión, IGA, diferencial, circuitos, tuberías, llaves de corte), valores de pruebas reglamentarias (aislamiento, tierra, disparo diferencial, presión de prueba, estanqueidad), hasta **4 fotografías anexas**, cláusulas legales de conformidad, mantenimiento y garantía configurable (por defecto 24 meses).
   * **Firma manuscrita digital** en pantalla para el instalador y para el cliente, más generación de **Acta oficial en PDF**.

10. **Diario de Obra con Fotos Selladas:**
    * Categorías visuales (`Antes`, `Durante`, `Después`, `Incidencia`).
    * Cada fotografía se comprime localmente y recibe automáticamente una **banda inferior sellada (marca de agua)** con `GESTOR AUTÓNOMO · Código de obra · Cliente · Fecha y hora`.

---

### 3.2. Funcionalidades secundarias y de apoyo

* **Personalización, Tarifario e Importador Inteligente Offline:**
  * Configuración de tarifa base por hora (€/h), 11 plantillas predefinidas de partidas habituales (fontanería, electricidad, pintura, albañilería, desplazamiento) y partidas propias con cálculo automático de mano de obra + materiales.
  * **Importador offline de tarifas o presupuestos anteriores:** Sube archivos PDF, imágenes (JPG/PNG/WEBP), TXT o CSV de presupuestos antiguos y la app extrae partidas, precios, IVA y tarifa/hora para revisar e incorporar a tu tarifario.
* **Catálogo de Materiales:**
  * Catálogo separado por categorías (`Fontanería`, `Calefacción`, `Electricidad`, `Albañilería`, `Pintura`, `Otros`) con plantillas listas para activar poniendo tu precio y materiales personalizados.
* **Directorio de Clientes:**
  * Fichas con validación de NIF/CIF, teléfono, email, dirección, notas e historial completo de obras, presupuestos, facturas y actas asociadas.
* **Aprendizaje del Tarifario y Registro de Actividad:**
  * Si corriges el precio de una partida al hacer un presupuesto, la app puede aprender el nuevo precio para futuros presupuestos; además ofrece una pestaña de **Actividad** con historial comprensible de lo que ha preparado el asistente y qué ha confirmado el usuario.
* **Cuentas locales, Asistente de Bienvenida y Copias de Seguridad Cifradas:**
  * Registro e inicio de sesión local en el dispositivo (soporte de cuenta local con contraseña) y asistente inicial en 2 pasos (datos fiscales/logo + tarifa/horario/tarifario).
  * **Exportación e importación de copia de seguridad en JSON** (con cifrado opcional protegido por contraseña) para cambiar de móvil o guardar respaldo, y opción de "Empezar en limpio".
* **Comodidad de escritura en obra ("Ampliar campos largos"):**
  * Al tocar descripciones largas o notas en pantallas pequeñas, se abre una tarjeta flotante ampliada (incluso con botón de dictado por voz contextual dentro de formularios).
* **Contadores correlativos configurables:**
  * Posibilidad de indicar el último número usado en el año para `PRE`, `ANT`, `FAC`, `OBR` y `ACT` para continuar la numeración que el autónomo ya traía de otro sistema.
* **Panel oculto de diagnóstico / IA avanzada (uso interno / pruebas):**
  * Existe un panel técnico oculto (desbloqueable con PIN en Ajustes) para evaluar modelos LLM locales en dispositivo (Gemma 3 270M/1B vía MediaPipe o Apple Intelligence). `[Por confirmar]` si esto se mantendrá solo como herramienta interna o si se ofrecerá en el futuro como función pública de "IA avanzada descargable".

---

## 4. Flujos clave y pantallas recomendadas

### 4.1. Recorridos principales del usuario dentro de la app

1. **Puesta en marcha en 2 minutos (Acceso + Asistente Inicial):**
   * El usuario crea su cuenta local -> rellena sus datos fiscales, IBAN y sube su logotipo -> define su tarifa por hora, IVA/IRPF, horario semanal y activa sus primeras partidas (o importa un presupuesto antiguo en PDF/imagen).
2. **De la llamada del cliente al presupuesto enviado por WhatsApp:**
   * Desde cualquier pantalla pulsa el botón central **Voz** -> dicta *"Presupuesto para reforma de baño para Laura: 1 plato de ducha"* -> se abre la ficha **Constructor de Presupuesto** -> ajusta cantidades, añade materiales o plazos de pago -> confirma -> previsualiza el PDF con su logo y lo comparte con el cliente.
3. **Control diario en la obra (Diario + Agenda + Tickets):**
   * En obra, pulsa el botón inferior **Cámara** -> elige entre **Escanear Ticket de Gasto** (lee importes/IVA y guarda en Hucha Fiscal) o **Foto para Diario de Obra** (sella la foto con fecha/obra/cliente). En paralelo, registra las horas reales trabajadas en su Agenda.
4. **Cierre de obra, certificación y cobro:**
   * Desde la ficha de la obra: emite **Factura de anticipo** o **Factura final** -> si es instalación eléctrica o fontanería, genera el **Acta técnica de puesta en marcha**, recoge la firma del cliente en la pantalla del móvil y descarga el PDF -> marca la factura como cobrada y ve actualizarse al instante su **Hucha Fiscal** y la rentabilidad de esa obra.
5. **Control trimestral de impuestos:**
   * En **Hucha Fiscal** revisa cuánto tiene disponible real y cuánto debe guardar para Hacienda; en **Agenda > Hacienda** comprueba las fechas de sus modelos (303, 130, 390, etc.) y recibe avisos antes de que venza el plazo.

### 4.2. Pantallas concretas recomendadas para capturar y enseñar en la web

> **Nota práctica:** Las capturas actuales en `test-results/` corresponden a pruebas automáticas con datos vacíos (`Reformas Prueba UX`). Para la web oficial conviene generar **capturas nuevas usando datos demo realistas** (en formato móvil vertical, ~390×844 px).

| Prioridad | Pantalla / Vista | Qué muestra y qué vende en la web |
| :---: | :--- | :--- |
| **1 (Hero)** | **Inicio (`HomeHubView`)** | El panel estrella: badge *"100% Local · Sin nube"*, Hucha Fiscal con dos post-its (*Libre real* en verde vs *Hacienda* en amarillo) y barra de proporción, tarjeta naranja del *Asistente de Obra* y cuadrícula de herramientas estilo papelería. |
| **2** | **Constructor de Presupuesto (`QuoteBuilderWidget` / `QuoteDetailView`)** | Creación rápida de partidas, mano de obra y materiales con totales e IVA automáticos, listos para revisar antes de guardar. |
| **3** | **Vista previa de PDF (`DocumentPreviewModal`)** | Un presupuesto o factura real en A4 con el logotipo del autónomo, tabla limpia, condiciones de pago e IBAN, demostrando imagen profesional frente al cliente. |
| **4** | **Hucha Fiscal (`FiscalDashboardView`)** | Resumen trimestral completo, desglose de IVA/IRPF, cobros pendientes y análisis de rentabilidad por obra. |
| **5** | **Asistente por Voz (`GlobalVoiceOverlay`) y/o Escáner de Ticket (`TicketOcrValidatorWidget`)** | Muestra el flujo manos libres: dictar en español sin cobertura o fotografiar un ticket de ferretería y verlo convertido en gasto deducible. |
| **6** | **Agenda y Calendario Fiscal (`CalendarScheduleView` - pestañas Semana y Hacienda)** | Planificación de obras/horas junto al calendario oficial de modelos AEAT (303, 130, etc.) con avisos de vencimiento. |
| **7** | **Acta de Puesta en Marcha y Firma (`ActaPuestaEnMarchaView` + `SignaturePadModal`)** | Diferenciador brutal para instaladores (electricistas y fontaneros): pruebas técnicas, fotos y firma en pantalla desde el móvil. |
| **8** | **Ficha de Obra (`JobDetailDrawer`)** | Demuestra que todo está conectado en un mismo expediente: presupuesto, facturas, gastos, horas, fotos selladas y rentabilidad. |

---

## 5. Diferenciadores (basados 100 % en lo implementado)

1. **100 % Local-First y Zero-Cloud real:**
   * No es "funciona un rato sin cobertura y luego sincroniza": toda la base de datos, el asistente en español, el lector de tickets (OCR), el importador de tarifas y el generador de PDFs viven dentro del propio teléfono. Privacidad total y cero dependencia de servidores o cuotas de nube.
2. **IA práctica con "freno de mano humano":**
   * El asistente propone y rellena el trabajo pesado por voz o texto, pero siempre se detiene y muestra una ficha clara para que el profesional revise, corrija y confirme antes de guardar o enviar nada.
3. **Diseñada para oficios técnicos españoles, no para contables:**
   * Habla el idioma de la obra (partidas, m², ud., horas de mano de obra, desplazamientos, boletín CIE, pruebas de estanqueidad y diferencial, IVA de reforma al 10 % o general al 21 %, modelos 303/130/347 de la AEAT).
4. **Hucha Fiscal + Rentabilidad real por obra:**
   * A diferencia de apps genéricas de solo facturación, cruza lo cobrado, los tickets de gasto, el IVA, el IRPF y las horas trabajadas para decirte **cuánto dinero libre tienes hoy** y si una obra ha sido rentable.
5. **Del presupuesto al Acta Técnica firmada en una sola app:**
   * Reúne en un solo sitio lo que normalmente obliga a usar 4 herramientas distintas (Excel para presupuestos, app de facturas, carpeta de fotos de WhatsApp, calendario de notas y plantillas Word para actas).
6. **Usabilidad pensada para el terreno (una mano y campo ampliable):**
   * Barra inferior fija con 3 botones grandes (**Inicio**, **Voz**, **Cámara**), botones táctiles amplios (mínimo 48 px), ampliación automática de campos de texto largos y dictado por voz dentro de formularios.
7. **Estética cercana y cero intimidante ("Papelería de taller"):**
   * Frente a ERPs grises, fríos y llenos de menús contables, utiliza una metáfora visual de cuaderno de papel crema, post-its pastel y sellos de goma que se entiende al primer vistazo.

---

## 6. Identidad visual y tono

### 6.1. Estilo visual
* **Concepto estético:** **Papelería Táctil / Cuaderno de Obra** (*Tactile Stationery & Desk-Organizer*).
* Fondo texturizado tipo papel de algodón punteado en crema cálido, tarjetas con aspecto de hojas perforadas de archivador, notas tipo **post-it** en tonos pastel con ligera inclinación, sujetas por tiras translúcidas de *washi tape*, esquinas ligeramente dobladas y etiquetas de estado tipo **sello de goma** con borde discontinuo.
* En dispositivos grandes o escritorio, la app se presenta centrada simulando un cuaderno/móvil de bordes redondeados.

### 6.2. Paleta de colores real (extraída de `src/index.css`)

| Uso | Nombre interno | Código Hex | Significado visual |
| :--- | :--- | :--- | :--- |
| **Fondo principal (lienzo)** | Warm Canvas | `#F9F7F2` | Crema cálido papel algodón |
| **Fondo de tarjetas** | Card White | `#FFFDF7` | Blanco marfil / papel |
| **Bordes sutiles y barras** | Border Subtle / Nav Cream | `#E5DFD2` / `#F5F1E6` | Arena suave |
| **Texto principal** | Slate Ink | `#2C2621` | Marrón pizarra oscuro (nunca negro puro agresivo) |
| **Texto secundario** | On Surface Variant | `#6B6860` | Gris cálido piedra |
| **Color marca / CTA principal** | Terracotta / Primary | `#EA580C` / `#D04B00` | Naranja terracota (botón de Voz, acciones principales) |
| **Acción secundaria** | Secondary Slate Blue | `#4B7094` | Azul pizarra técnico (botones secundarios, enviar, nuevo) |
| **Dinero libre / Aceptado** | Emerald Free / Post-it Green | `#059669` (fondo `#D4EDDA`) | Verde esmeralda / menta suave |
| **Hacienda / Impuestos / Alerta** | Amber Tax / Post-it Yellow | `#D97706` (fondo `#FFF3A1`) | Ámbar / amarillo post-it |
| **Peligro / Error / Cancelar** | Coral Alert / Post-it Rose | `#DC2626` (fondo `#FAD2D8`) | Rojo coral / rosa suave |
| **Información / Clientes** | Info / Post-it Blue | `#2563EB` (fondo `#CBE4F9`) | Azul técnico / cielo pastel |
| **Asistente / Melocotón** | Post-it Peach | `#FFD6B0` | Melocotón pastel |
| **Tarifario / Borrador** | Post-it Lavender | `#E5D4F3` | Lavanda pastel |

*Nota para los PDFs generados:* Los documentos A4 (`src/features/pdf/pdfSharedStyles.ts`) usan un estilo limpio en fondo blanco para imprimir o enviar al cliente, con cabecera corporativa del autónomo, tabla con encabezados en tonos pastel suaves (`#FCE7F3`, `#E0F2FE`, `#EDE9FE`, `#DCFCE7`, `#FEF9C3`, `#F1F5F9`) y texto negro legible.

### 6.3. Tipografía (instalada en local en el proyecto)
* **Tipografía principal (interfaz y títulos):** **`Inter`** (pesos 400, 500, 600, 700), con respaldo `ui-sans-serif, system-ui, -apple-system, sans-serif`.
* **Tipografía numérica / importes / códigos:** **`JetBrains Mono`** (pesos 400, 500, 600, 700) con alineación tabular (`tabular-nums`) para euros, horas, porcentajes y códigos (`PRE-2026-001`, `OBR-2026-001`).

### 6.4. Tono de los textos de la interfaz
* **Cercano, directo, práctico y en español de España** (tuteo amable: *"Hola, Carlos"*, *"Tu dinero hoy"*, *"Todo se procesa y guarda en tu teléfono"*, *"Habla con calma, nada se envía hasta pulsar Enviar"*).
* Evita palabrería corporativa o tecnicismos de software: traduce los conceptos complejos a beneficios cotidianos (*"Hucha Fiscal"*, *"Libre real"*, *"Intocable"*, *"100 % Local · Sin nube"*, *"Listo para tu confirmación"*).

### 6.5. Ubicación exacta de los archivos visuales reutilizables

> **Advertencia importante antes de copiar archivos:**
> 1. Los iconos y splash actuales en `android/app/src/main/res/mipmap-*/ic_launcher*.png` y `android/app/src/main/res/drawable*/splash.png` son **placeholders por defecto de Capacitor** (cruz azul sobre fondo blanco). **NO los copies como marca oficial a la web.**
> 2. Existen capturas antiguas en `test-results/ui-ux-improvements-Mejoras-a6bfb--y-captura-evidencia-visual/*.png` (`e2e-bottom-nav-camera.png`, `e2e-schedule-card.png`, etc.), pero pertenecen a un entorno de test automático con datos vacíos (`Reformas Prueba UX`). Se recomienda generar capturas limpias con datos demo.
> 3. Existen 3 fotos de obra de prueba heredadas en `Gestor-bolsillo-front/src/assets/images/` (carpeta de prototipo anterior).

**Archivos visuales y multimedia reales listos para inspeccionar o reutilizar:**

* **Icono vectorial de la app (casco de obra + panel de control):**
  * `public/icons/icon.svg` (SVG `512×512`, colores `#0F172A`, `#D97706`, `#F59E0B`, `#10B981`).
  * *Nota:* Dentro de la interfaz de la app (`src/features/auth/AuthScreen.tsx` y `src/ui/AppNavigationDrawer.tsx`), también se usa un distintivo cuadrado naranja (`#EA580C`) con el icono de llave inglesa (`Wrench` de `lucide-react`). `[Por confirmar]` cuál de los dos (o una unificación de ambos) será el logotipo oficial para la web y tiendas.
* **Vídeo guía existente de instalación y uso:**
  * `docs/guia-instalacion-y-uso.mp4` (~13,5 MB). Revisar antes de publicar si refleja la versión `1.6.2` actual o una versión anterior.
* **Fuentes locales (`@fontsource/inter` y `@fontsource/jetbrains-mono`):**
  * Referenciadas en `src/index.css` (se pueden instalar vía npm en el nuevo proyecto web para mantener exactamente la misma tipografía).
* **Definición completa de tokens visuales y texturas CSS (papel algodón, post-its, washi-tape, cuaderno rayado, sellos):**
  * `src/index.css` (líneas 11–472). Muy valioso copiar o adaptar estas clases CSS al proyecto web para que la landing hable el mismo idioma visual que la app.

---

## 7. Datos comerciales pendientes (`[Por confirmar]`)

Todo lo siguiente **no está definido en el proyecto** y deberás cerrarlo antes o durante la creación de la web y la estrategia de posicionamiento:

1. **Modelo de negocio y precios:** `[Por confirmar]` ¿La app será 100 % gratuita, freemium, pago único o suscripción? (En el código actual no existe ninguna pasarela de pago, muro de suscripción ni límite de documentos).
2. **Estrategia de marca y dominio web:** `[Por confirmar]` Confirmar si la marca única será **Gestor Autónomo** (y qué dominio se utilizará: `.es`, `.com`, etc.) y unificar el logotipo oficial (sustituyendo también los iconos por defecto de Capacitor en Android).
3. **Canales oficiales de descarga y enlaces:**
   * Hoy existe descarga directa de APK en GitHub (`https://github.com/BSLMangus/gestor-autonomo/releases/latest/download/GestorAutonomo-v1.6.2.apk` según `releases/version.json`).
   * `[Por confirmar]` Si se distribuirá mediante descarga directa de APK desde la web, si se publicará en **Google Play Store**, y si habrá versión **iOS / App Store** o acceso público directo a la **Web App / PWA**.
4. **Datos de contacto, soporte y empresa responsable:** `[Por confirmar]` Razón social o titular del proyecto, NIF/CIF, correo de soporte, teléfono o canal de WhatsApp de atención, y redes sociales.
5. **Textos legales para la web:** `[Por confirmar]` Aviso Legal, Política de Privacidad (especificando claramente que los datos de la app se guardan en local en el dispositivo del usuario y qué cookies/analítica usará la propia web), Condiciones de Uso y descargo de responsabilidad fiscal (la app ayuda a calcular y recordar plazos, no sustituye el asesoramiento de un gestor ni presenta modelos ante la AEAT).
6. **Aclaración sobre capacidades de IA avanzada:** `[Por confirmar]` Confirmar si en el lanzamiento web se promocionará únicamente el asistente determinista offline actual (voz/texto/OCR, que funciona sin descargas) o si se habilitarán modelos generativos descargables en el móvil.
7. **Prueba social y capturas comerciales:** `[Por confirmar]` Testimonios reales de autónomos o instaladores, casos de uso concretos por oficio (fontanero, electricista, reformista) y pack de capturas de pantalla limpias con datos de ejemplo realistas.
8. **Preguntas frecuentes (FAQ) para SEO/GEO/Chatbots:** `[Por confirmar]` Respuestas comerciales definitivas sobre: requisitos mínimos de Android, cómo funciona sin internet, cómo cambiar de móvil con la copia de seguridad cifrada, validez legal de las facturas generadas (incluyendo aclaración sobre normativa Verifactu si aplica en el futuro) y privacidad de los datos de clientes.
