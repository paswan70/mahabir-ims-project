import { supabase } from "./supabase";
import {
  fetchAllStockTransactions,
  formatTxDateTime,
  getTxLocalDateYmd,
  normalizeTxType,
  toLocalDateYmd,
} from "../utils/stock-db";

export type AppPageInfo = {
  id: string;
  route: string;
  title: string;
  description: string;
  keywords: string[];
  adminOnly?: boolean;
};

export const APP_PAGES: AppPageInfo[] = [
  {
    id: "dashboard",
    route: "/dashboard",
    title: "Dashboard",
    description: "Main home screen showing all IMS, PMS, Tasks & Operations modules",
    keywords: ["dashboard", "home", "main", "modules"],
  },
  {
    id: "stock",
    route: "/stock",
    title: "IMS In/Out",
    description: "Manual stock Inward / Outward entries and Stock Entries Log with search & date filter",
    keywords: ["stock", "in/out", "in out", "inward", "outward", "entry", "entries", "transaction"],
  },
  {
    id: "ims-stock",
    route: "/ims-stock",
    title: "IMS Stock",
    description: "Live closing stock register, Min/Max thresholds, low stock status & Stock Movement History modal",
    keywords: ["ims stock", "closing", "closing stock", "low stock", "out of stock", "register", "balance"],
  },
  {
    id: "items",
    route: "/items",
    title: "Items Master",
    description: "Manage all inventory items, vendor details, min/max, secondary names (2-5) & search",
    keywords: ["items", "item master", "vendor", "master", "rename"],
  },
  {
    id: "qr-scaner",
    route: "/qr-scaner",
    title: "QR Scanner",
    description: "Scan QR labels via camera/gallery/test bar to auto-submit In/Out stock entries",
    keywords: ["qr scanner", "scan", "scanner", "camera", "scan qr"],
  },
  {
    id: "generate-qr",
    route: "/generate-qr",
    title: "Generate QR",
    description: "Generate QR labels with Qty & Bundle table, preview, PDF print & direct TSC DA310 print via QZ Tray",
    keywords: ["generate qr", "qr print", "label", "printer", "tsc", "qz tray", "bundle"],
  },
  {
    id: "tasks",
    route: "/tasks",
    title: "Task Manager",
    description: "Daily task creation, delegation, checklists and activity tracking",
    keywords: ["task", "tasks", "delegation", "checklist", "todo"],
  },
  {
    id: "profile",
    route: "/profile",
    title: "My Profile",
    description: "View and edit personal profile, avatar and account details",
    keywords: ["profile", "account", "my profile", "avatar"],
  },
  {
    id: "users",
    route: "/users",
    title: "User Management",
    description: "Admin panel to create users, manage roles and allowed page permissions",
    keywords: ["user", "users", "user management", "permissions", "role", "admin"],
    adminOnly: true,
  },
];

export type AiChatMessage = {
  id: string;
  role: "user" | "ai";
  text: string;
  suggestedRoutes?: string[];
  navigatedTo?: string | null;
  timestamp: string;
};

export type LiveImsSnapshot = {
  fetchedAt: string;
  user: {
    email: string;
    name: string;
    role: string;
    company: string;
    allowedPages: string[] | null;
  };
  items: {
    item_name: string;
    vendor_name: string;
    vendor_item_name: string;
    closing_stock: number;
    min_qty: number;
    max_qty: number;
    in_transit: number;
    out_transit: number;
    unconfirm_ot: number;
    stock_36: number;
    total_in: number;
    total_out: number;
    aliases: string[];
  }[];
  transactions: any[];
  qrItems: {
    item_name: string;
    quantity: number;
    bundle: number | null;
    total_qty: number;
  }[];
  nextQrSerial: number;
  tasks: {
    title: string;
    status: string;
    priority: string;
    assigned_to: string;
    category: string;
    due_date: string;
  }[];
  usersCount: number;
};

const GEMINI_MODEL_CANDIDATES = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
];

function getGeminiApiKey(): string {
  return (process.env.EXPO_PUBLIC_GEMINI_API_KEY || "").trim();
}

/**
 * Fetches a unified live snapshot across Supabase tables for Mahabir AI.
 */
