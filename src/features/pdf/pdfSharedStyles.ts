import type { PdfColorPaletteId } from "../../core/contracts/types";

export const PDF_PAGE_SIZE = "A4" as const;

export const PDF_PAGE_MARGINS: [number, number, number, number] = [36, 72, 36, 48];

export const DEFAULT_PDF_PALETTE_ID: PdfColorPaletteId = "pastel";

export const PDF_APP_NAME = "Gestor Autónomo" as const;

export const PDF_FOOTER_TEXT = "Generado con Gestor Autónomo" as const;

export const PDF_APP_PUBLIC_URL = (
  ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_APP_PUBLIC_URL) ?? ""
).trim();

export interface PdfPaletteColors {
  ink: string;
  mutedText: string;
  slateLabel: string;
  slateDark: string;
  slateSubtle: string;
  footerGray: string;
  contextCyanBg: string;
  contextSkyBg: string;
  tableHeaderPinkBg: string;
  tableBorderGray: string;
  subtotalLilacBg: string;
  totalsMintBg: string;
  totalsMintText: string;
  errorRedBg: string;
  errorRedText: string;
  creamBg: string;
  creamBorder: string;
  creamText: string;
  slateBg: string;
}

export interface PdfPaletteDefinition {
  id: PdfColorPaletteId;
  label: string;
  description: string;
  swatches: [string, string, string, string, string];
  colors: PdfPaletteColors;
}

