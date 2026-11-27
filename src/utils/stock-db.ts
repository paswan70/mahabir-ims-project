import type { SupabaseClient } from "@supabase/supabase-js";

export type DateFilterPreset =
  | "all"
  | "today"
  | "yesterday"
  | "7days"
  | "month"
  | "custom";

export function normalizeTxType(tx: Record<string, any>): "In" | "Out" {
  const raw = String(tx?.type || tx?.in_out || "").trim().toLowerCase();
  return raw === "out" ? "Out" : "In";
}

export function getRawTxDateString(tx: Record<string, any>): string {
  return String(
    tx?.created_at || tx?.timestamp || tx?.entry_date || tx?.date || ""
  ).trim();
}

/**
 * Parses ISO timestamps as well as DD/MM/YYYY [HH:mm[:ss] [AM/PM]] strings
 * from Google Sheets imports into epoch milliseconds.
 */
export function parseTxTimestamp(txOrDate: Record<string, any> | string | null | undefined): number {
  const str =
    typeof txOrDate === "string"
      ? txOrDate.trim()
      : txOrDate
        ? getRawTxDateString(txOrDate)
        : "";
  if (!str) return 0;

  // DD/MM/YYYY or DD-MM-YYYY with optional time
  const dmyMatch = str.match(
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i
  );
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    const year = parseInt(dmyMatch[3], 10);
    let hours = parseInt(dmyMatch[4] || "0", 10);
    const minutes = parseInt(dmyMatch[5] || "0", 10);
    const seconds = parseInt(dmyMatch[6] || "0", 10);
    const ampm = (dmyMatch[7] || "").toUpperCase();
    if (ampm === "PM" && hours < 12) hours += 12;
    if (ampm === "AM" && hours === 12) hours = 0;
    const dt = new Date(year, month, day, hours, minutes, seconds);
    return isNaN(dt.getTime()) ? 0 : dt.getTime();
  }

  const parsed = Date.parse(str);
  return isNaN(parsed) ? 0 : parsed;
}

export function formatTxDateTime(txOrDate: Record<string, any> | string | null | undefined): string {
  const rawStr =
    typeof txOrDate === "string"
      ? txOrDate.trim()
      : txOrDate
        ? getRawTxDateString(txOrDate)
        : "";
  if (!rawStr) return "-";

  const ms = parseTxTimestamp(rawStr);
  if (!ms) return rawStr;

  const d = new Date(ms);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function toLocalDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTxLocalDateYmd(tx: Record<string, any>): string | null {
  const ms = parseTxTimestamp(tx);
  if (!ms) return null;
  return toLocalDateYmd(new Date(ms));
}

export function matchesDateFilter(
  tx: Record<string, any>,
  preset: DateFilterPreset,
  customFrom: string,
  customTo: string
): boolean {
  if (preset === "all") return true;

  const txYmd = getTxLocalDateYmd(tx);
  if (!txYmd) return false;

  const now = new Date();
  const todayYmd = toLocalDateYmd(now);

  if (preset === "today") {
    return txYmd === todayYmd;
  }

  if (preset === "yesterday") {
    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    return txYmd === toLocalDateYmd(yest);
  }

  if (preset === "7days") {
    const weekAgo = new Date(now);
    weekAgo.setDate(weekAgo.getDate() - 6);
    const startYmd = toLocalDateYmd(weekAgo);
    return txYmd >= startYmd && txYmd <= todayYmd;
  }

  if (preset === "month") {
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    return txYmd >= monthStart && txYmd <= todayYmd;
  }

  if (preset === "custom") {
    const from = customFrom.trim();
    const to = customTo.trim();
    if (from && txYmd < from) return false;
    if (to && txYmd > to) return false;
    return true;
  }

  return true;
}

/**
 * Fetches ALL rows from `stock_transactions` in 1000-row pages so large tables
 * (>1000 rows) never truncate recent scans, and sorts newest-first in JS.
 */
export async function fetchAllStockTransactions(
  client: SupabaseClient,
  filterItemName?: string
): Promise<{ data: any[]; error: string | null }> {
  const pageSize = 1000;
  let from = 0;
  const allRows: any[] = [];

  while (true) {
    let query = client
      .from("stock_transactions")
      .select("*")
      .range(from, from + pageSize - 1);

    if (filterItemName && filterItemName.trim()) {
      query = query.ilike("item_name", filterItemName.trim());
    }

    const { data, error } = await query;
    if (error) {
      return { data: allRows, error: error.message };
    }

    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  allRows.sort((a, b) => parseTxTimestamp(b) - parseTxTimestamp(a));
  return { data: allRows, error: null };
}

function extractMissingColumn(errorMsg: string): string | null {
  if (!errorMsg) return null;
  const pgrstMatch = errorMsg.match(/Could not find the '([^']+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];

  const pgMatch = errorMsg.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
  if (pgMatch?.[1]) return pgMatch[1];

  const genericPg = errorMsg.match(/column "([^"]+)" does not exist/i);
  if (genericPg?.[1]) return genericPg[1];

  return null;
}

