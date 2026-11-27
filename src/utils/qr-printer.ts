import QRCode from "qrcode";
import { Platform } from "react-native";

export type QrItemRecord = {
  id: string;
  item_name: string;
  quantity: number;
  bundle: number | null;
  total_qty: number | null;
  created_at?: string | null;
  updated_at?: string | null;
  updated_by?: string | null;
};

export type QrLabelPreview = {
  id: string;
  serialNumber: number;
  serialFormatted: string;
  itemName: string;
  qtyPerUnit: number;
  bundle: number;
  totalQty: number;
  qrPayload: string;
};

export type LabelSizeKey = "85x55" | "45x55" | "50x30";

export const LABEL_SIZE_PRESETS: Record<
  LabelSizeKey,
  { widthMm: number; heightMm: number; label: string }
> = {
  "85x55": { widthMm: 85, heightMm: 55, label: "85mm × 55mm (TSC DA310)" },
  "45x55": { widthMm: 45, heightMm: 55, label: "45mm × 55mm (Compact)" },
  "50x30": { widthMm: 50, heightMm: 30, label: "50mm × 30mm (Small)" },
};

export type ParsedImportRow = {
  item_name: string;
  quantity: number;
  bundle: number | null;
  total_qty: number | null;
};

/**
 * Strips BOM, non-printable ASCII, and stray encoding artifacts so QR scanners
 * and TSPL printers receive clean ASCII payloads.
 */