export const PDF_PALETTES: readonly PdfPaletteDefinition[] = [
  {
    id: "pastel",
    label: "Pastel Cuaderno",
    description: "Tonos suaves tipo cuaderno",
    swatches: ["#E0F2FE", "#FCE7F3", "#EDE9FE", "#DCFCE7", "#FEF9C3"],
    colors: {
      ink: "#000000",
      mutedText: "#374151",
      slateLabel: "#334155",
      slateDark: "#0F172A",
      slateSubtle: "#475569",
      footerGray: "#94A3B8",
      contextCyanBg: "#E0F2FE",
      contextSkyBg: "#DBEAFE",
      tableHeaderPinkBg: "#FCE7F3",
      tableBorderGray: "#E5E7EB",
      subtotalLilacBg: "#EDE9FE",
      totalsMintBg: "#DCFCE7",
      totalsMintText: "#166534",
      errorRedBg: "#FEE2E2",
      errorRedText: "#991B1B",
      creamBg: "#FEF9C3",
      creamBorder: "#FDE047",
      creamText: "#713F12",
      slateBg: "#F1F5F9",
    },
  },
  {
    id: "classic_navy",
    label: "Azul Marino Clásico",
    description: "Corporativo sobrio en azul y pizarra",
    swatches: ["#1E3A5F", "#DBEAFE", "#BFDBFE", "#D1FAE5", "#FEF3C7"],
    colors: {
      ink: "#0F172A",
      mutedText: "#334155",
      slateLabel: "#1E3A5F",
      slateDark: "#0F172A",
      slateSubtle: "#475569",
      footerGray: "#64748B",
      contextCyanBg: "#DBEAFE",
      contextSkyBg: "#EFF6FF",
      tableHeaderPinkBg: "#BFDBFE",
      tableBorderGray: "#CBD5E1",
      subtotalLilacBg: "#E2E8F0",
      totalsMintBg: "#D1FAE5",
      totalsMintText: "#065F46",
      errorRedBg: "#FEE2E2",
      errorRedText: "#991B1B",
      creamBg: "#FEF3C7",
      creamBorder: "#F59E0B",
      creamText: "#78350F",
      slateBg: "#F1F5F9",
    },
  },
  {
    id: "terracotta",
    label: "Terracota Obra",
    description: "Cálido artesanal en teja y arena",
    swatches: ["#C2410C", "#FFEDD5", "#FED7AA", "#DCFCE7", "#FEF3C7"],
    colors: {
      ink: "#1C1917",
      mutedText: "#44403C",
      slateLabel: "#57534E",
      slateDark: "#1C1917",
      slateSubtle: "#78716C",
      footerGray: "#78716C",
      contextCyanBg: "#FFEDD5",
      contextSkyBg: "#FFF7ED",
      tableHeaderPinkBg: "#FED7AA",
      tableBorderGray: "#E7E5E4",
      subtotalLilacBg: "#FDE68A",
      totalsMintBg: "#DCFCE7",
      totalsMintText: "#166534",
      errorRedBg: "#FEE2E2",
      errorRedText: "#991B1B",
      creamBg: "#FEF3C7",
      creamBorder: "#F59E0B",
      creamText: "#78350F",
      slateBg: "#F5F5F4",
    },
  },
  {
    id: "forest",
    label: "Verde Bosque",
    description: "Técnico natural en salvia y pino",
    swatches: ["#166534", "#D1FAE5", "#A7F3D0", "#BBF7D0", "#FEF9C3"],
    colors: {
      ink: "#0F172A",
      mutedText: "#334155",
      slateLabel: "#1E3A2F",
      slateDark: "#052E16",
      slateSubtle: "#475569",
      footerGray: "#64748B",
      contextCyanBg: "#D1FAE5",
      contextSkyBg: "#ECFDF5",
      tableHeaderPinkBg: "#A7F3D0",
      tableBorderGray: "#CBD5E1",
      subtotalLilacBg: "#E0F2FE",
      totalsMintBg: "#BBF7D0",
      totalsMintText: "#14532D",
      errorRedBg: "#FEE2E2",
      errorRedText: "#991B1B",
      creamBg: "#FEF9C3",
      creamBorder: "#EAB308",
      creamText: "#713F12",
      slateBg: "#F0FDF4",
    },
  },
  {
    id: "amber_slate",
    label: "Ámbar y Pizarra",
    description: "Industrial de alto contraste en ocre y gris",
    swatches: ["#D97706", "#FEF3C7", "#FDE68A", "#D1FAE5", "#E2E8F0"],
    colors: {
      ink: "#0F172A",
      mutedText: "#334155",
      slateLabel: "#334155",
      slateDark: "#0F172A",
      slateSubtle: "#475569",
      footerGray: "#64748B",
      contextCyanBg: "#FEF3C7",
      contextSkyBg: "#E2E8F0",
      tableHeaderPinkBg: "#FDE68A",
      tableBorderGray: "#CBD5E1",
      subtotalLilacBg: "#F1F5F9",
      totalsMintBg: "#D1FAE5",
      totalsMintText: "#065F46",
      errorRedBg: "#FEE2E2",
      errorRedText: "#991B1B",
      creamBg: "#FFFBEB",
      creamBorder: "#F59E0B",
      creamText: "#78350F",
      slateBg: "#F1F5F9",
    },
  },
  {
    id: "graphite",
    label: "Grafito Minimalista",
    description: "Monocromo limpio ideal para impresión B/N",
    swatches: ["#18181B", "#F4F4F5", "#D4D4D8", "#E4E4E7", "#FAFAFA"],
    colors: {
      ink: "#09090B",
      mutedText: "#27272A",
      slateLabel: "#3F3F46",
      slateDark: "#18181B",
      slateSubtle: "#52525B",
      footerGray: "#71717A",
      contextCyanBg: "#F4F4F5",
      contextSkyBg: "#E4E4E7",
      tableHeaderPinkBg: "#D4D4D8",
      tableBorderGray: "#D4D4D8",
      subtotalLilacBg: "#E4E4E7",
      totalsMintBg: "#E4E4E7",
      totalsMintText: "#18181B",
      errorRedBg: "#FEE2E2",
      errorRedText: "#991B1B",
      creamBg: "#FAFAFA",
      creamBorder: "#A1A1AA",
      creamText: "#27272A",
      slateBg: "#F4F4F5",
    },
  },
] as const;

export const PDF_PALETTE_MAP: Record<PdfColorPaletteId, PdfPaletteDefinition> = {
  pastel: PDF_PALETTES[0]!,
  classic_navy: PDF_PALETTES[1]!,
  terracotta: PDF_PALETTES[2]!,
  forest: PDF_PALETTES[3]!,
  amber_slate: PDF_PALETTES[4]!,
  graphite: PDF_PALETTES[5]!,
};

export const PDF_COLORS: PdfPaletteColors = PDF_PALETTE_MAP.pastel.colors;

export function resolvePdfColors(paletteId?: PdfColorPaletteId): PdfPaletteColors {
  if (paletteId && paletteId in PDF_PALETTE_MAP) {
    return PDF_PALETTE_MAP[paletteId].colors;
  }
  return PDF_PALETTE_MAP.pastel.colors;
}

function tableCellBorderColors(colors: PdfPaletteColors): [string, string, string, string] {
  return [
    colors.tableBorderGray,
    colors.tableBorderGray,
    colors.tableBorderGray,
    colors.tableBorderGray,
  ];
}

