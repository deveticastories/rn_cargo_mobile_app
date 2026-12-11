/**
 * Bundle barcodes. Every confirmed bundle gets an ID — the booking ID, "_", then the
 * bundle number padded to two digits (booking BK1023 with 3 bundles gives
 * BK1023_01, BK1023_02 and BK1023_03) — and a PDF417 barcode.
 *
 * PDF417 is a stacked barcode (the kind on shipping labels and ID cards) that holds
 * the bundle's details as plain text (`bundleBarcodeText`): bundle number, booking ID,
 * booking date, sender, receiver and products. A PDF417 / 2D scanner shows them with
 * no app or internet. The ID is printed under the barcode too. `pdf417Svg` draws it;
 * the Barcode component shows it on screen and `downloadBarcodeLabelsPdf` prints it.
 *
 * Encoded by bwip-js's "generic" build: it has no other dependencies (the package's
 * React Native build needs react-zlib-js for PNGs, which we don't use).
 */
import bwip from "bwip-js/generic";
import { downloadPdf } from "./downloads";
import { A4_PORTRAIT, esc } from "./pdfFrame";

/** The barcode ID of one bundle: "BK1023" + bundle 3 → "BK1023_03". */
export function bundleBarcodeId(bookingCode: string, bundleNo: number): string {
  return `${bookingCode}_${String(bundleNo).padStart(2, "0")}`;
}

/**
 * Reads what a scanner returned from one of our labels: the full details text
 * ("Bundle: BK1023_03 (3 of 5)\nBooking ID: BK1023…"), a bare bundle ID ("BK1023_03")
 * or just a booking ID ("BK1023"). `bundleId` is null when no bundle number was found.
 */
export function parseScannedBarcode(raw: string): { bookingCode: string; bundleId: string | null; bundleNo: number | null } | null {
  const text = raw.trim();
  if (!text) return null;
  const id = text.match(/Bundle:\s*(\S+)/i)?.[1] ?? text.split(/\s/)[0];
  const bundle = id.match(/^(.+)_(\d+)$/);
  if (bundle) return { bookingCode: bundle[1], bundleId: bundleBarcodeId(bundle[1], Number(bundle[2])), bundleNo: Number(bundle[2]) };
  const booking = text.match(/Booking ID:\s*(\S+)/i)?.[1] ?? id;
  return { bookingCode: booking, bundleId: null, bundleNo: null };
}

/** Barcode IDs in bundle order ("…_02" before "…_10"). */
export function sortBarcodeIds(ids: string[]): string[] {
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export interface BundleBarcodeInfo {
  barcodeId: string;
  bundleNo: number;
  bundleCount: number;
  bookingCode: string;
  bookingDate: string;
  /** Name and place, e.g. "Ravi Kumar, Kochi". */
  sender: string;
  receiver: string;
  /** Product (and fabric) with its quantity. */
  products: { name: string; qty: string }[];
}

/** What a scanner shows: the bundle's details, one per line. */
export function bundleBarcodeText(i: BundleBarcodeInfo): string {
  return [
    `Bundle: ${i.barcodeId} (${i.bundleNo} of ${i.bundleCount})`,
    `Booking ID: ${i.bookingCode}`,
    i.bookingDate ? `Booking date: ${i.bookingDate}` : "",
    `Sender: ${i.sender || "-"}`,
    `Receiver: ${i.receiver || "-"}`,
    "Products:",
    ...(i.products.length ? i.products.map((p, n) => `${n + 1}. ${p.name || "-"} x ${p.qty}`) : ["-"]),
  ]
    .filter(Boolean)
    .join("\n")
    .replace(/·/g, "-");
}

/** UTF-8 bytes of `text`, one character per byte (what bwip-js encodes). */
function utf8Bytes(text: string): string {
  let out = "";
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    const bytes =
      c < 0x80
        ? [c]
        : c < 0x800
          ? [0xc0 | (c >> 6), 0x80 | (c & 0x3f)]
          : c < 0x10000
            ? [0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)]
            : [0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)];
    out += String.fromCharCode(...bytes);
  }
  return out;
}

export interface BarcodeSvg {
  svg: string;
  /** The drawing's size (its viewBox), for keeping its proportions. */
  width: number;
  height: number;
}

