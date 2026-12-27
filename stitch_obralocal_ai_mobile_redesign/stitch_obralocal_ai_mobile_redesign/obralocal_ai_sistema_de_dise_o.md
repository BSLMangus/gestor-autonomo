---
name: "ObraLocal AI — Cuaderno de Obra"
description: "Sistema de diseño cálido, legible a pie de obra y 100% offline para autónomos de oficios en España."
---

## Overview

ObraLocal AI se siente como un **cuaderno de trabajo inteligente, honesto y de confianza**, diseñado para autónomos de reformas, fontanería, electricidad, albañilería, pintura y servicios técnicos en España. Evita la frialdad de la banca tradicional y la complejidad de los ERP corporativos.

La estética combina una base de **papel de algodón cálido texturizado (`#F9F7F2`)** y tarjetas de papel crema (`#FFFDF7`) con sombras suaves (`0 4px 10px rgba(0, 0, 0, 0.06)`), esquinas ligeramente levantadas y notas pastel tipo Post-it, pensada para leerse con máxima nitidez (`#1E1E1E`) bajo luz solar directa a pie de obra. El color primario de marca es el terracota (`#EA580C` / `#D04B00`), acompañado de fondos pastel suaves.

## Colors

La paleta parte de un lienzo de papel algodón (`#F9F7F2`) sobre el que flotan hojas en crema (`#FFFDF7`) con bordes cálidos (`#E5DFD2`). La tipografía principal usa carbón oscuro (`#1E1E1E`) y gris cálido (`#6B6860`).

La semántica financiera y de módulos usa tonos pastel suaves de papelería con texto de alto contraste:
- **Verde salvia pastel (`#059669` / `#1B3A24` sobre `#D4EDDA`):** Dinero libre disponible, cobros realizados y beneficio neto.
- **Amarillo mantequilla pastel (`#D97706` / `#3E3300` sobre `#FFF3A1`):** Reserva intocable para Hacienda y avisos destacados.
- **Rosa pastel (`#DC2626` / `#5A121C` sobre `#FAD2D8`):** Alertas, facturas vencidas o acciones destructivas.
- **Melocotón pastel (`#FFD6B0`) y azul cielo (`#CBE4F9`):** Estados activos y avisos informativos.

```yaml
colors:
  terracotta: "#EA580C"
  terracotta-soft: "#FFD6B0"
  slate-ink: "#2C2621"
  warm-canvas: "#F9F7F2"
  card-white: "#FFFDF7"
  border-subtle: "#E5DFD2"
  emerald-free: "#059669"
  emerald-soft: "#D4EDDA"
  amber-tax: "#D97706"
  amber-soft: "#FFF3A1"
  coral-alert: "#DC2626"
  coral-soft: "#FAD2D8"
  primary: "#D04B00"
  on-primary: "#060606"
  primary-container: "#FFD6B0"
  on-primary-container: "#4A2500"
  secondary: "#4B7094"
  on-secondary: "#FFFDF9"
  secondary-container: "#EAE5D9"
  on-secondary-container: "#3D352E"
  surface: "#F9F7F2"
  surface-container-lowest: "#FFFDF7"
  surface-warm-card: "#FFFDF7"
  surface-container-low: "#F5F1E6"
  surface-container: "#EFECE4"
  on-surface: "#2C2621"
  on-surface-variant: "#6B6860"
  outline: "#6B6860"
  outline-variant: "#E5DFD2"
  success: "#059669"
  on-success: "#1C1C1C"
  success-container: "#D4EDDA"
  on-success-container: "#1B3A24"
  warning: "#D97706"
  on-warning: "#1A1C1A"
  warning-container: "#FFF3A1"
  on-warning-container: "#3E3300"
  error: "#DC2626"
  on-error: "#FFFFFF"
  error-container: "#FAD2D8"
  on-error-container: "#5A121C"
  info: "#2563EB"
  on-info: "#FFFFFF"
  info-container: "#CBE4F9"
  on-info-container: "#143552"
```

## Typography

Jerarquía muy marcada con **Inter** para toda la interfaz y **JetBrains Mono** (`tabular-nums`) para cifras en euros, porcentajes, NIF y códigos de obra o presupuesto (`OBR-2026-001`, `PRE-2026-001`). El tamaño mínimo legible en móvil es `12px` para etiquetas auxiliares, manteniendo `14px–16px` en textos de lectura habitual.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.35px
  headline-md:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 26px
    letterSpacing: -0.25px
  title-lg:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-lg:
    fontFamily: "JetBrains Mono"
    fontSize: 26px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.5px
    fontFeature: "tnum"
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: -0.2px
    fontFeature: "tnum"
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
    fontFeature: "tnum"
```

## Layout & Spacing

Diseño **mobile-first (`390×844px`)** con cuadrícula fluida de 1 o 2 columnas según el módulo, márgenes laterales de `16px` (`page-margin`) y espaciado base de `4px`/`8px`. Las zonas táctiles interactivas miden siempre `>= 48px` de altura para poder operarse cómodamente con una mano o con guantes ligeros a pie de obra.

La estructura global (Shell) consta de:
- **Cabecera superior fija (`56px`):** Botón hamburguesa a la izquierda, título dinámico centrado y botón de Ajustes (engranaje) a la derecha.
- **Barra de navegación inferior fija (`64px`):** Exactamente 3 acciones globales: *Inicio*, botón central protagonista elevado/píldora en terracota *Voz* y *Cámara*.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 24px
  page-margin: 16px
```

## Elevation & Depth

Jerarquía limpia basada en capas tonales y sombras ambientales muy suaves (`0 2px 10px rgba(15, 23, 42, 0.04)`), sin sombras pesadas ni efectos de desenfoque (`backdrop-blur`). Las tarjetas principales usan fondo blanco puro (`#FFFFFF`) con borde de `1px` en `#E2E8F0` sobre el lienzo cálido `#FAF9F6`.

## Shapes

Bordes redondeados generosos y amables (`16px` a `20px` en tarjetas, `12px` en inputs y botones secundarios, `9999px` en píldoras y el botón central de Voz) que refuerzan la cercanía de un cuaderno físico moderno.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 16px
  lg: 20px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transiciones rápidas y honestas, sin bucles ni animaciones decorativas. Solo se animan `transform`, `opacity` y `color`, respetando `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tono:** Cercano, directo y práctico, en español de España (*tú*). Sin tecnicismos contables ni jerga de software (prohibido usar palabras como *HITL*, *Gate*, *SQLite*, *RAG* o *Traces*).
- **Etiquetas de acción:** Verbos claros orientados al resultado (*Aprobar y generar PDF*, *Dictar presupuesto*, *Escanear ticket*).
- **Formato de cifras:** Importes en euros con coma decimal y símbolo al final (`2.480,50 €`), porcentajes sin espacio extra (`10%`, `21%`) y códigos en mayúsculas con guiones (`OBR-2026-001`, `PRE-2026-001`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html`: `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html`: `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html`: `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html`: `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html`: `typography-display`, `typography-body`, `typography-label`