export interface UnifiedHeaderMetaLine {
  text: string;
  bold?: boolean;
  fontSize?: number;
  color?: string;
}

export interface UnifiedHeaderOptions {
  logoDataUrl?: string | null;
  title: string;
  titleFontSize?: number;
  documentNumber: string;
  metaLines: Array<string | UnifiedHeaderMetaLine>;
  badge?: {
    text: string;
    bgColor: string;
    textColor: string;
  };
  marginBottom?: number;
}

export function buildUnifiedHeader(
  options: UnifiedHeaderOptions,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  const rightStack: Array<Record<string, unknown>> = [
    {
      text: options.title,
      fontSize: options.titleFontSize ?? 18,
      bold: true,
      color: colors.ink,
      alignment: "right",
    },
    {
      text: `Nº ${options.documentNumber}`,
      fontSize: 10.5,
      bold: true,
      color: colors.ink,
      alignment: "right",
      margin: [0, 3, 0, 0],
    },
  ];

  for (const line of options.metaLines) {
    if (typeof line === "string") {
      if (line.trim().length === 0) continue;
      rightStack.push({
        text: line,
        fontSize: 9,
        color: colors.ink,
        alignment: "right",
        margin: [0, 2, 0, 0],
      });
    } else if (line.text.trim().length > 0) {
      rightStack.push({
        text: line.text,
        fontSize: line.fontSize ?? 9,
        ...(line.bold ? { bold: true } : {}),
        color: line.color ?? colors.ink,
        alignment: "right",
        margin: [0, 2, 0, 0],
      });
    }
  }

  if (options.badge) {
    rightStack.push({
      table: {
        widths: ["auto"],
        body: [
          [
            {
              text: options.badge.text,
              fontSize: 8,
              bold: true,
              color: options.badge.textColor,
              fillColor: options.badge.bgColor,
              margin: [6, 2, 6, 2],
            },
          ],
        ],
      },
      layout: "noBorders",
      alignment: "right",
      margin: [0, 4, 0, 0],
    });
  }

  return {
    columns: [
      options.logoDataUrl
        ? {
            width: "*",
            image: options.logoDataUrl,
            fit: [130, 52],
          }
        : {
            width: "*",
            text: "",
          },
      {
        width: "auto",
        stack: rightStack,
      },
    ],
    margin: [0, 0, 0, options.marginBottom ?? 18],
  };
}

export interface UnifiedPartyInfo {
  name: string;
  nif: string;
  fiscalAddress: string;
  addressPrefix?: string;
  phone?: string;
  email?: string;
  extraLines?: Array<{ text: string; bold?: boolean }>;
  emptyFallbackText?: string;
}

export interface UnifiedPartiesOptions {
  emitterTitle?: string;
  clientTitle?: string;
  emitter: UnifiedPartyInfo;
  client: UnifiedPartyInfo;
  marginBottom?: number;
}

function buildPartyColumn(
  title: string,
  party: UnifiedPartyInfo,
  alignment: "left" | "right",
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  const alignProp = alignment === "right" ? { alignment: "right" as const } : {};
  const hasName = party.name.trim().length > 0;

  if (!hasName && party.emptyFallbackText) {
    return {
      stack: [
        {
          text: title,
          fontSize: 8,
          bold: true,
          color: colors.ink,
          ...alignProp,
          margin: [0, 0, 0, 3],
        },
        {
          text: party.emptyFallbackText,
          italics: true,
          fontSize: 9,
          color: colors.ink,
          ...alignProp,
        },
      ],
    };
  }

  const email = party.email?.trim() ?? "";
  const phone = party.phone?.trim() ?? "";
  const addressText = party.addressPrefix
    ? `${party.addressPrefix}${party.fiscalAddress || "-"}`
    : party.fiscalAddress || "-";

  const stack: Array<Record<string, unknown>> = [
    {
      text: title,
      fontSize: 8,
      bold: true,
      color: colors.ink,
      ...alignProp,
      margin: [0, 0, 0, 3],
    },
    {
      text: party.name || "-",
      bold: true,
      fontSize: 10,
      color: colors.ink,
      ...alignProp,
    },
    {
      text: `NIF/CIF: ${party.nif || "-"}`,
      fontSize: 9,
      color: colors.ink,
      ...alignProp,
      margin: [0, 1, 0, 0],
    },
    {
      text: addressText,
      fontSize: 9,
      color: colors.ink,
      ...alignProp,
      margin: [0, 1, 0, 0],
    },
  ];

  if (phone) {
    stack.push({
      text: `Tel: ${phone}`,
      fontSize: 9,
      color: colors.ink,
      ...alignProp,
      margin: [0, 1, 0, 0],
    });
  }

  if (email) {
    stack.push({
      text: `Email: ${email}`,
      fontSize: 9,
      color: colors.ink,
      ...alignProp,
      margin: [0, 1, 0, 0],
    });
  }

  if (party.extraLines) {
    for (const extra of party.extraLines) {
      if (!extra.text.trim()) continue;
      stack.push({
        text: extra.text,
        fontSize: 8.5,
        ...(extra.bold ? { bold: true } : {}),
        color: colors.ink,
        ...alignProp,
        margin: [0, 1.5, 0, 0],
      });
    }
  }

  return { stack };
}