export function cleanTextForQR(str: string): string {
  if (!str) return "";
  return str
    .replace(/^\uFEFF/, "")
    .replace(/[\u007F-\u009F]/g, "")
    .replace(/Â/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatSerial(serial: number): string {
  const safe = Number.isFinite(serial) && serial >= 0 ? Math.floor(serial) : 1;
  return String(safe).padStart(3, "0");
}

export function computeTotalQty(
  quantity: number | string | null | undefined,
  bundle: number | string | null | undefined
): number {
  const q = Number(quantity);
  const validQty = Number.isFinite(q) && q > 0 ? q : 1;
  const b = Number(bundle);
  const validBundle = Number.isFinite(b) && b > 0 ? b : 1;
  return Math.round(validQty * validBundle * 100) / 100;
}

/**
 * Builds the QR string in the exact format parsed by `parseQrData` in `qr-scaner.tsx`:
 * `Item: <FULL_ITEM_NAME>|Qty: <TOTAL_QTY>|S/N: <SERIAL>`
 */
export function buildQrPayload(
  itemName: string,
  totalQty: number,
  serialFormatted: string
): string {
  const cleaned = cleanTextForQR(itemName).replace(/\|/g, " ");
  return `Item: ${cleaned}|Qty: ${totalQty}|S/N: ${serialFormatted}`;
}

/**
 * Splits a long item name into up to 2 lines for physical label text
 * without altering the full name inside the QR payload.
 */
export function splitLabelTitle(
  title: string,
  maxCharsPerLine = 22
): [string, string | null] {
  const clean = cleanTextForQR(title);
  if (clean.length <= maxCharsPerLine) {
    return [clean, null];
  }

  const words = clean.split(" ");
  let line1 = "";
  let idx = 0;

  while (idx < words.length) {
    const candidate = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (candidate.length <= maxCharsPerLine) {
      line1 = candidate;
      idx++;
    } else {
      break;
    }
  }

  if (!line1) {
    line1 = clean.slice(0, maxCharsPerLine);
    const rest = clean.slice(maxCharsPerLine, maxCharsPerLine * 2).trim();
    return [line1, rest || null];
  }

  const remaining = words.slice(idx).join(" ").trim();
  if (!remaining) return [line1, null];
  return [
    line1,
    remaining.length > maxCharsPerLine
      ? remaining.slice(0, maxCharsPerLine - 1) + "."
      : remaining,
  ];
}

/**
 * Generates TSPL command strings for TSC DA310 thermal printer via QZ Tray.
 */
export function buildTsplLabelCommands(
  labels: QrLabelPreview[],
  options: {
    sizeKey: LabelSizeKey;
    density?: number;
    speed?: number;
    gapMm?: number;
  }
): string[] {
  const preset = LABEL_SIZE_PRESETS[options.sizeKey] || LABEL_SIZE_PRESETS["85x55"];
  const density = Math.min(15, Math.max(1, options.density ?? 12));
  const speed = Math.min(6, Math.max(1, options.speed ?? 3));
  const gapMm = Math.max(0, options.gapMm ?? 2);

  return labels.map((label) => {
    const safeForTsplQuotes = (val: string) =>
      cleanTextForQR(val).replace(/"/g, "'").trim();

    const qrData = safeForTsplQuotes(label.qrPayload);
    const footerText = `Qty: ${label.totalQty} | S/N: ${label.serialFormatted}`;

    if (options.sizeKey === "85x55") {
      const [line1, line2] = splitLabelTitle(label.itemName, 24);
      const titleCommands = line2
        ? `TEXT 260,12,"2",0,1,1,"${safeForTsplQuotes(line1)}"\n` +
          `TEXT 260,38,"2",0,1,1,"${safeForTsplQuotes(line2)}"\n`
        : `TEXT 300,20,"2",0,1,1,"${safeForTsplQuotes(line1)}"\n`;

      return (
        `SIZE ${preset.widthMm} mm,${preset.heightMm} mm\n` +
        `GAP ${gapMm} mm,0 mm\n` +
        "DIRECTION 1\n" +
        "REFERENCE 0,0\n" +
        "CODEPAGE 437\n" +
        `DENSITY ${density}\n` +
        `SPEED ${speed}\n` +
        "CLS\n" +
        titleCommands +
        `QRCODE 240,72,M,6,A,0,M2,S7,"${qrData}"\n` +
        `TEXT 280,335,"2",0,1,1,"${footerText}"\n` +
        "PRINT 1,1\n"
      );
    }

    if (options.sizeKey === "45x55") {
      const [line1, line2] = splitLabelTitle(label.itemName, 20);
      const titleCommands = line2
        ? `TEXT 24,14,"2",0,1,1,"${safeForTsplQuotes(line1)}"\n` +
          `TEXT 24,40,"2",0,1,1,"${safeForTsplQuotes(line2)}"\n`
        : `TEXT 24,20,"2",0,1,1,"${safeForTsplQuotes(line1)}"\n`;

      return (
        `SIZE ${preset.widthMm} mm,${preset.heightMm} mm\n` +
        `GAP ${gapMm} mm,0 mm\n` +
        "DIRECTION 1\n" +
        "REFERENCE 0,0\n" +
        "CODEPAGE 437\n" +
        `DENSITY ${density}\n` +
        `SPEED ${speed}\n` +
        "CLS\n" +
        titleCommands +
        `QRCODE 65,75,M,5,A,0,M2,S7,"${qrData}"\n` +
        `TEXT 24,330,"2",0,1,1,"${footerText}"\n` +
        "PRINT 1,1\n"
      );
    }

    // 50x30 compact
    const [line1] = splitLabelTitle(label.itemName, 24);
    return (
      `SIZE ${preset.widthMm} mm,${preset.heightMm} mm\n` +
      `GAP ${gapMm} mm,0 mm\n` +
      "DIRECTION 1\n" +
      "REFERENCE 0,0\n" +
      "CODEPAGE 437\n" +
      `DENSITY ${density}\n` +
      `SPEED ${speed}\n` +
      "CLS\n" +
      `TEXT 20,10,"1",0,1,1,"${safeForTsplQuotes(line1)}"\n` +
      `QRCODE 115,38,M,4,A,0,M2,S7,"${qrData}"\n` +
      `TEXT 20,205,"1",0,1,1,"${footerText}"\n` +
      "PRINT 1,1\n"
    );
  });
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates a self-contained HTML print sheet with crisp vector SVGs for all labels.
 */
export async function buildPrintableLabelsHtml(
  labels: QrLabelPreview[],
  widthMm: number,
  heightMm: number
): Promise<string> {
  const qrSizeMm = Math.max(18, Math.min(widthMm - 10, heightMm - 20));
  const cardsHtml = await Promise.all(
    labels.map(async (lbl) => {
      const svgMarkup = await QRCode.toString(lbl.qrPayload, {
        type: "svg",
        margin: 1,
        errorCorrectionLevel: "M",
      });
      return `
        <div class="label-card">
          <div class="item-title">${escapeHtml(lbl.itemName)}</div>
          <div class="qr-wrap">${svgMarkup}</div>
          <div class="item-meta">Total Qty: ${lbl.totalQty} | S/N: ${escapeHtml(lbl.serialFormatted)}</div>
        </div>
      `;
    })
  );

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Mahabir QR Labels (${labels.length})</title>
  <style>
    @page {
      size: ${widthMm}mm ${heightMm}mm;
      margin: 0;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, sans-serif;
      background: #fff;
      color: #000;
    }
    .label-card {
      width: ${widthMm}mm;
      height: ${heightMm}mm;
      padding: 2.5mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      text-align: center;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
    }
    .label-card:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .item-title {
      font-size: ${widthMm <= 50 ? "8.5px" : "10px"};
      font-weight: 700;
      line-height: 1.15;
      max-height: 24px;
      overflow: hidden;
      word-break: break-word;
    }
    .qr-wrap {
      width: ${qrSizeMm}mm;
      height: ${qrSizeMm}mm;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .qr-wrap svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .item-meta {
      font-size: ${widthMm <= 50 ? "8.5px" : "9.5px"};
      font-weight: 700;
    }
  </style>
</head>
<body>
  ${cardsHtml.join("\n")}
</body>
</html>`;
}

/**
 * Triggers browser print dialog for generated HTML without failing on popup blockers.
 */
export function printHtmlOnWeb(html: string): boolean {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;

  const printWin = window.open("", "_blank", "width=520,height=640");
  if (printWin) {
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    setTimeout(() => {
      printWin.focus();
      printWin.print();
    }, 300);
    return true;
  }

  // Fallback hidden iframe if popup was blocked
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  }, 300);
  return true;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parses pasted Excel / Google Sheets (TSV) or CSV text into QR item rows.
 * Supports columns: Item Name | Quantity | Bundle | Total Qty
 */
export function parseBulkImportText(rawText: string): {
  rows: ParsedImportRow[];
  skipped: number;
} {
  const lines = (rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) return { rows: [], skipped: 0 };

  const isTsv = lines[0].includes("\t");
  const rows: ParsedImportRow[] = [];
  let skipped = 0;

  lines.forEach((line, index) => {
    const cells = isTsv ? line.split("\t").map((c) => c.trim()) : splitCsvLine(line);
    const first = cleanTextForQR(cells[0] || "");

    // Skip header line
    if (
      index === 0 &&
      /^(item\s*name|item_name|item)$/i.test(first)
    ) {
      return;
    }

    if (!first) {
      skipped++;
      return;
    }

    const qtyRaw = Number((cells[1] || "").replace(/,/g, "").trim());
    const quantity = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;

    const bundleStr = (cells[2] || "").replace(/,/g, "").trim();
    const bundleNum = bundleStr ? Number(bundleStr) : NaN;
    const bundle =
      Number.isFinite(bundleNum) && bundleNum > 0 ? bundleNum : null;

    const totalStr = (cells[3] || "").replace(/,/g, "").trim();
    const totalNum = totalStr ? Number(totalStr) : NaN;
    const total_qty =
      Number.isFinite(totalNum) && totalNum > 0
        ? totalNum
        : bundle
          ? computeTotalQty(quantity, bundle)
          : null;

    rows.push({
      item_name: first,
      quantity,
      bundle,
      total_qty,
    });
  });

  return { rows, skipped };
}

// --- QZ TRAY WEB INTEGRATION ---

declare global {
  interface Window {
    qz?: any;
  }
}

const QZ_SCRIPT_SRC = "https://cdn.jsdelivr.net/npm/qz-tray@2.2/qz-tray.min.js";
let qzLoadPromise: Promise<any> | null = null;

export function loadQzTrayScript(): Promise<any> {
  if (Platform.OS !== "web" || typeof window === "undefined") {
    return Promise.reject(new Error("QZ Tray is only supported on Web browsers."));
  }

  if (window.qz) {
    return Promise.resolve(window.qz);
  }

  if (qzLoadPromise) return qzLoadPromise;

  qzLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${QZ_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(window.qz));
      existing.addEventListener("error", () => {
        qzLoadPromise = null;
        reject(new Error("Failed to load QZ Tray script."));
      });
      return;
    }

    const script = document.createElement("script");
    script.src = QZ_SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      if (window.qz) resolve(window.qz);
      else {
        qzLoadPromise = null;
        reject(new Error("QZ Tray loaded but global object not found."));
      }
    };
    script.onerror = () => {
      qzLoadPromise = null;
      reject(new Error("Could not load QZ Tray SDK from CDN. Check internet connection."));
    };
    document.head.appendChild(script);
  });

  return qzLoadPromise;
}

export async function connectQzAndFetchPrinters(): Promise<{
  printers: string[];
  recommendedPrinter: string;
}> {
  const qz = await loadQzTrayScript();

  qz.security.setCertificatePromise((resolve: () => void) => {
    resolve();
  });

  if (typeof qz.security.setSignatureAlgorithm === "function") {
    qz.security.setSignatureAlgorithm("SHA512");
  }
  if (typeof qz.security.setSignaturePromise === "function") {
    qz.security.setSignaturePromise(() => (resolve: () => void) => resolve());
  }

  if (!qz.websocket.isActive()) {
    await qz.websocket.connect();
  }

  const printers: string[] = (await qz.printers.find()) || [];
  const tscMatch =
    printers.find(
      (p) =>
        p.toLowerCase().includes("tsc") || p.toLowerCase().includes("da310")
    ) ||
    printers[0] ||
    "";

  return { printers, recommendedPrinter: tscMatch };
}

export async function printTsplViaQz(
  printerName: string,
  tsplCommands: string[]
): Promise<void> {
  const qz = await loadQzTrayScript();
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect();
  }
  const config = qz.configs.create(printerName);
  await qz.print(config, tsplCommands);
}

export function isQzConnectedOnWeb(): boolean {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  return Boolean(window.qz?.websocket?.isActive?.());
}