export async function fetchLiveImsSnapshot(): Promise<LiveImsSnapshot> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let profileData: any = null;
  if (user?.id) {
    try {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      profileData = data;
    } catch {}
  }

  const meta = user?.user_metadata || {};
  const userInfo = {
    email: user?.email || profileData?.email || "Unknown",
    name:
      profileData?.full_name ||
      meta.full_name ||
      (user?.email ? user.email.split("@")[0] : "User"),
    role: profileData?.access_role || meta.access_role || "User",
    company: profileData?.company_name || meta.company_name || "Mahabir Group",
    allowedPages:
      (profileData?.allowed_pages || meta.allowed_pages || null) as
        | string[]
        | null,
  };

  const [itemsRes, txRes, qrRes, serialRes, tasksRes, profilesCountRes] =
    await Promise.all([
      supabase.from("items").select("*").order("item_name", { ascending: true }),
      fetchAllStockTransactions(supabase),
      supabase.from("qr_items").select("*"),
      supabase
        .from("qr_serial_config")
        .select("next_serial")
        .eq("id", "default")
        .maybeSingle(),
      supabase.from("tasks").select("*"),
      supabase.from("profiles").select("id", { count: "exact", head: true }),
    ]);

  const transactions = txRes.data || [];
  const inOutMap: Record<string, { totalIn: number; totalOut: number }> = {};
  for (const tx of transactions) {
    const key = String(tx.item_name || "").trim().toLowerCase();
    if (!key) continue;
    if (!inOutMap[key]) inOutMap[key] = { totalIn: 0, totalOut: 0 };
    const qty = Number(tx.quantity || 0);
    if (normalizeTxType(tx) === "In") inOutMap[key].totalIn += qty;
    else inOutMap[key].totalOut += qty;
  }

  const items = (itemsRes.data || []).map((it: any) => {
    const key = String(it.item_name || "").trim().toLowerCase();
    const stats = inOutMap[key] || { totalIn: 0, totalOut: 0 };
    const closingStock =
      stats.totalIn > 0 || stats.totalOut > 0
        ? Math.max(0, stats.totalIn - stats.totalOut)
        : Math.max(0, Number(it.closing_stock ?? it.current_stock ?? 0));

    return {
      item_name: String(it.item_name || "").trim(),
      vendor_name: String(it.vendor_name || it.name_of_vendor || "").trim(),
      vendor_item_name: String(
        it.vendor_item_name || it.vendor_item || ""
      ).trim(),
      closing_stock: closingStock,
      min_qty: Number(it.min_qty ?? it.min ?? 0),
      max_qty: Number(it.max_qty ?? it.max ?? 0),
      in_transit: Number(it.in_transit ?? 0),
      out_transit: Number(it.out_transit ?? 0),
      unconfirm_ot: Number(it.unconfirm_ot ?? 0),
      stock_36: Number(it.stock_36 ?? 0),
      total_in: stats.totalIn,
      total_out: stats.totalOut,
      aliases: [
        it.item_name_2,
        it.item_name_3,
        it.item_name_4,
        it.item_name_5,
      ]
        .map((a: any) => String(a || "").trim())
        .filter(Boolean),
    };
  });

  const qrItems = (qrRes.data || []).map((row: any) => {
    const qty = Number(row["Quantity"] ?? row.quantity ?? 1) || 1;
    const rawBundle = row["Bundle"] ?? row.bundle;
    const bundleNum = Number(rawBundle);
    const bundle =
      rawBundle !== null &&
      rawBundle !== undefined &&
      Number.isFinite(bundleNum) &&
      bundleNum > 0
        ? bundleNum
        : null;
    const rawTotal = row["Total Qty"] ?? row.total_qty;
    const totalNum = Number(rawTotal);
    const totalQty =
      rawTotal !== null &&
      rawTotal !== undefined &&
      Number.isFinite(totalNum) &&
      totalNum > 0
        ? totalNum
        : qty * (bundle || 1);

    return {
      item_name: String(row["Item Name"] ?? row.item_name ?? "").trim(),
      quantity: qty,
      bundle,
      total_qty: totalQty,
    };
  });

  const tasks = (tasksRes.data || []).map((t: any) => ({
    title: String(t.title || "").trim(),
    status: String(t.status || "Pending"),
    priority: String(t.priority || "Medium"),
    assigned_to: String(t.assigned_to || ""),
    category: String(t.category || "General"),
    due_date: String(t.due_date || ""),
  }));

  return {
    fetchedAt: new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    user: userInfo,
    items,
    transactions,
    qrItems,
    nextQrSerial: Number(serialRes.data?.next_serial || 101),
    tasks,
    usersCount: Number(profilesCountRes.count || 0),
  };
}

/**
 * Extracts a concise, query-relevant live data context for Gemini so it has
 * complete visibility into stock, today's activity, QR items, tasks & pages
 * without blowing prompt size on thousands of rows.
 */