export function buildUnifiedPartiesBlock(
  options: UnifiedPartiesOptions,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    columns: [
      buildPartyColumn(options.emitterTitle ?? "EMISOR", options.emitter, "left", colors),
      buildPartyColumn(options.clientTitle ?? "CLIENTE", options.client, "right", colors),
    ],
    columnGap: 24,
    margin: [0, 0, 0, options.marginBottom ?? 16],
  };
}

export interface ContextBannerOptions {
  label: string;
  value: string;
  secondarySegments?: Array<{ label?: string; text: string }>;
  variant?: "cyan" | "sky";
  fontSize?: number;
  marginBottom?: number;
}

export function buildContextBanner(
  options: ContextBannerOptions,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  const isSky = options.variant === "sky";
  const fillColor = isSky ? colors.contextSkyBg : colors.contextCyanBg;
  const fontSize = options.fontSize ?? (isSky ? 9 : 9.5);
  const cellPaddingY = isSky ? 5 : 6;

  const textRuns: Array<Record<string, unknown>> = [
    { text: `${options.label}: `, bold: true, color: colors.ink },
    { text: options.value, color: colors.ink },
  ];

  if (options.secondarySegments) {
    for (const seg of options.secondarySegments) {
      if (!seg.text.trim()) continue;
      textRuns.push({ text: "  ·  ", color: colors.ink });
      if (seg.label) {
        textRuns.push({ text: `${seg.label}: `, bold: true, color: colors.ink });
      }
      textRuns.push({ text: seg.text, color: colors.ink });
    }
  }

  return {
    table: {
      dontBreakRows: true,
      widths: ["*"],
      body: [
        [
          {
            text: textRuns,
            fontSize,
            fillColor,
            margin: [8, cellPaddingY, 8, cellPaddingY],
          },
        ],
      ],
    },
    layout: "noBorders",
    margin: [0, 0, 0, options.marginBottom ?? 12],
  };
}

export function buildSectionBanner(
  title: string,
  marginTop = 4,
  marginBottom = 6,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    table: {
      dontBreakRows: true,
      widths: ["*"],
      body: [
        [
          {
            text: title,
            fontSize: 9,
            bold: true,
            color: colors.ink,
            fillColor: colors.contextSkyBg,
            margin: [8, 4, 8, 4],
          },
        ],
      ],
    },
    layout: "noBorders",
    margin: [0, marginTop, 0, marginBottom],
  };
}

export function buildPastelTableLayout(
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    hLineWidth: () => 0.75,
    vLineWidth: () => 0,
    hLineColor: () => colors.tableBorderGray,
    vLineColor: () => colors.tableBorderGray,
    paddingLeft: () => 6,
    paddingRight: () => 6,
    paddingTop: () => 4,
    paddingBottom: () => 4,
  };
}

export function buildPastelHeaderCell(
  text: string,
  alignment?: "left" | "center" | "right",
  fontSize = 9.5,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    text,
    bold: true,
    fontSize,
    color: colors.ink,
    fillColor: colors.tableHeaderPinkBg,
    ...(alignment ? { alignment } : {}),
    borderColor: tableCellBorderColors(colors),
    margin: [2, 3, 2, 3],
  };
}

export function buildPastelSubtotalCell(
  text: string,
  alignment?: "left" | "center" | "right",
  fontSize = 9.5,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    text,
    bold: true,
    fontSize,
    color: colors.ink,
    fillColor: colors.subtotalLilacBg,
    ...(alignment ? { alignment } : {}),
    borderColor: tableCellBorderColors(colors),
    margin: [2, 3, 2, 3],
  };
}