/**
 * Inserts into `stock_transactions`, automatically stripping any optional columns
 * that don't exist in the target Supabase table schema so inserts never fail silently.
 */
export async function insertStockTransactionSchemaSafe(
  client: SupabaseClient,
  candidateRow: Record<string, any>
): Promise<{ data: any; error: string | null }> {
  const payload: Record<string, any> = { ...candidateRow };
  const maxRetries = Object.keys(payload).length;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const { data, error } = await client
      .from("stock_transactions")
      .insert(payload)
      .select()
      .maybeSingle();

    if (!error) {
      return { data, error: null };
    }

    const missingCol = extractMissingColumn(error.message || "");
    if (missingCol && missingCol in payload) {
      delete payload[missingCol];
      continue;
    }

    return { data: null, error: error.message };
  }

  return { data: null, error: "Could not insert transaction into stock_transactions." };
}

/**
 * Updates `items.closing_stock` (and optional fields if present in schema).
 */
export async function updateItemStockSchemaSafe(
  client: SupabaseClient,
  itemName: string,
  newStock: number,
  updatedBy: string
): Promise<{ error: string | null }> {
  const payload: Record<string, any> = {
    closing_stock: newStock,
    current_stock: newStock,
    updated_at: new Date().toISOString(),
    updated_by: updatedBy,
  };

  for (let attempt = 0; attempt <= 4; attempt++) {
    const { error } = await client
      .from("items")
      .update(payload)
      .ilike("item_name", itemName.trim());

    if (!error) return { error: null };

    const missingCol = extractMissingColumn(error.message || "");
    if (missingCol && missingCol in payload) {
      delete payload[missingCol];
      if (Object.keys(payload).length === 0) return { error: null };
      continue;
    }

    return { error: error.message };
  }

  return { error: null };
}

export type TransactionWithRunningClosing = Record<string, any> & {
  _normType: "In" | "Out";
  _tsMs: number;
  _runningClosing: number;
};

/**
 * Computes the exact chronological running closing stock after each transaction,
 * then returns rows sorted newest-first (today at top, oldest at bottom).
 */
export function buildTransactionsWithRunningClosing(
  txs: any[]
): TransactionWithRunningClosing[] {
  const enriched = txs.map((tx, idx) => ({
    ...tx,
    _origIdx: idx,
    _normType: normalizeTxType(tx),
    _tsMs: parseTxTimestamp(tx),
    _runningClosing: 0,
  }));

  // Oldest -> Newest for chronological running balance
  enriched.sort((a, b) => {
    if (a._tsMs !== b._tsMs) return a._tsMs - b._tsMs;
    return a._origIdx - b._origIdx;
  });

  let balance = 0;
  for (const row of enriched) {
    const qty = Number(row.quantity || 0);
    balance = row._normType === "In" ? balance + qty : balance - qty;
    row._runningClosing = Math.max(0, Math.round(balance * 100) / 100);
  }

  // Newest -> Oldest for display (today at top)
  enriched.sort((a, b) => {
    if (b._tsMs !== a._tsMs) return b._tsMs - a._tsMs;
    return b._origIdx - a._origIdx;
  });

  return enriched;
}