function buildContextPrompt(
  snapshot: LiveImsSnapshot,
  userQuestion: string,
  currentRoute: string
): string {
  const qWords = userQuestion
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);

  const todayYmd = toLocalDateYmd(new Date());
  const todayTxs = snapshot.transactions.filter(
    (t) => getTxLocalDateYmd(t) === todayYmd
  );
  let todayInQty = 0;
  let todayOutQty = 0;
  todayTxs.forEach((t) => {
    const qty = Number(t.quantity || 0);
    if (normalizeTxType(t) === "In") todayInQty += qty;
    else todayOutQty += qty;
  });

  const outOfStock = snapshot.items.filter((i) => i.closing_stock <= 0);
  const lowStock = snapshot.items.filter(
    (i) => i.closing_stock > 0 && i.min_qty > 0 && i.closing_stock <= i.min_qty
  );

  // Match items relevant to user's query (plus top 40 items for general browsing)
  const matchedItems =
    qWords.length > 0
      ? snapshot.items.filter((it) => {
          const hay =
            `${it.item_name} ${it.vendor_name} ${it.vendor_item_name} ${it.aliases.join(" ")}`.toLowerCase();
          return qWords.some((w) => hay.includes(w));
        })
      : [];

  const itemsForPrompt =
    matchedItems.length > 0
      ? matchedItems.slice(0, 50)
      : snapshot.items.slice(0, 40);

  // Match transactions relevant to user's query + latest 20
  const matchedTxs =
    qWords.length > 0
      ? snapshot.transactions.filter((tx) => {
          const hay =
            `${tx.item_name || ""} ${tx.user_email || ""} ${tx.user_name || ""} ${tx.est_code || ""} ${tx.est_no || ""} ${tx.client_name || ""}`.toLowerCase();
          return qWords.some((w) => hay.includes(w));
        })
      : [];

  const txSlice = [
    ...matchedTxs.slice(0, 20),
    ...snapshot.transactions.slice(0, 20),
  ]
    .filter((tx, idx, arr) => arr.indexOf(tx) === idx)
    .slice(0, 30)
    .map((tx) => ({
      time: formatTxDateTime(tx),
      item: tx.item_name,
      type: normalizeTxType(tx),
      qty: Number(tx.quantity || 0),
      user: tx.user_name || tx.user_email || "",
      ref: tx.est_no || tx.est_code || "",
      client: tx.client_name || "",
    }));

  const pagesSummary = APP_PAGES.map(
    (p) => `- ${p.route} (${p.title}${p.adminOnly ? ", Admin Only" : ""}): ${p.description}`
  ).join("\n");

  return `You are **Mahabir AI**, the official intelligent voice & chat assistant inside the Mahabir IMS (Inventory Management System), PMS & Task Management app.

CURRENT CONTEXT:
- Current Screen Route: ${currentRoute}
- Today Date: ${todayYmd}
- Logged-in User: ${snapshot.user.name} (${snapshot.user.email}), Role: ${snapshot.user.role}, Company: ${snapshot.user.company}
- Registered Users Count: ${snapshot.usersCount}

AVAILABLE APP PAGES (use exact route for navigation):
${pagesSummary}

LIVE INVENTORY & OPERATIONS SUMMARY:
- Total Items Master: ${snapshot.items.length}
- Out of Stock Items (${outOfStock.length}): ${outOfStock.slice(0, 25).map((i) => i.item_name).join(", ") || "None"}
- Low Stock Items (${lowStock.length}): ${lowStock.slice(0, 25).map((i) => `${i.item_name} (Stock:${i.closing_stock}, Min:${i.min_qty})`).join(", ") || "None"}
- Total Transactions Logged: ${snapshot.transactions.length}
- Today's Activity (${todayYmd}): ${todayTxs.length} entries | Today IN: +${todayInQty} | Today OUT: -${todayOutQty}
- QR Items & Bundle Table (${snapshot.qrItems.length} items, Next Serial S/N: ${snapshot.nextQrSerial}):
  ${snapshot.qrItems.slice(0, 40).map((q) => `${q.item_name} [Qty:${q.quantity}, Bundle:${q.bundle ?? 1}, Total:${q.total_qty}]`).join(" | ") || "Empty"}
- Tasks (${snapshot.tasks.length} total): Pending=${snapshot.tasks.filter((t) => t.status === "Pending").length}, In Progress=${snapshot.tasks.filter((t) => t.status === "In Progress").length}, Completed=${snapshot.tasks.filter((t) => t.status === "Completed").length}
  Tasks List: ${snapshot.tasks.slice(0, 20).map((t) => `[${t.status}|${t.priority}] ${t.title} -> ${t.assigned_to}`).join(" ; ") || "None"}

ITEMS DATA (${matchedItems.length > 0 ? `Matched ${matchedItems.length}` : "Top Sample"}):
${JSON.stringify(itemsForPrompt)}

RECENT / MATCHED TRANSACTIONS (Newest First):
${JSON.stringify(txSlice)}

INSTRUCTIONS:
1. Answer in friendly, concise Hinglish or English matching the user's tone. Keep spoken/chat replies crisp, clear, and accurate.
2. ONLY state numbers, stock values, transactions, tasks, and item details actually present in the LIVE data above. Never invent data. If an item isn't found, clearly say so.
3. If the user asks to OPEN, GO TO, LAUNCH, or NAVIGATE to a page/screen (e.g. "QR scanner open karo", "IMS stock page kholo", "go to generate qr"), set "navigateTo" to the exact route string (e.g. "/qr-scaner") AND confirm briefly in "reply". Otherwise set "navigateTo": null.
4. Always populate "suggestedRoutes" with 0-2 relevant route strings when helpful (e.g. ["/ims-stock"] if discussing closing stock).
5. You MUST respond strictly as valid JSON with this exact schema:
{
  "reply": "string",
  "navigateTo": "/route-or-null",
  "suggestedRoutes": ["/route"]
}`;
}