export function buildPastelDataCell(
  textOrStack: string | Array<Record<string, unknown>>,
  options?: {
    alignment?: "left" | "center" | "right";
    bold?: boolean;
    fontSize?: number;
    color?: string;
    fillColor?: string;
  },
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    borderColor: tableCellBorderColors(colors),
    margin: [2, 2, 2, 2],
    ...(options?.alignment ? { alignment: options.alignment } : {}),
    ...(options?.fillColor ? { fillColor: options.fillColor } : {}),
  };

  if (typeof textOrStack === "string") {
    return {
      ...base,
      text: textOrStack,
      fontSize: options?.fontSize ?? 9.5,
      ...(options?.bold ? { bold: true } : {}),
      color: options?.color ?? colors.ink,
    };
  }

  return {
    ...base,
    stack: textOrStack,
  };
}

export function buildStatusBadgeCell(
  text: string,
  isOk: boolean,
  alignment: "left" | "center" | "right" = "right",
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    text,
    fontSize: 8.5,
    bold: true,
    color: isOk ? colors.totalsMintText : colors.errorRedText,
    fillColor: isOk ? colors.totalsMintBg : colors.errorRedBg,
    alignment,
    borderColor: tableCellBorderColors(colors),
    margin: [4, 3, 4, 3],
  };
}

export interface PastelTableOptions {
  widths: Array<string | number>;
  body: Array<Array<Record<string, unknown>>>;
  headerRows?: number;
  marginBottom?: number;
}

export function buildPastelTable(
  options: PastelTableOptions,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    table: {
      headerRows: options.headerRows ?? 1,
      dontBreakRows: true,
      widths: options.widths,
      body: options.body,
    },
    layout: buildPastelTableLayout(colors),
    margin: [0, 0, 0, options.marginBottom ?? 12],
  };
}

export interface TotalsBannerItem {
  label: string;
  value: string;
  alignment?: "left" | "center" | "right";
  emphasize?: boolean;
}

export function buildTotalsBanner(
  items: TotalsBannerItem[],
  marginBottom = 12,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  const cells = items.map((item, idx) => {
    const align =
      item.alignment ??
      (idx === 0 ? "left" : idx === items.length - 1 ? "right" : "center");
    const alignProp = align === "left" ? {} : { alignment: align };

    return {
      stack: [
        {
          text: item.label,
          fontSize: 8.5,
          ...(item.emphasize ? { bold: true } : {}),
          color: colors.totalsMintText,
          ...alignProp,
        },
        {
          text: item.value,
          fontSize: item.emphasize ? 12 : 10,
          bold: true,
          color: colors.totalsMintText,
          ...alignProp,
          margin: [0, 2, 0, 0],
        },
      ],
      fillColor: colors.totalsMintBg,
      margin: [8, 7, 8, 7],
    };
  });

  return {
    table: {
      dontBreakRows: true,
      widths: items.map(() => "*"),
      body: [cells],
    },
    layout: "noBorders",
    margin: [0, 0, 0, marginBottom],
  };
}

