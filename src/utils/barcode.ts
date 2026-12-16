/**
 * Bundle barcodes. Every confirmed bundle gets an ID — the booking ID, "_", then the
 * bundle number padded to two digits (booking BK1023 with 3 bundles gives
 * BK1023_01, BK1023_02 and BK1023_03) — and a Code 128 barcode.
 *
 * Code 128 is the ordinary one-row barcode; it holds only the barcode ID
 * ("BK1023_03"), which is printed under the barcode too. `code128Svg` draws it;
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

export interface BarcodeSvg {
  svg: string;
  /** The drawing's size (its viewBox), for keeping its proportions. */
  width: number;
  height: number;
}

/**
 * `text` as a Code 128 barcode SVG: the plain one-row barcode any laser or camera
 * scanner reads. Widths are in modules (the narrowest bar).
 */
export function code128Svg(text: string): BarcodeSvg {
  // bwip-js gives the bar/space widths, starting with a bar.
  const [sym] = bwip.raw({ bcid: "code128", text }) as { sbs: number[] }[];
  const QUIET = 10; // blank modules either side, as Code 128 requires
  const BAR_H = 40;
  let x = QUIET;
  let d = "";
  sym.sbs.forEach((w, i) => {
    if (i % 2 === 0) d += `M${x} 0h${w}v${BAR_H}h${-w}z`;
    x += w;
  });
  const width = x + QUIET;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${BAR_H}" preserveAspectRatio="none" shape-rendering="crispEdges"><path d="${d}" fill="#000"/></svg>`;
  return { svg, width, height: BAR_H };
}

/** The bundle's barcode: it holds the barcode ID only (`_data` is kept for callers but not encoded). */
export function bundleBarcodeSvg(_data: string, barcodeId: string): BarcodeSvg {
  return code128Svg(barcodeId);
}

export interface BarcodeLabel {
  barcodeId: string;
  bundleNo: number;
  bundleCount: number;
  /** What the barcode holds (`bundleBarcodeText`). */
  data: string;
}

/** One A4 sheet (or more) of small barcode labels, three per row, to cut out and stick on the bundles. */
export async function downloadBarcodeLabelsPdf(
  fileName: string,
  booking: { code: string; date: string; sender: string; receiver: string },
  labels: BarcodeLabel[]
): Promise<void> {
  const label = (l: BarcodeLabel) => `<div class="label">
    <div class="top"><b>${esc(booking.code)}</b><span>Bundle ${l.bundleNo} of ${l.bundleCount}</span></div>
    <div class="parties">${esc(booking.sender)} → ${esc(booking.receiver)}</div>
    <div class="bars">${bundleBarcodeSvg(l.data, l.barcodeId).svg.replace("<svg ", '<svg width="100%" height="100%" ')}</div>
    <div class="id">${esc(l.barcodeId)}</div>
    ${booking.date ? `<div class="date">${esc(booking.date)}</div>` : ""}
  </div>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"/><style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: Helvetica, Arial, sans-serif; color: #000; margin: 0; }
    .grid { display: flex; flex-wrap: wrap; gap: 5mm; }
    .label { width: calc((100% - 10mm) / 3); border: 0.6pt dashed #000; padding: 2.5mm 3mm; page-break-inside: avoid; break-inside: avoid; }
    .top { display: flex; justify-content: space-between; font-size: 8pt; }
    .parties { font-size: 7pt; margin: 1mm 0 2mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bars { width: 48mm; max-width: 100%; height: 12mm; margin: 0 auto; }
    .bars svg { display: block; }
    .id { text-align: center; font-family: "Courier New", monospace; font-weight: bold; font-size: 9pt; letter-spacing: 0.5px; margin-top: 1mm; }
    .date { text-align: center; font-size: 6.5pt; margin-top: 0.5mm; }
  </style></head><body><div class="grid">${labels.map(label).join("")}</div></body></html>`;
  await downloadPdf({ fileName, html, size: A4_PORTRAIT });
}