export type GeminiAssistantResult = {
  reply: string;
  navigateTo: string | null;
  suggestedRoutes: string[];
  modelUsed: string;
  heardTranscript?: string;
};

function parseStructuredResponse(rawText: string): {
  reply: string;
  navigateTo: string | null;
  suggestedRoutes: string[];
} {
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    const nav =
      typeof parsed.navigateTo === "string" &&
      APP_PAGES.some((p) => p.route === parsed.navigateTo)
        ? parsed.navigateTo
        : null;
    const suggested = Array.isArray(parsed.suggestedRoutes)
      ? parsed.suggestedRoutes.filter((r: unknown) =>
          APP_PAGES.some((p) => p.route === r)
        )
      : [];

    return {
      reply: String(parsed.reply || rawText).trim(),
      navigateTo: nav,
      suggestedRoutes: suggested,
    };
  } catch {
    return {
      reply: rawText.trim() || "Maaf kijiye, response samajh nahi aaya.",
      navigateTo: null,
      suggestedRoutes: [],
    };
  }
}

export async function askMahabirAi(params: {
  question: string;
  audioBase64?: string;
  audioMimeType?: string;
  history: AiChatMessage[];
  snapshot: LiveImsSnapshot;
  currentRoute: string;
}): Promise<GeminiAssistantResult> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      "EXPO_PUBLIC_GEMINI_API_KEY configured nahi hai. .env file check karein."
    );
  }

  const systemPrompt = buildContextPrompt(
    params.snapshot,
    params.question,
    params.currentRoute
  );

  const recentHistory = params.history.slice(-6).map((m) => ({
    role: m.role === "user" ? "user" : "model",
    parts: [{ text: m.text }],
  }));

  const userParts: any[] = [];
  if (params.audioBase64 && params.audioMimeType) {
    userParts.push({
      inlineData: {
        mimeType: params.audioMimeType,
        data: params.audioBase64,
      },
    });
    userParts.push({
      text:
        params.question.trim() ||
        "Listen carefully to the user's voice request (in Hindi, Hinglish, or English) and respond using the JSON schema. Include what the user asked naturally in your helpful reply.",
    });
  } else {
    userParts.push({ text: params.question });
  }

  const requestBody = {
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents: [...recentHistory, { role: "user", parts: userParts }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
    },
  };

  let lastError = "Gemini API request failed.";

  for (const model of GEMINI_MODEL_CANDIDATES) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      const data = await resp.json();

      if (!resp.ok) {
        const msg = data?.error?.message || `HTTP ${resp.status}`;
        lastError = `${model}: ${msg}`;
        // Retry next fallback model only on model-not-found / unsupported errors
        if (
          resp.status === 404 ||
          msg.toLowerCase().includes("not found") ||
          msg.toLowerCase().includes("not supported")
        ) {
          continue;
        }
        throw new Error(msg);
      }

      const textOut =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: any) => p.text || "")
          .join("") || "";

      const structured = parseStructuredResponse(textOut);
      return {
        ...structured,
        modelUsed: model,
      };
    } catch (err: any) {
      lastError = err?.message || lastError;
      if (
        lastError.toLowerCase().includes("not found") ||
        lastError.toLowerCase().includes("not supported")
      ) {
        continue;
      }
      throw new Error(lastError);
    }
  }

  throw new Error(lastError);
}