export function buildCreamNoticeBox(
  stackItems: Array<Record<string, unknown>>,
  marginBottom = 10,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    table: {
      dontBreakRows: true,
      widths: ["*"],
      body: [
        [
          {
            stack: stackItems,
            fillColor: colors.creamBg,
            borderColor: [
              colors.creamBorder,
              colors.creamBorder,
              colors.creamBorder,
              colors.creamBorder,
            ],
            margin: [10, 8, 10, 8],
          },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 1,
      vLineWidth: () => 1,
      hLineColor: () => colors.creamBorder,
      vLineColor: () => colors.creamBorder,
    },
    margin: [0, 0, 0, marginBottom],
  };
}

export function buildSlateInfoStrip(
  content: string | Array<Record<string, unknown>>,
  options?: {
    alignment?: "left" | "center" | "right";
    fontSize?: number;
    color?: string;
    marginBottom?: number;
  },
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  const cell: Record<string, unknown> = {
    text: content,
    fontSize: options?.fontSize ?? 8.5,
    alignment: options?.alignment ?? "center",
    fillColor: colors.slateBg,
    margin: [8, 6, 8, 6],
    ...(typeof content === "string" ? { color: options?.color ?? colors.slateLabel } : {}),
  };

  return {
    table: {
      dontBreakRows: true,
      widths: ["*"],
      body: [[cell]],
    },
    layout: "noBorders",
    margin: [0, 0, 0, options?.marginBottom ?? 10],
  };
}

export function buildIbanStrip(
  iban: string,
  bankName?: string,
  marginBottom = 10,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  const trimmedBank = bankName?.trim() ?? "";
  return buildSlateInfoStrip(
    [
      { text: "Cuenta corriente / IBAN: ", bold: true, color: colors.slateLabel },
      { text: iban, bold: true, color: colors.slateDark },
      ...(trimmedBank ? [{ text: `  ·  ${trimmedBank}`, color: colors.slateSubtle }] : []),
    ],
    { alignment: "center", fontSize: 8.5, marginBottom },
    colors
  );
}

export interface SignaturePartySpec {
  title: string;
  signatureDataUrl?: string | null;
  name?: string;
  nif?: string;
}

export interface DualSignatureBlockOptions {
  left: SignaturePartySpec;
  right: SignaturePartySpec;
  marginBottom?: number;
}

function buildSignatureBox(
  party: SignaturePartySpec,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  const stack: Array<Record<string, unknown>> = [
    {
      text: party.title,
      fontSize: 8.5,
      bold: true,
      color: colors.ink,
      alignment: "center",
      margin: [0, 0, 0, 4],
    },
    party.signatureDataUrl
      ? {
          image: party.signatureDataUrl,
          fit: [170, 58],
          alignment: "center",
          margin: [0, 4, 0, 4],
        }
      : {
          text: "\n\n\n____________________________",
          alignment: "center",
          color: colors.footerGray,
          fontSize: 9,
          margin: [0, 2, 0, 4],
        },
    {
      text: party.name?.trim() || "-",
      fontSize: 8.5,
      bold: true,
      color: colors.slateDark,
      alignment: "center",
    },
  ];

  if (party.nif?.trim()) {
    stack.push({
      text: `DNI/NIF: ${party.nif.trim()}`,
      fontSize: 8,
      color: colors.slateSubtle,
      alignment: "center",
      margin: [0, 1, 0, 0],
    });
  }

  return {
    table: {
      dontBreakRows: true,
      widths: ["*"],
      body: [
        [
          {
            stack,
            borderColor: tableCellBorderColors(colors),
            margin: [8, 8, 8, 8],
          },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0.75,
      vLineWidth: () => 0.75,
      hLineColor: () => colors.tableBorderGray,
      vLineColor: () => colors.tableBorderGray,
    },
  };
}

export function buildDualSignatureBlock(
  options: DualSignatureBlockOptions,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    columns: [
      buildSignatureBox(options.left, colors),
      buildSignatureBox(options.right, colors),
    ],
    columnGap: 18,
    unbreakable: true,
    margin: [0, 0, 0, options.marginBottom ?? 10],
  };
}

export function buildUnifiedFooter(
  marginTop = 4,
  colors: PdfPaletteColors = PDF_COLORS
): Record<string, unknown> {
  return {
    text: PDF_FOOTER_TEXT,
    fontSize: 8,
    color: colors.footerGray,
    alignment: "center",
    margin: [0, marginTop, 0, 0],
  };
}

export function buildUnifiedPageFooter(
  colors: PdfPaletteColors = PDF_COLORS,
  appUrl: string = PDF_APP_PUBLIC_URL
): (currentPage: number, pageCount: number) => Record<string, unknown> {
  const trimmedUrl = appUrl.trim();
  return (currentPage: number, pageCount: number): Record<string, unknown> => {
    const pageSuffix = pageCount > 1 ? ` · Pág. ${currentPage} de ${pageCount}` : "";
    if (trimmedUrl.length > 0) {
      return {
        text: [
          { text: "Generado con ", color: colors.footerGray },
          {
            text: PDF_APP_NAME,
            color: colors.footerGray,
            link: trimmedUrl,
            decoration: "underline",
          },
          ...(pageSuffix ? [{ text: pageSuffix, color: colors.footerGray }] : []),
        ],
        fontSize: 8,
        color: colors.footerGray,
        alignment: "center",
        margin: [36, 12, 36, 0],
      };
    }

    return {
      text: `${PDF_FOOTER_TEXT}${pageSuffix}`,
      fontSize: 8,
      color: colors.footerGray,
      alignment: "center",
      margin: [36, 12, 36, 0],
    };
  };
}
