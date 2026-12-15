import type { QuoteItemRow } from "../../core/contracts/types";
import { formatCentsEs } from "../../core/fiscal/fiscalEngine";
import { sanitizeQuoteItemDescription } from "../../core/text/quoteDescriptionSanitizer";

function formatThousandthsEs(thousandths: number): string {
  const val = thousandths / 1000;
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/0+$/, "").replace(".", ",");
}

interface DocumentLinesBlocksProps {
  items: ReadonlyArray<QuoteItemRow>;
  isLaborOnly?: boolean;
  extraServiceRows?: Array<{
    key: string;
    description: string;
    quantityLabel: string;
    unitPriceLabel: string;
    subtotalCents: number;
  }>;
  testIdPrefix?: string;
}

export function DocumentLinesBlocks({
  items,
  isLaborOnly = false,
  extraServiceRows = [],
  testIdPrefix = "doc-lines",
}: DocumentLinesBlocksProps) {
  const indexedItems = items.map((item, idx) => ({ item, idx }));
  const serviceItems = indexedItems.filter(
    ({ item }) => (item.item_type ?? "service") !== "material"
  );
  const materialItems = indexedItems.filter(({ item }) => item.item_type === "material");

  const hasServices = serviceItems.length > 0 || extraServiceRows.length > 0;
  const hasMaterials = materialItems.length > 0;
  const showBlockSubtotals = hasServices && hasMaterials && !isLaborOnly;

  const serviceSubtotalCents =
    serviceItems.reduce((acc, { item }) => acc + item.line_subtotal_cents, 0) +
    extraServiceRows.reduce((acc, row) => acc + row.subtotalCents, 0);
  const materialSubtotalCents = materialItems.reduce(
    (acc, { item }) => acc + item.line_subtotal_cents,
    0
  );

  if (isLaborOnly) {
    return (
      <div className="space-y-2" data-testid={`${testIdPrefix}-labor-only`}>
        {indexedItems.map(({ item, idx }) => {
          const cleanDescription = sanitizeQuoteItemDescription(item.description, {
            knownPricesCents: [item.unit_price_cents, item.line_subtotal_cents],
          });
          return (
            <div
              key={item.id}
              data-testid={`quote-detail-line-${idx}`}
              className="w-full max-w-full overflow-hidden rounded-xl border border-[#E5DFD2] bg-[#FFFDF7]/90 p-3 flex items-start justify-between gap-2"
            >
              <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-[13px] font-semibold text-[#2C2621] leading-snug">
                {cleanDescription}
              </div>
              <span className="shrink-0 rounded-full bg-[#EAE5D9] border border-[#E5DFD2] px-2 py-0.5 text-[10px] font-semibold text-[#3D352E]">
                {item.category}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  const renderBlockTable = (params: {
    blockKey: "service" | "material";
    title: string;
    rows: Array<{
      key: string;
      originalIdx?: number;
      description: string;
      category?: string;
      showUnits: boolean;
      quantityLabel: string;
      unitPriceLabel: string;
      subtotalCents: number;
    }>;
    subtotalLabel: string;
    subtotalCents: number;
  }) => (
    <div
      key={params.blockKey}
      data-testid={`${testIdPrefix}-block-${params.blockKey}`}
      className="w-full max-w-full overflow-hidden rounded-xl border border-[#E5DFD2] bg-[#FFFDF7]"
    >
      <div className="border-b border-[#E5DFD2] bg-[#F5F1E6] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-[#4A2500]">
        {params.title} ({params.rows.length})
      </div>
      <table className="block w-full border-collapse text-[11px] sm:table sm:table-auto print:table print:table-auto">
        <thead className="hidden sm:table-header-group print:table-header-group">
          <tr className="border-b border-[#E5DFD2] bg-[#FFFDF7] text-[#6B6860]">
            <th className="py-1.5 pl-2.5 pr-1 text-left font-semibold">Concepto</th>
            <th className="w-[1%] whitespace-nowrap py-1.5 px-1.5 text-right font-semibold">Cant.</th>
            <th className="w-[1%] whitespace-nowrap py-1.5 px-1.5 text-right font-semibold">Precio</th>
            <th className="w-[1%] whitespace-nowrap py-1.5 pl-1.5 pr-2.5 text-right font-semibold">Importe</th>
          </tr>
        </thead>
        <tbody className="block sm:table-row-group print:table-row-group">
          {params.rows.map((row) => (
            <tr
              key={row.key}
              data-testid={
                row.originalIdx !== undefined ? `quote-detail-line-${row.originalIdx}` : undefined
              }
              className="block border-b border-[#E5DFD2]/70 last:border-b-0 sm:table-row sm:align-top print:table-row print:align-top"
            >
              <td className="block w-full min-w-0 px-3 py-2.5 text-left sm:table-cell sm:w-auto sm:py-2 sm:pl-2.5 sm:pr-1 print:table-cell print:w-auto print:py-2 print:pl-2.5 print:pr-1">
                <div className="w-full min-w-0 break-words [overflow-wrap:anywhere] text-[12px] sm:text-[11px] print:text-[11px] font-semibold text-[#2C2621] leading-snug">
                  {row.description}
                </div>
                {row.category && (
                  <span className="mt-1.5 sm:mt-1 print:mt-1 inline-flex rounded-full bg-[#EAE5D9] border border-[#E5DFD2] px-1.5 py-0.5 text-[9px] font-semibold text-[#3D352E]">
                    {row.category}
                  </span>
                )}
                <div className="mt-2.5 pt-2 border-t border-[#E5DFD2]/60 flex items-baseline justify-between gap-2 sm:hidden print:hidden">
                  <span className="min-w-0 break-words font-mono font-mono-nums tabular-nums text-[11px] text-[#6B6860]">
                    {row.showUnits
                      ? row.quantityLabel && row.unitPriceLabel
                        ? `${row.quantityLabel} × ${row.unitPriceLabel}`
                        : row.quantityLabel || row.unitPriceLabel
                      : ""}
                  </span>
                  <span className="shrink-0 font-mono font-mono-nums tabular-nums text-[12px] font-bold text-[#2C2621] whitespace-nowrap">
                    {formatCentsEs(row.subtotalCents)}
                  </span>
                </div>
              </td>
              <td className="hidden sm:table-cell print:table-cell py-2 px-1.5 text-right font-mono font-mono-nums tabular-nums text-[#6B6860] whitespace-nowrap">
                {row.showUnits ? row.quantityLabel : ""}
              </td>
              <td className="hidden sm:table-cell print:table-cell py-2 px-1.5 text-right font-mono font-mono-nums tabular-nums text-[#6B6860] whitespace-nowrap">
                {row.showUnits ? row.unitPriceLabel : ""}
              </td>
              <td className="hidden sm:table-cell print:table-cell py-2 pl-1.5 pr-2.5 text-right font-mono font-mono-nums tabular-nums font-bold text-[#2C2621] whitespace-nowrap">
                {formatCentsEs(row.subtotalCents)}
              </td>
            </tr>
          ))}
        </tbody>
        {showBlockSubtotals && (
          <tfoot className="block sm:table-footer-group print:table-footer-group">
            <tr className="flex items-baseline justify-between gap-2 border-t border-[#E5DFD2] bg-[#EDE9FE]/55 px-3 py-2 sm:table-row sm:p-0 print:table-row print:p-0">
              <td
                colSpan={3}
                className="block min-w-0 p-0 text-left font-bold text-[#2C2621] sm:table-cell sm:py-1.5 sm:pl-2.5 sm:pr-1 print:table-cell print:py-1.5 print:pl-2.5 print:pr-1"
              >
                {params.subtotalLabel}
              </td>
              <td className="block shrink-0 p-0 text-right font-mono font-mono-nums tabular-nums font-bold text-[#2C2621] whitespace-nowrap sm:table-cell sm:py-1.5 sm:pl-1 sm:pr-2.5 print:table-cell print:py-1.5 print:pl-1 print:pr-2.5">
                {formatCentsEs(params.subtotalCents)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );

  const mapItemRow = ({ item, idx }: { item: QuoteItemRow; idx: number }) => {
    const showUnits = Number(item.show_units ?? 1) !== 0;
    const cleanDescription = sanitizeQuoteItemDescription(item.description, {
      knownPricesCents: [item.unit_price_cents, item.line_subtotal_cents],
    });
    return {
      key: item.id,
      originalIdx: idx,
      description: cleanDescription,
      category: item.category,
      showUnits,
      quantityLabel: showUnits ? `${formatThousandthsEs(item.quantity_thousandths)} ${item.unit}` : "",
      unitPriceLabel: showUnits ? formatCentsEs(item.unit_price_cents) : "",
      subtotalCents: item.line_subtotal_cents,
    };
  };

  return (
    <div className="space-y-3" data-testid={testIdPrefix}>
      {hasServices &&
        renderBlockTable({
          blockKey: "service",
          title: "Trabajos / Mano de obra",
          rows: [
            ...serviceItems.map(mapItemRow),
            ...extraServiceRows.map((extra) => ({
              key: extra.key,
              description: extra.description,
              showUnits: true,
              quantityLabel: extra.quantityLabel,
              unitPriceLabel: extra.unitPriceLabel,
              subtotalCents: extra.subtotalCents,
            })),
          ],
          subtotalLabel: "Subtotal Trabajos / Mano de obra",
          subtotalCents: serviceSubtotalCents,
        })}

      {hasMaterials &&
        renderBlockTable({
          blockKey: "material",
          title: "Materiales",
          rows: materialItems.map(mapItemRow),
          subtotalLabel: "Subtotal Materiales",
          subtotalCents: materialSubtotalCents,
        })}
    </div>
  );
}