/**
 * `text` as a PDF417 barcode SVG. Plain English text is encoded as is; text with other
 * letters (e.g. Malayalam or Arabic names) goes as UTF-8 with an ECI marker so scanners
 * show it correctly.
 */
export function pdf417Svg(text: string): BarcodeSvg {
  const ascii = !/[^\x00-\x7f]/.test(text);
  // The module grid only (bwip-js's own SVG is many touching shapes, which phones
  // anti-alias into faint seams); we draw it below as solid, slightly overlapping bars.
  const [sym] = bwip.raw({
    bcid: "pdf417",
    // ECI 26 = UTF-8. With `parse`, "^" starts an escape, so a literal one is written ^094.
    text: ascii ? text : `^ECI000026${utf8Bytes(text).replace(/\^/g, "^094")}`,
    parse: !ascii,
    // PDF417 options bwip-js passes straight through (not in its typings).
    ...({ columns: 6 } as object),
  }) as { pixs: number[]; pixx: number }[];
  const cols = sym.pixx;
  const rows = sym.pixs.length / cols;
  const ROW_H = 3; // each row 3 modules tall, the usual PDF417 proportion
  const QUIET = 2; // blank modules around the symbol
  const OVERLAP = 0.15; // each row reaches slightly into the next, so no hairline gaps

  let d = "";
  for (let r = 0; r < rows; r++) {
    const y = QUIET + r * ROW_H;
    const h = ROW_H + (r < rows - 1 ? OVERLAP : 0);
    for (let c = 0; c < cols; ) {
      if (!sym.pixs[r * cols + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < cols && sym.pixs[r * cols + c]) c++;
      d += `M${QUIET + start} ${y}h${c - start}v${h}h${start - c}z`;
    }
  }
  const width = cols + QUIET * 2;
  const height = rows * ROW_H + QUIET * 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges"><path d="${d}" fill="#000"/></svg>`;
  return { svg, width, height };
}

/** `pdf417Svg`, falling back to just the bundle ID if the details can't be encoded. */
export function bundleBarcodeSvg(data: string, barcodeId: string): BarcodeSvg {
  try {
    return pdf417Svg(data || barcodeId);
  } catch {
    return pdf417Svg(barcodeId);
  }
}

export interface BarcodeLabel {
  barcodeId: string;
  bundleNo: number;
  bundleCount: number;
  /** What the barcode holds (`bundleBarcodeText`). */
  data: string;
}

/** One A4 sheet (or more) of barcode labels, two per row, to cut out and stick on the bundles. */
export async function downloadBarcodeLabelsPdf(
  fileName: string,
  booking: { code: string; date: string; sender: string; receiver: string },
  labels: BarcodeLabel[]
): Promise<void> {
  const label = (l: BarcodeLabel) => `<div class="label">
    <div class="top"><b>${esc(booking.code)}</b><span>Bundle ${l.bundleNo} of ${l.bundleCount}</span></div>
    <div class="parties">${esc(booking.sender)} → ${esc(booking.receiver)}</div>
    <div class="bars">${bundleBarcodeSvg(l.data, l.barcodeId).svg.replace("<svg ", '<svg width="100%" ')}</div>
    <div class="id">${esc(l.barcodeId)}</div>
    ${booking.date ? `<div class="date">${esc(booking.date)}</div>` : ""}
  </div>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"/><style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: Helvetica, Arial, sans-serif; color: #000; margin: 0; }
    .grid { display: flex; flex-wrap: wrap; gap: 6mm; }
    .label { width: calc(50% - 3mm); border: 0.8pt dashed #000; padding: 4mm 5mm; page-break-inside: avoid; break-inside: avoid; }
    .top { display: flex; justify-content: space-between; font-size: 11pt; }
    .parties { font-size: 8.5pt; margin: 1.5mm 0 3mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bars svg { display: block; }
    .id { text-align: center; font-family: "Courier New", monospace; font-weight: bold; font-size: 13pt; letter-spacing: 1px; margin-top: 1.5mm; }
    .date { text-align: center; font-size: 8pt; margin-top: 1mm; }
  </style></head><body><div class="grid">${labels.map(label).join("")}</div></body></html>`;
  await downloadPdf({ fileName, html, size: A4_PORTRAIT });
}
