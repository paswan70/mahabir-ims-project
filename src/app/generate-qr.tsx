import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useRouter } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { QrMatrix } from "../components/qr-matrix";
import { supabase } from "../services/supabase";
import {
  buildPrintableLabelsHtml,
  buildQrPayload,
  buildTsplLabelCommands,
  cleanTextForQR,
  computeTotalQty,
  connectQzAndFetchPrinters,
  formatSerial,
  isQzConnectedOnWeb,
  LABEL_SIZE_PRESETS,
  type LabelSizeKey,
  parseBulkImportText,
  type ParsedImportRow,
  printHtmlOnWeb,
  printTsplViaQz,
  type QrItemRecord,
  type QrLabelPreview,
} from "../utils/qr-printer";

const SERIAL_CACHE_KEY = "mahabir_qr_next_serial";
const QR_ITEMS_CACHE_KEY = "mahabir_qr_items_cache";

const SAMPLE_IMPORT_TEXT = [
  "Item Name\tQuantity\tBundle\tTotal Qty",
  "INDICATOR BUZER\t50\t\t",
  "GRIP COVER SET SUZUKI SINGLE COLOR\t50\t4\t200",
  "GRIP COVER SET HONDA MOTORCYCLE BS6\t50\t4\t200",
].join("\n");

const SUPABASE_SETUP_SQL = `-- 1. QR Items & Bundle Table (Exact Google Sheet / Excel Headers)
CREATE TABLE IF NOT EXISTS public.qr_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "Item Name" TEXT NOT NULL UNIQUE,
  "Quantity" NUMERIC NOT NULL DEFAULT 1,
  "Bundle" NUMERIC,
  "Total Qty" NUMERIC,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by TEXT DEFAULT ''
);

-- 2. Serial Counter Config Table (tracks S/N across devices)
CREATE TABLE IF NOT EXISTS public.qr_serial_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  next_serial INTEGER NOT NULL DEFAULT 101,
  last_printed_item TEXT DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by TEXT DEFAULT ''
);

INSERT INTO public.qr_serial_config (id, next_serial)
VALUES ('default', 101)
ON CONFLICT (id) DO NOTHING;

-- 3. Row Level Security Policies
ALTER TABLE public.qr_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.qr_items;
CREATE POLICY "Allow all for authenticated users" ON public.qr_items
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.qr_serial_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.qr_serial_config;
CREATE POLICY "Allow all for authenticated users" ON public.qr_serial_config
  FOR ALL TO authenticated USING (true) WITH CHECK (true);`;

type QzStatus = "connecting" | "connected" | "error" | "mobile_unsupported";

export default function GenerateQrScreen() {
  const router = useRouter();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const { width: windowWidth } = useWindowDimensions();
  const isMobile = windowWidth < 720;

  // User & loading state
  const [loading, setLoading] = useState(true);
  const [currentUserEmail, setCurrentUserEmail] = useState("Unknown");
  const [tableMissingWarning, setTableMissingWarning] = useState(false);

  // Supabase QR Items & Master Items
  const [qrItems, setQrItems] = useState<QrItemRecord[]>([]);
  const [usesSnakeCaseCols, setUsesSnakeCaseCols] = useState(false);
  const [masterItemNames, setMasterItemNames] = useState<string[]>([]);
  const [tableSearch, setTableSearch] = useState("");
  const [sortAsc, setSortAsc] = useState(true);

  // Selected Generator Inputs
  const [selectedItemName, setSelectedItemName] = useState("");
  const [qtyInput, setQtyInput] = useState("50");
  const [bundleInput, setBundleInput] = useState("");
  const [printCopiesInput, setPrintCopiesInput] = useState("5");
  const [nextSerial, setNextSerial] = useState<number>(101);
  const [serialInput, setSerialInput] = useState("101");

  // QZ Tray & Printer Settings
  const [qzStatus, setQzStatus] = useState<QzStatus>(
    Platform.OS === "web" ? "connecting" : "mobile_unsupported"
  );
  const [qzErrorMsg, setQzErrorMsg] = useState<string | null>(null);
  const [printers, setPrinters] = useState<string[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState("");
  const [showPrinterPicker, setShowPrinterPicker] = useState(false);
  const [labelSizeKey, setLabelSizeKey] = useState<LabelSizeKey>("85x55");
  const [showPrinterTuning, setShowPrinterTuning] = useState(false);
  const [tsplDensity, setTsplDensity] = useState("12");
  const [tsplSpeed, setTsplSpeed] = useState("3");
  const [tsplGapMm, setTsplGapMm] = useState("2");

  // Preview & Print State
  const [previewLabels, setPreviewLabels] = useState<QrLabelPreview[]>([]);
  const [printingDirect, setPrintingDirect] = useState(false);
  const [printingPdf, setPrintingPdf] = useState(false);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Item Picker Modal
  const [showItemPicker, setShowItemPicker] = useState(false);
  const [pickerTab, setPickerTab] = useState<"qr_items" | "master_items">("qr_items");
  const [pickerSearch, setPickerSearch] = useState("");

  // Add / Edit QR Item Modal
  const [showItemFormModal, setShowItemFormModal] = useState(false);
  const [editingQrItem, setEditingQrItem] = useState<QrItemRecord | null>(null);
  const [formItemName, setFormItemName] = useState("");
  const [formQty, setFormQty] = useState("50");
  const [formBundle, setFormBundle] = useState("");
  const [savingItemForm, setSavingItemForm] = useState(false);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<QrItemRecord | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);

  // Bulk Import Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importRawText, setImportRawText] = useState("");
  const [importingRows, setImportingRows] = useState(false);

  // Supabase SQL Setup Guide Modal
  const [showSqlGuideModal, setShowSqlGuideModal] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  // Computed Effective Total Qty
  const parsedQty = useMemo(() => {
    const n = parseFloat(qtyInput);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }, [qtyInput]);

  const parsedBundle = useMemo(() => {
    const n = parseFloat(bundleInput);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }, [bundleInput]);

  const computedTotalQty = useMemo(
    () => computeTotalQty(parsedQty, parsedBundle),
    [parsedQty, parsedBundle]
  );

  // Initialize QZ Tray on Web
  async function initQZTray() {
    if (Platform.OS !== "web") {
      setQzStatus("mobile_unsupported");
      return;
    }

    setQzStatus("connecting");
    setQzErrorMsg(null);
    try {
      const { printers: foundPrinters, recommendedPrinter } =
        await connectQzAndFetchPrinters();
      setPrinters(foundPrinters);
      if (recommendedPrinter) {
        setSelectedPrinter((prev) =>
          prev && foundPrinters.includes(prev) ? prev : recommendedPrinter
        );
      }
      setQzStatus("connected");
    } catch (err: any) {
      setQzStatus("error");
      setQzErrorMsg(
        err?.message || "QZ Tray desktop app PC par running nahi hai."
      );
    }
  }

  useEffect(() => {
    if (Platform.OS !== "web") return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { printers: foundPrinters, recommendedPrinter } =
          await connectQzAndFetchPrinters();
        if (!active) return;
        setPrinters(foundPrinters);
        if (recommendedPrinter) {
          setSelectedPrinter((prev) =>
            prev && foundPrinters.includes(prev) ? prev : recommendedPrinter
          );
        }
        setQzStatus("connected");
      } catch (err: any) {
        if (!active) return;
        setQzStatus("error");
        setQzErrorMsg(
          err?.message || "QZ Tray desktop app PC par running nahi hai."
        );
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  // Load Supabase QR Items, Master Items & Serial Config
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace("/");
        return;
      }

      if (user.email) setCurrentUserEmail(user.email);

      // 1. Load qr_items (supports both "Item Name" sheet headers & snake_case)
      let loadedQrItems: QrItemRecord[] | null = null;
      try {
        const { data, error } = await supabase
          .from("qr_items")
          .select("*");

        if (!error && Array.isArray(data)) {
          setTableMissingWarning(false);
          if (data.length > 0) {
            const firstRow = data[0] as Record<string, unknown>;
            const hasSheetCols = "Item Name" in firstRow;
            setUsesSnakeCaseCols(!hasSheetCols && "item_name" in firstRow);
          }
          loadedQrItems = data
            .map((row: any) => {
              const rawName = row["Item Name"] ?? row.item_name ?? "";
              const rawQty = row["Quantity"] ?? row.quantity ?? 1;
              const rawBundle = row["Bundle"] ?? row.bundle;
              const rawTotal = row["Total Qty"] ?? row.total_qty;
              const bNum = Number(rawBundle);
              const tNum = Number(rawTotal);

              return {
                id: String(row.id),
                item_name: String(rawName).trim(),
                quantity: Number(rawQty) || 1,
                bundle:
                  rawBundle !== null &&
                  rawBundle !== undefined &&
                  Number.isFinite(bNum) &&
                  bNum > 0
                    ? bNum
                    : null,
                total_qty:
                  rawTotal !== null &&
                  rawTotal !== undefined &&
                  Number.isFinite(tNum) &&
                  tNum > 0
                    ? tNum
                    : null,
                created_at: row.created_at ?? null,
                updated_at: row.updated_at ?? null,
                updated_by: row.updated_by ?? null,
              };
            })
            .filter((r) => r.item_name.length > 0)
            .sort((a, b) => a.item_name.localeCompare(b.item_name));
          try {
            localStorage.setItem(QR_ITEMS_CACHE_KEY, JSON.stringify(loadedQrItems));
          } catch {}
        } else if (error) {
          const code = (error as any).code || "";
          const msg = (error.message || "").toLowerCase();
          if (
            code === "42P01" ||
            code === "PGRST205" ||
            msg.includes("does not exist") ||
            msg.includes("could not find the table")
          ) {
            setTableMissingWarning(true);
          }
        }
      } catch (e) {
        console.warn("qr_items load warning:", e);
      }

      if (loadedQrItems === null) {
        try {
          const cached = localStorage.getItem(QR_ITEMS_CACHE_KEY);
          if (cached) loadedQrItems = JSON.parse(cached);
        } catch {}
      }
      setQrItems(loadedQrItems || []);

      // 2. Load master items for fallback selection
      try {
        const { data: masterData } = await supabase
          .from("items")
          .select("item_name")
          .order("item_name", { ascending: true });
        if (Array.isArray(masterData)) {
          setMasterItemNames(
            masterData
              .map((m: any) => String(m.item_name || "").trim())
              .filter(Boolean)
          );
        }
      } catch {}

      // 3. Load next_serial from qr_serial_config
      let resolvedSerial = 101;
      try {
        const stored = localStorage.getItem(SERIAL_CACHE_KEY);
        if (stored && Number(stored) > 0) resolvedSerial = Number(stored);
      } catch {}

      try {
        const { data: serialData, error: serialErr } = await supabase
          .from("qr_serial_config")
          .select("next_serial")
          .eq("id", "default")
          .maybeSingle();

        if (!serialErr && serialData?.next_serial) {
          resolvedSerial = Number(serialData.next_serial);
          try {
            localStorage.setItem(SERIAL_CACHE_KEY, String(resolvedSerial));
          } catch {}
        }
      } catch {}

      setNextSerial(resolvedSerial);
      setSerialInput(String(resolvedSerial));
    } catch (err) {
      console.error("Generate QR load error:", err);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  // Persist next serial to Supabase & localStorage
  const persistNextSerial = useCallback(
    async (newSerial: number, printedItemName: string) => {
      setNextSerial(newSerial);
      setSerialInput(String(newSerial));
      try {
        localStorage.setItem(SERIAL_CACHE_KEY, String(newSerial));
      } catch {}

      try {
        await supabase.from("qr_serial_config").upsert({
          id: "default",
          next_serial: newSerial,
          last_printed_item: printedItemName,
          updated_at: new Date().toISOString(),
          updated_by: currentUserEmail,
        });
      } catch (e) {
        console.warn("Serial config update fallback:", e);
      }
    },
    [currentUserEmail]
  );

  // Select item from table or picker and auto-fill qty & bundle
  const handleSelectQrItem = (item: QrItemRecord, scrollToTop = false) => {
    setSelectedItemName(item.item_name);
    setQtyInput(String(item.quantity || 1));
    setBundleInput(item.bundle && item.bundle > 0 ? String(item.bundle) : "");
    showToast(`Loaded "${item.item_name}"`);
    if (scrollToTop) {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  };

  // Build label batch for preview / print
  const buildLabelBatch = (): QrLabelPreview[] | null => {
    const cleanName = cleanTextForQR(selectedItemName);
    if (!cleanName) {
      notify("Select Item", "Kripya pehle Item select ya enter karein.");
      return null;
    }

    const copies = parseInt(printCopiesInput, 10);
    if (!Number.isFinite(copies) || copies <= 0) {
      notify("Invalid Copies", "Print Quantity kam se kam 1 honi chahiye.");
      return null;
    }
    if (copies > 500) {
      notify("Limit", "Ek baar me max 500 labels print kar sakte hain.");
      return null;
    }

    const startSerial = Math.max(
      1,
      parseInt(serialInput, 10) || nextSerial || 101
    );

    const labels: QrLabelPreview[] = [];
    for (let i = 0; i < copies; i++) {
      const currentSerial = startSerial + i;
      const serialFormatted = formatSerial(currentSerial);
      const qrPayload = buildQrPayload(
        cleanName,
        computedTotalQty,
        serialFormatted
      );
      labels.push({
        id: `${currentSerial}-${i}`,
        serialNumber: currentSerial,
        serialFormatted,
        itemName: cleanName,
        qtyPerUnit: parsedQty,
        bundle: parsedBundle,
        totalQty: computedTotalQty,
        qrPayload,
      });
    }
    return labels;
  };

  // 1. Preview Only
  const handlePreviewOnly = () => {
    const batch = buildLabelBatch();
    if (!batch) return;
    setPreviewLabels(batch);
    showToast(`${batch.length} QR label preview taiyar hai!`);
  };

  // 2. Generate & Direct Print via QZ Tray (TSC DA310)
  const handleGenerateAndDirectPrint = async () => {
    const batch = buildLabelBatch();
    if (!batch) return;

    setPreviewLabels(batch);

    if (Platform.OS !== "web") {
      notify(
        "Preview Ready",
        "Direct QZ Tray printing PC Web Browser par chalti hai. Preview generate ho gaya hai!"
      );
      return;
    }

    if (!selectedPrinter || !isQzConnectedOnWeb()) {
      showToast("Preview generated! (QZ Tray / Printer connected nahi hai)");
      return;
    }

    setPrintingDirect(true);
    try {
      const tsplCommands = buildTsplLabelCommands(batch, {
        sizeKey: labelSizeKey,
        density: parseInt(tsplDensity, 10) || 12,
        speed: parseInt(tsplSpeed, 10) || 3,
        gapMm: parseFloat(tsplGapMm) || 2,
      });

      await printTsplViaQz(selectedPrinter, tsplCommands);

      const lastPrintedSerial = batch[batch.length - 1].serialNumber;
      const updatedNext = lastPrintedSerial + 1;
      await persistNextSerial(updatedNext, batch[0].itemName);

      showToast(
        `✅ ${batch.length} labels printed on ${selectedPrinter}! Next S/N: ${formatSerial(updatedNext)}`
      );
    } catch (err: any) {
      console.error("Direct print error:", err);
      notify("Print Failed", err?.message || "TSC printer par print nahi ho saka.");
    } finally {
      setPrintingDirect(false);
    }
  };

  // 3. Generate QR PDF / Browser Print
  const handleGenerateQrPdf = async () => {
    const batch = buildLabelBatch();
    if (!batch) return;

    setPreviewLabels(batch);

    if (Platform.OS !== "web") {
      notify(
        "Web PDF Print",
        "PDF print window Web browser par open hota hai. Mobile par aap Preview labels ko scan/check kar sakte hain."
      );
      return;
    }

    setPrintingPdf(true);
    try {
      const preset = LABEL_SIZE_PRESETS[labelSizeKey];
      const html = await buildPrintableLabelsHtml(
        batch,
        preset.widthMm,
        preset.heightMm
      );
      const launched = printHtmlOnWeb(html);
      if (launched) {
        const lastPrintedSerial = batch[batch.length - 1].serialNumber;
        await persistNextSerial(lastPrintedSerial + 1, batch[0].itemName);
        showToast(`PDF Print ready for ${batch.length} label(s)!`);
      } else {
        notify("Print Error", "Browser print window open nahi ho saki.");
      }
    } catch (err: any) {
      notify("PDF Error", err?.message || "QR PDF generate karne me error aaya.");
    } finally {
      setPrintingPdf(false);
    }
  };

  // Save (Add or Edit) QR Table Row
  const openAddItemModal = () => {
    setEditingQrItem(null);
    setFormItemName("");
    setFormQty("50");
    setFormBundle("");
    setShowItemFormModal(true);
  };

  const openEditItemModal = (item: QrItemRecord) => {
    setEditingQrItem(item);
    setFormItemName(item.item_name);
    setFormQty(String(item.quantity || 1));
    setFormBundle(item.bundle && item.bundle > 0 ? String(item.bundle) : "");
    setShowItemFormModal(true);
  };

  const buildDbPayload = (
    row: {
      item_name: string;
      quantity: number;
      bundle: number | null;
      total_qty: number | null;
    },
    nowIso: string
  ): Record<string, unknown> =>
    usesSnakeCaseCols
      ? {
          item_name: row.item_name,
          quantity: row.quantity,
          bundle: row.bundle,
          total_qty: row.total_qty,
          updated_at: nowIso,
          updated_by: currentUserEmail,
        }
      : {
          "Item Name": row.item_name,
          Quantity: row.quantity,
          Bundle: row.bundle,
          "Total Qty": row.total_qty,
          updated_at: nowIso,
          updated_by: currentUserEmail,
        };

  const conflictCol = usesSnakeCaseCols ? "item_name" : "Item Name";

  const handleSaveQrItem = async () => {
    const cleanName = cleanTextForQR(formItemName);
    if (!cleanName) {
      notify("Required", "Item Name enter karein.");
      return;
    }

    const q = parseFloat(formQty);
    if (!Number.isFinite(q) || q <= 0) {
      notify("Required", "Valid Quantity enter karein.");
      return;
    }

    const b = formBundle.trim() ? parseFloat(formBundle) : NaN;
    const bundleVal = Number.isFinite(b) && b > 0 ? b : null;
    const totalVal = bundleVal ? computeTotalQty(q, bundleVal) : null;

    setSavingItemForm(true);
    const nowIso = new Date().toISOString();
    const dbRow = buildDbPayload(
      { item_name: cleanName, quantity: q, bundle: bundleVal, total_qty: totalVal },
      nowIso
    );

    try {
      if (editingQrItem) {
        const { error } = await supabase
          .from("qr_items")
          .update(dbRow)
          .eq("id", editingQrItem.id);

        if (error) throw error;

        setQrItems((prev) =>
          prev.map((row) =>
            row.id === editingQrItem.id
              ? {
                  ...row,
                  item_name: cleanName,
                  quantity: q,
                  bundle: bundleVal,
                  total_qty: totalVal,
                  updated_at: nowIso,
                }
              : row
          )
        );
        showToast(`Updated "${cleanName}"`);
      } else {
        const { data, error } = await supabase
          .from("qr_items")
          .upsert(dbRow, { onConflict: conflictCol })
          .select()
          .single();

        if (error) throw error;

        const savedRow: QrItemRecord = {
          id: String(data?.id || `qr-${Date.now()}`),
          item_name: cleanName,
          quantity: q,
          bundle: bundleVal,
          total_qty: totalVal,
          updated_at: nowIso,
        };

        setQrItems((prev) => {
          const exists = prev.some(
            (r) => r.item_name.toLowerCase() === cleanName.toLowerCase()
          );
          if (exists) {
            return prev.map((r) =>
              r.item_name.toLowerCase() === cleanName.toLowerCase() ? savedRow : r
            );
          }
          return [...prev, savedRow].sort((a, bRow) =>
            a.item_name.localeCompare(bRow.item_name)
          );
        });
        showToast(`Saved "${cleanName}"`);
      }
      setShowItemFormModal(false);
    } catch (err: any) {
      notify(
        "Save Error",
        err?.message ||
          "Supabase qr_items table me save nahi hua. Pehle Setup SQL run karein."
      );
    } finally {
      setSavingItemForm(false);
    }
  };

  // Delete QR Table Row
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingItem(true);
    try {
      const { error } = await supabase
        .from("qr_items")
        .delete()
        .eq("id", deleteTarget.id);
      if (error) throw error;

      setQrItems((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      showToast(`Deleted "${deleteTarget.item_name}"`);
      setDeleteTarget(null);
    } catch (err: any) {
      notify("Delete Error", err?.message || "Item delete nahi ho saka.");
    } finally {
      setDeletingItem(false);
    }
  };

  // Bulk Import Preview & Save
  const parsedImportPreview = useMemo<{
    rows: ParsedImportRow[];
    skipped: number;
  }>(() => parseBulkImportText(importRawText), [importRawText]);

  const handleBulkImportSubmit = async () => {
    if (parsedImportPreview.rows.length === 0) {
      notify("No Data", "Kripya valid rows paste karein (Item Name | Quantity | Bundle | Total Qty).");
      return;
    }

    setImportingRows(true);
    const nowIso = new Date().toISOString();

    try {
      // Deduplicate by item_name (latest wins) so Postgres upsert never errors on duplicate keys in same batch
      const dedupMap = new Map<string, ParsedImportRow>();
      parsedImportPreview.rows.forEach((r) => {
        dedupMap.set(r.item_name.toUpperCase(), r);
      });

      const payload = Array.from(dedupMap.values()).map((r) =>
        buildDbPayload(r, nowIso)
      );

      const { error } = await supabase
        .from("qr_items")
        .upsert(payload, { onConflict: conflictCol });

      if (error) throw error;

      await loadData();
      setShowImportModal(false);
      setImportRawText("");
      showToast(`✅ ${payload.length} items imported to Supabase!`);
    } catch (err: any) {
      notify(
        "Import Error",
        err?.message ||
          "Import fail hua. Pehle 'Setup SQL' button se Supabase table create karein."
      );
    } finally {
      setImportingRows(false);
    }
  };

  // Export QR Items Table to CSV
  const handleExportTableCsv = async () => {
    if (qrItems.length === 0) {
      notify("Empty Table", "Export karne ke liye koi items nahi hain.");
      return;
    }
    const headers = ['"Item Name"', '"Quantity"', '"Bundle"', '"Total Qty"'];
    const lines = qrItems.map((r) => {
      const escaped = `"${r.item_name.replace(/"/g, '""')}"`;
      const bStr = r.bundle && r.bundle > 0 ? String(r.bundle) : "";
      const tStr = r.total_qty && r.total_qty > 0 ? String(r.total_qty) : "";
      return [escaped, r.quantity, bStr, tStr].join(",");
    });
    const csv = [headers.join(","), ...lines].join("\n");

    if (Platform.OS === "web" && typeof document !== "undefined") {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `qr_items_${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("CSV exported!");
    } else {
      await Clipboard.setStringAsync(csv);
      showToast("CSV copied to clipboard!");
    }
  };

  // Filtered & Sorted Table Rows
  const filteredTableItems = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const list = q
      ? qrItems.filter((item) => item.item_name.toLowerCase().includes(q))
      : [...qrItems];

    list.sort((a, b) =>
      sortAsc
        ? a.item_name.localeCompare(b.item_name)
        : b.item_name.localeCompare(a.item_name)
    );
    return list;
  }, [qrItems, tableSearch, sortAsc]);

  // Filtered Picker Options
  const filteredPickerItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (pickerTab === "qr_items") {
      return q
        ? qrItems.filter((i) => i.item_name.toLowerCase().includes(q))
        : qrItems;
    }
    return q
      ? masterItemNames.filter((n) => n.toLowerCase().includes(q))
      : masterItemNames;
  }, [pickerTab, pickerSearch, qrItems, masterItemNames]);

  const maxPreviewCards = Platform.OS === "web" ? previewLabels.length : 16;
  const visiblePreviewLabels = previewLabels.slice(0, maxPreviewCards);

  if (loading && qrItems.length === 0) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color="#7A0C2E" />
        <Text style={styles.loadingText}>Loading Generate QR...</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* TOP HEADER */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.replace("/dashboard" as any)}
            activeOpacity={0.8}
          >
            <FontAwesome5
              name="arrow-left"
              size={12}
              color="#7A0C2E"
              style={{ marginRight: 6 }}
            />
            <Text style={styles.backBtnText}>Dashboard</Text>
          </TouchableOpacity>

          <View style={{ flexShrink: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Generate &amp; Print QR
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              TSC DA310 via QZ Tray • Scan Ready
            </Text>
          </View>
        </View>

        <View style={styles.headerRight}>
          {/* QZ Tray Status Pill */}
          {Platform.OS === "web" ? (
            <TouchableOpacity
              style={[
                styles.qzBadge,
                qzStatus === "connected"
                  ? styles.qzBadgeOk
                  : qzStatus === "connecting"
                    ? styles.qzBadgeWarn
                    : styles.qzBadgeErr,
              ]}
              onPress={initQZTray}
              activeOpacity={0.8}
            >
              <FontAwesome5
                name={
                  qzStatus === "connected"
                    ? "check-circle"
                    : qzStatus === "connecting"
                      ? "spinner"
                      : "times-circle"
                }
                size={11}
                color={
                  qzStatus === "connected"
                    ? "#065F46"
                    : qzStatus === "connecting"
                      ? "#92400E"
                      : "#991B1B"
                }
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.qzBadgeText,
                  {
                    color:
                      qzStatus === "connected"
                        ? "#065F46"
                        : qzStatus === "connecting"
                          ? "#92400E"
                          : "#991B1B",
                  },
                ]}
              >
                {qzStatus === "connected"
                  ? "QZ Connected"
                  : qzStatus === "connecting"
                    ? "Connecting QZ..."
                    : "QZ Not Running (Retry)"}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={[styles.qzBadge, styles.qzBadgeInfo]}>
              <FontAwesome5
                name="desktop"
                size={11}
                color="#1E40AF"
                style={{ marginRight: 5 }}
              />
              <Text style={[styles.qzBadgeText, { color: "#1E40AF" }]}>
                PC Web for QZ
              </Text>
            </View>
          )}

          {/* Quick jump to QR Scanner */}
          <TouchableOpacity
            style={styles.scannerJumpBtn}
            onPress={() => router.push("/qr-scaner" as any)}
            activeOpacity={0.85}
          >
            <FontAwesome5
              name="camera"
              size={11}
              color="#FFFFFF"
              style={{ marginRight: 5 }}
            />
            <Text style={styles.scannerJumpBtnText}>Scan In/Out</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* TOAST BANNER */}
      {toastMessage ? (
        <View style={styles.toastBanner}>
          <Text style={styles.toastText}>{toastMessage}</Text>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.container}>
          {/* SETUP WARNING IF TABLE DOES NOT EXIST YET */}
          {tableMissingWarning ? (
            <View style={styles.setupBanner}>
              <View style={{ flex: 1 }}>
                <Text style={styles.setupBannerTitle}>
                  Supabase &quot;qr_items&quot; Table Setup Required
                </Text>
                <Text style={styles.setupBannerDesc}>
                  Apne Supabase SQL Editor me table create karein, phir Excel/CSV data import karein.
                </Text>
              </View>
              <TouchableOpacity
                style={styles.setupBannerBtn}
                onPress={() => setShowSqlGuideModal(true)}
              >
                <FontAwesome5
                  name="database"
                  size={12}
                  color="#FFFFFF"
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.setupBannerBtnText}>Setup SQL</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* QZ ERROR HINT */}
          {Platform.OS === "web" && qzStatus === "error" && qzErrorMsg ? (
            <View style={styles.qzHintBar}>
              <FontAwesome5
                name="info-circle"
                size={12}
                color="#B45309"
                style={{ marginRight: 8 }}
              />
              <Text style={styles.qzHintText}>
                {qzErrorMsg} — PC par QZ Tray app start karke &quot;Retry&quot; par click karein, ya PDF Print use karein.
              </Text>
            </View>
          ) : null}

          {/* CARD 1: GENERATOR & PRINTER CONTROLS */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.cardTitleRow}>
                <View style={styles.cardIconBox}>
                  <FontAwesome5 name="qrcode" size={18} color="#7A0C2E" />
                </View>
                <View>
                  <Text style={styles.cardTitle}>
                    Generate &amp; Direct Print QR Labels
                  </Text>
                  <Text style={styles.cardSub}>
                    Format: Item: Name | Qty: Total | S/N: Serial (IMS In/Out Compatible)
                  </Text>
                </View>
              </View>

              <View style={styles.serialPill}>
                <Text style={styles.serialPillText}>
                  Next S/N: {formatSerial(parseInt(serialInput, 10) || nextSerial)}
                </Text>
              </View>
            </View>

            <View style={styles.cardBody}>
              {/* Item Selector */}
              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>Select Item (or Type Custom Name)</Text>
                  <TouchableOpacity
                    onPress={() => {
                      setPickerTab("qr_items");
                      setPickerSearch("");
                      setShowItemPicker(true);
                    }}
                  >
                    <Text style={styles.linkText}>
                      Browse {qrItems.length} QR Items ▾
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.itemInputRow, isMobile && { flexDirection: "column" }]}>
                  <TouchableOpacity
                    style={styles.pickerTriggerBtn}
                    onPress={() => {
                      setPickerTab("qr_items");
                      setPickerSearch("");
                      setShowItemPicker(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <FontAwesome5
                      name="search"
                      size={12}
                      color="#7A0C2E"
                      style={{ marginRight: 8 }}
                    />
                    <Text
                      style={[
                        styles.pickerTriggerText,
                        !selectedItemName && { color: "#9CA3AF" },
                      ]}
                      numberOfLines={1}
                    >
                      {selectedItemName || "-- Search & Select Item --"}
                    </Text>
                    <FontAwesome5 name="chevron-down" size={11} color="#6B7280" />
                  </TouchableOpacity>

                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder="Or type exact Item Name..."
                    placeholderTextColor="#9CA3AF"
                    value={selectedItemName}
                    onChangeText={setSelectedItemName}
                  />
                </View>
              </View>

              {/* Qty, Bundle, Total Qty, Copies, Start S/N */}
              <View style={styles.gridRow}>
                <View style={styles.gridCell}>
                  <Text style={styles.label}>Quantity</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={qtyInput}
                    onChangeText={setQtyInput}
                    placeholder="50"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View style={styles.gridCell}>
                  <Text style={styles.label}>Bundle (Blank = 1)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={bundleInput}
                    onChangeText={setBundleInput}
                    placeholder="1 (optional)"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View style={styles.gridCell}>
                  <Text style={styles.label}>Total Qty (QR Value)</Text>
                  <View style={styles.totalReadoutBox}>
                    <Text style={styles.totalReadoutValue}>
                      {computedTotalQty}
                    </Text>
                    <Text style={styles.totalReadoutFormula}>
                      {parsedQty} × {parsedBundle}
                    </Text>
                  </View>
                </View>

                <View style={styles.gridCell}>
                  <Text style={styles.label}>Print Copies</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={printCopiesInput}
                    onChangeText={setPrintCopiesInput}
                    placeholder="5"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View style={styles.gridCell}>
                  <Text style={styles.label}>Start Serial (S/N)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={serialInput}
                    onChangeText={setSerialInput}
                    placeholder="101"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
              </View>

              {/* Printer Selection & Label Size */}
              <View style={styles.printerConfigRow}>
                <View style={{ flex: 1, minWidth: 220 }}>
                  <View style={styles.labelRow}>
                    <Text style={styles.label}>Select TSC DA310 Printer</Text>
                    {Platform.OS === "web" ? (
                      <TouchableOpacity onPress={initQZTray}>
                        <Text style={styles.linkText}>
                          <FontAwesome5 name="redo" size={10} /> Refresh Printers
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    style={styles.pickerTriggerBtn}
                    onPress={() => {
                      if (Platform.OS !== "web") {
                        notify(
                          "PC Web Required",
                          "QZ Tray printer selection PC Web Browser par available hai."
                        );
                        return;
                      }
                      if (printers.length === 0) initQZTray();
                      else setShowPrinterPicker(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <FontAwesome5
                      name="print"
                      size={12}
                      color="#4B5563"
                      style={{ marginRight: 8 }}
                    />
                    <Text style={styles.pickerTriggerText} numberOfLines={1}>
                      {selectedPrinter ||
                        (Platform.OS === "web"
                          ? qzStatus === "connecting"
                            ? "Searching Printers..."
                            : "Start QZ Tray / Refresh Printers"
                          : "Available on PC Web")}
                    </Text>
                    <FontAwesome5 name="chevron-down" size={11} color="#6B7280" />
                  </TouchableOpacity>
                </View>

                <View style={{ flex: 1, minWidth: 220 }}>
                  <View style={styles.labelRow}>
                    <Text style={styles.label}>Label Size</Text>
                    <TouchableOpacity
                      onPress={() => setShowPrinterTuning((prev) => !prev)}
                    >
                      <Text style={styles.linkText}>
                        {showPrinterTuning ? "Hide Tuning ▲" : "TSPL Tuning ▼"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.presetChipsRow}>
                    {(Object.keys(LABEL_SIZE_PRESETS) as LabelSizeKey[]).map(
                      (key) => {
                        const active = labelSizeKey === key;
                        return (
                          <TouchableOpacity
                            key={key}
                            style={[
                              styles.presetChip,
                              active && styles.presetChipActive,
                            ]}
                            onPress={() => setLabelSizeKey(key)}
                          >
                            <Text
                              style={[
                                styles.presetChipText,
                                active && styles.presetChipTextActive,
                              ]}
                            >
                              {LABEL_SIZE_PRESETS[key].widthMm}×
                              {LABEL_SIZE_PRESETS[key].heightMm}mm
                            </Text>
                          </TouchableOpacity>
                        );
                      }
                    )}
                  </View>
                </View>
              </View>

              {/* Optional TSPL Fine-Tuning */}
              {showPrinterTuning ? (
                <View style={styles.tuningBox}>
                  <View style={styles.gridCell}>
                    <Text style={styles.label}>TSPL Density (1-15)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={tsplDensity}
                      onChangeText={setTsplDensity}
                    />
                  </View>
                  <View style={styles.gridCell}>
                    <Text style={styles.label}>Speed (1-6)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={tsplSpeed}
                      onChangeText={setTsplSpeed}
                    />
                  </View>
                  <View style={styles.gridCell}>
                    <Text style={styles.label}>Gap (mm)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={tsplGapMm}
                      onChangeText={setTsplGapMm}
                    />
                  </View>
                </View>
              ) : null}

              {/* Live QR Payload Preview Strip */}
              {selectedItemName.trim() ? (
                <View style={styles.payloadStrip}>
                  <FontAwesome5
                    name="barcode"
                    size={12}
                    color="#7A0C2E"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.payloadStripText} numberOfLines={1}>
                    QR Encode:{" "}
                    {buildQrPayload(
                      selectedItemName,
                      computedTotalQty,
                      formatSerial(parseInt(serialInput, 10) || nextSerial)
                    )}
                  </Text>
                </View>
              ) : null}

              {/* Action Buttons */}
              <View style={styles.actionBtnRow}>
                <TouchableOpacity
                  style={styles.primaryPrintBtn}
                  onPress={handleGenerateAndDirectPrint}
                  disabled={printingDirect}
                  activeOpacity={0.85}
                >
                  {printingDirect ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <FontAwesome5
                        name="print"
                        size={13}
                        color="#FFFFFF"
                        style={{ marginRight: 8 }}
                      />
                      <Text style={styles.primaryPrintBtnText}>
                        Generate &amp; Direct Print
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.pdfPrintBtn}
                  onPress={handleGenerateQrPdf}
                  disabled={printingPdf}
                  activeOpacity={0.85}
                >
                  {printingPdf ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <FontAwesome5
                        name="file-pdf"
                        size={13}
                        color="#FFFFFF"
                        style={{ marginRight: 8 }}
                      />
                      <Text style={styles.pdfPrintBtnText}>
                        Generate QR PDF
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.previewOnlyBtn}
                  onPress={handlePreviewOnly}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="eye"
                    size={13}
                    color="#374151"
                    style={{ marginRight: 7 }}
                  />
                  <Text style={styles.previewOnlyBtnText}>Preview Only</Text>
                </TouchableOpacity>

                {previewLabels.length > 0 ? (
                  <TouchableOpacity
                    style={styles.clearBtn}
                    onPress={() => setPreviewLabels([])}
                    activeOpacity={0.85}
                  >
                    <FontAwesome5
                      name="trash-alt"
                      size={12}
                      color="#7A0C2E"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.clearBtnText}>Clear</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          </View>

          {/* CARD 2: QR PRINT LAYOUT PREVIEW */}
          {previewLabels.length > 0 ? (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.cardTitleRow}>
                  <FontAwesome5
                    name="tags"
                    size={16}
                    color="#7A0C2E"
                    style={{ marginRight: 10 }}
                  />
                  <View>
                    <Text style={styles.cardTitle}>QR Print Layout Preview</Text>
                    <Text style={styles.cardSub}>
                      Tap &quot;Copy QR&quot; to test directly on the Scan In/Out page
                    </Text>
                  </View>
                </View>

                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>
                    {previewLabels.length} Labels Ready
                  </Text>
                </View>
              </View>

              <View style={styles.previewGridBg}>
                <View style={styles.previewGrid}>
                  {visiblePreviewLabels.map((lbl) => (
                    <View key={lbl.id} style={styles.labelCard}>
                      <Text style={styles.labelCardTitle} numberOfLines={2}>
                        {lbl.itemName}
                      </Text>

                      <View style={styles.labelQrBox}>
                        <QrMatrix value={lbl.qrPayload} size={102} />
                      </View>

                      <Text style={styles.labelCardMeta}>
                        Total Qty: {lbl.totalQty} | S/N: {lbl.serialFormatted}
                      </Text>

                      <TouchableOpacity
                        style={styles.copyPayloadBtn}
                        onPress={async () => {
                          await Clipboard.setStringAsync(lbl.qrPayload);
                          showToast(`Copied: ${lbl.qrPayload}`);
                        }}
                      >
                        <FontAwesome5
                          name="copy"
                          size={10}
                          color="#7A0C2E"
                          style={{ marginRight: 4 }}
                        />
                        <Text style={styles.copyPayloadText}>Copy QR</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>

                {previewLabels.length > visiblePreviewLabels.length ? (
                  <Text style={styles.previewTruncNote}>
                    Showing {visiblePreviewLabels.length} of{" "}
                    {previewLabels.length} labels in mobile preview (all{" "}
                    {previewLabels.length} labels will print).
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* CARD 3: QR ITEMS & BUNDLE MASTER TABLE */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.cardTitleRow}>
                <View style={styles.cardIconBox}>
                  <FontAwesome5 name="table" size={16} color="#7A0C2E" />
                </View>
                <View>
                  <Text style={styles.cardTitle}>
                    QR Items &amp; Bundle Table ({filteredTableItems.length})
                  </Text>
                  <Text style={styles.cardSub}>
                    Kisi bhi row par click karein QR Generator me auto-fill karne ke liye
                  </Text>
                </View>
              </View>

              <View style={styles.tableTopBtns}>
                <TouchableOpacity
                  style={styles.toolBtn}
                  onPress={() => setShowSqlGuideModal(true)}
                >
                  <FontAwesome5
                    name="database"
                    size={11}
                    color="#7A0C2E"
                    style={{ marginRight: 5 }}
                  />
                  <Text style={[styles.toolBtnText, { color: "#7A0C2E" }]}>
                    Setup SQL
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.toolBtn}
                  onPress={() => {
                    setImportRawText("");
                    setShowImportModal(true);
                  }}
                >
                  <FontAwesome5
                    name="file-import"
                    size={11}
                    color="#15803D"
                    style={{ marginRight: 5 }}
                  />
                  <Text style={[styles.toolBtnText, { color: "#15803D" }]}>
                    Import Excel/CSV
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.toolBtn}
                  onPress={handleExportTableCsv}
                >
                  <FontAwesome5
                    name="file-csv"
                    size={11}
                    color="#374151"
                    style={{ marginRight: 5 }}
                  />
                  <Text style={styles.toolBtnText}>CSV</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.addRowBtn}
                  onPress={openAddItemModal}
                >
                  <FontAwesome5
                    name="plus"
                    size={11}
                    color="#FFFFFF"
                    style={{ marginRight: 5 }}
                  />
                  <Text style={styles.addRowBtnText}>Add Item</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Search & Refresh Bar */}
            <View style={styles.tableToolbar}>
              <View style={styles.searchBox}>
                <FontAwesome5
                  name="search"
                  size={12}
                  color="#9CA3AF"
                  style={{ marginRight: 8 }}
                />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search QR items table..."
                  placeholderTextColor="#9CA3AF"
                  value={tableSearch}
                  onChangeText={setTableSearch}
                />
                {tableSearch ? (
                  <TouchableOpacity onPress={() => setTableSearch("")}>
                    <FontAwesome5 name="times-circle" size={13} color="#9CA3AF" />
                  </TouchableOpacity>
                ) : null}
              </View>

              <TouchableOpacity
                style={styles.toolBtn}
                onPress={loadData}
                activeOpacity={0.8}
              >
                <FontAwesome5
                  name="sync-alt"
                  size={11}
                  color="#374151"
                  style={{ marginRight: 5 }}
                />
                <Text style={styles.toolBtnText}>Refresh</Text>
              </TouchableOpacity>
            </View>

            {/* Data Table */}
            {filteredTableItems.length === 0 ? (
              <View style={styles.emptyTableBox}>
                <FontAwesome5 name="box-open" size={28} color="#D1D5DB" />
                <Text style={styles.emptyTableTitle}>
                  {qrItems.length === 0
                    ? "Abhi koi QR items nahi hain"
                    : "Koi matching item nahi mila"}
                </Text>
                <Text style={styles.emptyTableSub}>
                  {qrItems.length === 0
                    ? "Apna Excel/Google Sheet data 'Import Excel/CSV' se paste karein ya '+ Add Item' se add karein."
                    : "Search filter clear karke dobara check karein."}
                </Text>
                {qrItems.length === 0 ? (
                  <TouchableOpacity
                    style={[styles.addRowBtn, { marginTop: 12 }]}
                    onPress={() => {
                      setImportRawText(SAMPLE_IMPORT_TEXT);
                      setShowImportModal(true);
                    }}
                  >
                    <FontAwesome5
                      name="magic"
                      size={11}
                      color="#FFFFFF"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.addRowBtnText}>
                      Import Sample / Excel Data
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View style={{ minWidth: isMobile ? 640 : "100%", width: "100%" }}>
                  {/* Table Header */}
                  <View style={styles.tHead}>
                    <Text style={[styles.tHeadCell, { width: 44 }]}>#</Text>
                    <TouchableOpacity
                      style={{ flex: 1, minWidth: 230, flexDirection: "row", alignItems: "center" }}
                      onPress={() => setSortAsc((p) => !p)}
                    >
                      <Text style={styles.tHeadCell}>Item Name</Text>
                      <FontAwesome5
                        name={sortAsc ? "sort-alpha-down" : "sort-alpha-up"}
                        size={11}
                        color="#7A0C2E"
                        style={{ marginLeft: 6 }}
                      />
                    </TouchableOpacity>
                    <Text
                      style={[
                        styles.tHeadCell,
                        { width: 90, textAlign: "right" },
                      ]}
                    >
                      Quantity
                    </Text>
                    <Text
                      style={[
                        styles.tHeadCell,
                        { width: 85, textAlign: "right" },
                      ]}
                    >
                      Bundle
                    </Text>
                    <Text
                      style={[
                        styles.tHeadCell,
                        { width: 105, textAlign: "right" },
                      ]}
                    >
                      Total Qty
                    </Text>
                    <Text
                      style={[
                        styles.tHeadCell,
                        { width: 155, textAlign: "center" },
                      ]}
                    >
                      Actions
                    </Text>
                  </View>

                  {/* Table Rows */}
                  {filteredTableItems.map((item, idx) => {
                    const effectiveTotal =
                      item.total_qty && item.total_qty > 0
                        ? item.total_qty
                        : computeTotalQty(item.quantity, item.bundle);
                    const isSelected =
                      selectedItemName.trim().toLowerCase() ===
                      item.item_name.trim().toLowerCase();

                    return (
                      <TouchableOpacity
                        key={item.id}
                        style={[
                          styles.tRow,
                          idx % 2 === 1 && styles.tRowAlt,
                          isSelected && styles.tRowSelected,
                        ]}
                        onPress={() => handleSelectQrItem(item, true)}
                        activeOpacity={0.75}
                      >
                        <Text
                          style={[
                            styles.tCell,
                            { width: 44, color: "#6B7280", fontWeight: "600" },
                          ]}
                        >
                          {idx + 1}
                        </Text>

                        <View style={{ flex: 1, minWidth: 230, paddingRight: 10 }}>
                          <Text
                            style={[
                              styles.tCellName,
                              isSelected && { color: "#7A0C2E" },
                            ]}
                          >
                            {item.item_name}
                          </Text>
                        </View>

                        <Text
                          style={[
                            styles.tCell,
                            { width: 90, textAlign: "right", fontWeight: "600" },
                          ]}
                        >
                          {item.quantity}
                        </Text>

                        <Text
                          style={[
                            styles.tCell,
                            {
                              width: 85,
                              textAlign: "right",
                              color: item.bundle ? "#111827" : "#9CA3AF",
                            },
                          ]}
                        >
                          {item.bundle && item.bundle > 0 ? item.bundle : "—"}
                        </Text>

                        <View
                          style={{
                            width: 105,
                            alignItems: "flex-end",
                            justifyContent: "center",
                          }}
                        >
                          <View style={styles.totalBadge}>
                            <Text style={styles.totalBadgeText}>
                              {effectiveTotal}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.rowActionsCell}>
                          <TouchableOpacity
                            style={styles.useRowBtn}
                            onPress={() => handleSelectQrItem(item, true)}
                          >
                            <Text style={styles.useRowBtnText}>Select</Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.iconActionBtn}
                            onPress={() => openEditItemModal(item)}
                          >
                            <FontAwesome5 name="edit" size={12} color="#2563EB" />
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.iconActionBtn}
                            onPress={() => setDeleteTarget(item)}
                          >
                            <FontAwesome5
                              name="trash-alt"
                              size={12}
                              color="#DC2626"
                            />
                          </TouchableOpacity>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </ScrollView>

      {/* MODAL 1: SEARCHABLE ITEM PICKER */}
      <Modal visible={showItemPicker} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 520 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Item</Text>
              <TouchableOpacity onPress={() => setShowItemPicker(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* Tabs */}
            <View style={styles.pickerTabsRow}>
              <TouchableOpacity
                style={[
                  styles.pickerTabBtn,
                  pickerTab === "qr_items" && styles.pickerTabBtnActive,
                ]}
                onPress={() => setPickerTab("qr_items")}
              >
                <Text
                  style={[
                    styles.pickerTabText,
                    pickerTab === "qr_items" && styles.pickerTabTextActive,
                  ]}
                >
                  QR Table ({qrItems.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.pickerTabBtn,
                  pickerTab === "master_items" && styles.pickerTabBtnActive,
                ]}
                onPress={() => setPickerTab("master_items")}
              >
                <Text
                  style={[
                    styles.pickerTabText,
                    pickerTab === "master_items" && styles.pickerTabTextActive,
                  ]}
                >
                  Items Master ({masterItemNames.length})
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.modalSearchBox}>
              <FontAwesome5
                name="search"
                size={12}
                color="#9CA3AF"
                style={{ marginRight: 8 }}
              />
              <TextInput
                style={styles.searchInput}
                placeholder="Type item name to search..."
                placeholderTextColor="#9CA3AF"
                value={pickerSearch}
                onChangeText={setPickerSearch}
                autoFocus
              />
            </View>

            <ScrollView style={{ maxHeight: 340 }}>
              {filteredPickerItems.length === 0 ? (
                <Text style={styles.emptyPickerText}>No matching items found.</Text>
              ) : pickerTab === "qr_items" ? (
                (filteredPickerItems as QrItemRecord[]).map((it) => {
                  const eff =
                    it.total_qty && it.total_qty > 0
                      ? it.total_qty
                      : computeTotalQty(it.quantity, it.bundle);
                  return (
                    <TouchableOpacity
                      key={it.id}
                      style={styles.pickerOptionRow}
                      onPress={() => {
                        handleSelectQrItem(it, false);
                        setShowItemPicker(false);
                      }}
                    >
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={styles.pickerOptionTitle}>
                          {it.item_name}
                        </Text>
                        <Text style={styles.pickerOptionSub}>
                          Qty: {it.quantity}
                          {it.bundle ? ` × Bundle: ${it.bundle}` : ""}
                        </Text>
                      </View>
                      <View style={styles.totalBadge}>
                        <Text style={styles.totalBadgeText}>Total: {eff}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })
              ) : (
                (filteredPickerItems as string[]).map((name) => (
                  <TouchableOpacity
                    key={name}
                    style={styles.pickerOptionRow}
                    onPress={() => {
                      const matched = qrItems.find(
                        (q) => q.item_name.toLowerCase() === name.toLowerCase()
                      );
                      if (matched) {
                        handleSelectQrItem(matched, false);
                      } else {
                        setSelectedItemName(name);
                      }
                      setShowItemPicker(false);
                    }}
                  >
                    <Text style={styles.pickerOptionTitle}>{name}</Text>
                    <FontAwesome5 name="chevron-right" size={11} color="#9CA3AF" />
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: PRINTER PICKER */}
      <Modal visible={showPrinterPicker} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 440 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Printer (QZ Tray)</Text>
              <TouchableOpacity onPress={() => setShowPrinterPicker(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 300 }}>
              {printers.map((p) => {
                const isActive = p === selectedPrinter;
                return (
                  <TouchableOpacity
                    key={p}
                    style={[
                      styles.pickerOptionRow,
                      isActive && { backgroundColor: "#FDF2F4" },
                    ]}
                    onPress={() => {
                      setSelectedPrinter(p);
                      setShowPrinterPicker(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.pickerOptionTitle,
                        isActive && { color: "#7A0C2E" },
                      ]}
                    >
                      {p}
                    </Text>
                    {isActive ? (
                      <FontAwesome5 name="check" size={13} color="#7A0C2E" />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: ADD / EDIT QR ITEM */}
      <Modal visible={showItemFormModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 460 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingQrItem ? "Edit QR Item" : "Add QR Item"}
              </Text>
              <TouchableOpacity onPress={() => setShowItemFormModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Item Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. GRIP COVER SET SUZUKI SINGLE COLOR"
                  placeholderTextColor="#9CA3AF"
                  value={formItemName}
                  onChangeText={setFormItemName}
                />
              </View>

              <View style={{ flexDirection: "row", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Quantity</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    placeholder="50"
                    placeholderTextColor="#9CA3AF"
                    value={formQty}
                    onChangeText={setFormQty}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Bundle (Optional)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    placeholder="4 or blank"
                    placeholderTextColor="#9CA3AF"
                    value={formBundle}
                    onChangeText={setFormBundle}
                  />
                </View>
              </View>

              <View style={styles.payloadStrip}>
                <Text style={styles.payloadStripText}>
                  Calculated Total Qty:{" "}
                  {computeTotalQty(
                    parseFloat(formQty) || 1,
                    formBundle.trim() ? parseFloat(formBundle) : 1
                  )}
                </Text>
              </View>

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setShowItemFormModal(false)}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.modalSaveBtn}
                  onPress={handleSaveQrItem}
                  disabled={savingItemForm}
                >
                  {savingItemForm ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSaveText}>Save Item</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 4: BULK IMPORT (EXCEL / GOOGLE SHEETS / CSV) */}
      <Modal visible={showImportModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 620 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <FontAwesome5
                  name="file-import"
                  size={15}
                  color="#15803D"
                  style={{ marginRight: 8 }}
                />
                <Text style={styles.modalTitle}>
                  Import Items from Excel / Google Sheets
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowImportModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }}>
              <View style={styles.modalBody}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>
                    Paste columns: Item Name | Quantity | Bundle | Total Qty
                  </Text>
                  <TouchableOpacity
                    onPress={() => setImportRawText(SAMPLE_IMPORT_TEXT)}
                  >
                    <Text style={styles.linkText}>Load Sample 3 Rows</Text>
                  </TouchableOpacity>
                </View>

                <TextInput
                  style={[styles.input, styles.textArea]}
                  multiline
                  numberOfLines={6}
                  placeholder={SAMPLE_IMPORT_TEXT}
                  placeholderTextColor="#9CA3AF"
                  value={importRawText}
                  onChangeText={setImportRawText}
                  textAlignVertical="top"
                />

                {parsedImportPreview.rows.length > 0 ? (
                  <View style={styles.importPreviewBox}>
                    <Text style={styles.importPreviewTitle}>
                      Preview: {parsedImportPreview.rows.length} row(s) ready
                      {parsedImportPreview.skipped > 0
                        ? ` (${parsedImportPreview.skipped} blank skipped)`
                        : ""}
                    </Text>
                    {parsedImportPreview.rows.slice(0, 6).map((r, i) => (
                      <View key={i} style={styles.importPreviewRow}>
                        <Text
                          style={[styles.importPreviewCell, { flex: 1 }]}
                          numberOfLines={1}
                        >
                          {r.item_name}
                        </Text>
                        <Text style={styles.importPreviewNum}>
                          Qty: {r.quantity}
                        </Text>
                        <Text style={styles.importPreviewNum}>
                          Bdl: {r.bundle ?? "—"}
                        </Text>
                        <Text style={[styles.importPreviewNum, { color: "#7A0C2E" }]}>
                          Total: {r.total_qty ?? computeTotalQty(r.quantity, r.bundle)}
                        </Text>
                      </View>
                    ))}
                    {parsedImportPreview.rows.length > 6 ? (
                      <Text style={{ fontSize: 11, color: "#6B7280", marginTop: 4 }}>
                        + {parsedImportPreview.rows.length - 6} more rows...
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.modalCancelBtn}
                    onPress={() => setShowImportModal(false)}
                  >
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.modalSaveBtn,
                      { backgroundColor: "#15803D" },
                      parsedImportPreview.rows.length === 0 && { opacity: 0.5 },
                    ]}
                    onPress={handleBulkImportSubmit}
                    disabled={importingRows || parsedImportPreview.rows.length === 0}
                  >
                    {importingRows ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.modalSaveText}>
                        Import {parsedImportPreview.rows.length} Items
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 5: DELETE CONFIRMATION */}
      <Modal visible={!!deleteTarget} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 400 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Delete QR Item?</Text>
              <TouchableOpacity onPress={() => setDeleteTarget(null)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <View style={styles.modalBody}>
              <Text style={styles.guideText}>
                Kya aap &quot;{deleteTarget?.item_name}&quot; ko QR Items table se delete karna chahte hain?
              </Text>
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setDeleteTarget(null)}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalSaveBtn, { backgroundColor: "#DC2626" }]}
                  onPress={handleConfirmDelete}
                  disabled={deletingItem}
                >
                  {deletingItem ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSaveText}>Delete</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 6: SUPABASE SETUP SQL & CSV IMPORT GUIDE */}
      <Modal visible={showSqlGuideModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 600 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <FontAwesome5
                  name="database"
                  size={15}
                  color="#7A0C2E"
                  style={{ marginRight: 8 }}
                />
                <Text style={styles.modalTitle}>
                  Supabase QR Table Setup Guide
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowSqlGuideModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }}>
              <View style={styles.modalBody}>
                <Text style={styles.guideText}>
                  Apne QR items (Item Name, Quantity, Bundle, Total Qty) aur Serial Counter ko Supabase me save karne ke liye ye 2 steps karein:
                </Text>

                <View style={styles.labelRow}>
                  <Text style={styles.stepHeading}>
                    Step 1: Supabase SQL Editor me Query Run Karein
                  </Text>
                  <TouchableOpacity
                    onPress={async () => {
                      await Clipboard.setStringAsync(SUPABASE_SETUP_SQL);
                      showToast("SQL copied to clipboard!");
                    }}
                  >
                    <Text style={styles.linkText}>Copy SQL</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.codeBox}>
                  <Text style={styles.codeText}>{SUPABASE_SETUP_SQL}</Text>
                </View>

                <Text style={styles.stepHeading}>
                  Step 2: Data Import Karein (2 Easy Options)
                </Text>
                <Text style={styles.stepDesc}>
                  Option A (Fastest): Is page par &quot;Import Excel/CSV&quot; button click karein aur apne Google Sheet / Excel se rows copy-paste kar dein!{"\n\n"}
                  Option B (Supabase CSV): Google Sheet ➔ File ➔ Download (.csv) jisme exact headers `Item Name`, `Quantity`, `Bundle`, `Total Qty` hon ➔ Supabase Table Editor ➔ `qr_items` ➔ Insert ➔ Import data from CSV (headers auto-match ho jayenge!).
                </Text>

                <TouchableOpacity
                  style={styles.modalSaveBtn}
                  onPress={() => {
                    setShowSqlGuideModal(false);
                    loadData();
                  }}
                >
                  <Text style={styles.modalSaveText}>Done &amp; Refresh Table</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F9FAFB",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
  },
  loadingText: {
    marginTop: 10,
    fontSize: 14,
    color: "#4B5563",
  },
  header: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 10,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexShrink: 1,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  backBtnText: {
    color: "#7A0C2E",
    fontSize: 12,
    fontWeight: "700",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  headerSub: {
    fontSize: 11,
    color: "#6B7280",
    fontWeight: "500",
  },
  qzBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  qzBadgeOk: {
    backgroundColor: "#DCFCE7",
    borderColor: "#86EFAC",
  },
  qzBadgeWarn: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FCD34D",
  },
  qzBadgeErr: {
    backgroundColor: "#FEE2E2",
    borderColor: "#FCA5A5",
  },
  qzBadgeInfo: {
    backgroundColor: "#DBEAFE",
    borderColor: "#93C5FD",
  },
  qzBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  scannerJumpBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  scannerJumpBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  toastBanner: {
    backgroundColor: "#111827",
    paddingVertical: 9,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  toastText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 36,
  },
  container: {
    width: "100%",
    maxWidth: 1180,
    alignSelf: "center",
    gap: 16,
  },
  setupBanner: {
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FCD34D",
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  setupBannerTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#92400E",
  },
  setupBannerDesc: {
    fontSize: 12,
    color: "#B45309",
    marginTop: 2,
  },
  setupBannerBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#B45309",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  setupBannerBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  qzHintBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  qzHintText: {
    flex: 1,
    fontSize: 12,
    color: "#92400E",
    fontWeight: "500",
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#FCE7EB",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 10,
  },
  cardTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexShrink: 1,
  },
  cardIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "#FDF2F4",
    justifyContent: "center",
    alignItems: "center",
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  cardSub: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 1,
  },
  serialPill: {
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  serialPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#065F46",
  },
  cardBody: {
    padding: 16,
    gap: 14,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  label: {
    fontSize: 12,
    fontWeight: "700",
    color: "#374151",
  },
  linkText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  itemInputRow: {
    flexDirection: "row",
    gap: 10,
  },
  pickerTriggerBtn: {
    flex: 1.2,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 42,
  },
  pickerTriggerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: "#111827",
    minHeight: 42,
  },
  textArea: {
    minHeight: 130,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 12,
  },
  gridRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  gridCell: {
    flex: 1,
    minWidth: 130,
    gap: 5,
  },
  totalReadoutBox: {
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#FBCFE8",
    borderRadius: 9,
    paddingHorizontal: 12,
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  totalReadoutValue: {
    fontSize: 16,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  totalReadoutFormula: {
    fontSize: 11,
    fontWeight: "600",
    color: "#9D174D",
  },
  printerConfigRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
  },
  presetChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    backgroundColor: "#F9FAFB",
  },
  presetChipActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#374151",
  },
  presetChipTextActive: {
    color: "#FFFFFF",
  },
  tuningBox: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    backgroundColor: "#F9FAFB",
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  payloadStrip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  payloadStripText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    color: "#374151",
  },
  actionBtnRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    paddingTop: 4,
  },
  primaryPrintBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
    minHeight: 44,
  },
  primaryPrintBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  pdfPrintBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#15803D",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 10,
    minHeight: 44,
  },
  pdfPrintBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  previewOnlyBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderRadius: 10,
    minHeight: 44,
  },
  previewOnlyBtnText: {
    color: "#374151",
    fontSize: 13,
    fontWeight: "700",
  },
  clearBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#FBCFE8",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    minHeight: 44,
  },
  clearBtnText: {
    color: "#7A0C2E",
    fontSize: 13,
    fontWeight: "700",
  },
  countBadge: {
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#FBCFE8",
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  previewGridBg: {
    backgroundColor: "#F9FAFB",
    padding: 16,
  },
  previewGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
  },
  labelCard: {
    width: 170,
    minHeight: 215,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#9CA3AF",
    borderRadius: 8,
    padding: 10,
    alignItems: "center",
    justifyContent: "space-between",
  },
  labelCardTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: "#111827",
    textAlign: "center",
    lineHeight: 14,
    minHeight: 28,
  },
  labelQrBox: {
    marginVertical: 4,
    padding: 2,
    backgroundColor: "#FFFFFF",
  },
  labelCardMeta: {
    fontSize: 10,
    fontWeight: "700",
    color: "#1F2937",
    textAlign: "center",
  },
  copyPayloadBtn: {
    marginTop: 5,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  copyPayloadText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  previewTruncNote: {
    marginTop: 12,
    fontSize: 12,
    color: "#6B7280",
    fontWeight: "600",
  },
  tableTopBtns: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
  },
  toolBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  toolBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#374151",
  },
  addRowBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  addRowBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  tableToolbar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 38,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: "#111827",
    paddingVertical: 0,
  },
  emptyTableBox: {
    padding: 36,
    alignItems: "center",
  },
  emptyTableTitle: {
    marginTop: 10,
    fontSize: 15,
    fontWeight: "700",
    color: "#374151",
  },
  emptyTableSub: {
    marginTop: 4,
    fontSize: 12,
    color: "#6B7280",
    textAlign: "center",
    maxWidth: 400,
  },
  tHead: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: "#FCE7EB",
  },
  tHeadCell: {
    fontSize: 12,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  tRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
    backgroundColor: "#FFFFFF",
  },
  tRowAlt: {
    backgroundColor: "#FAFAFA",
  },
  tRowSelected: {
    backgroundColor: "#FFF1F2",
  },
  tCell: {
    fontSize: 13,
    color: "#111827",
  },
  tCellName: {
    fontSize: 13,
    fontWeight: "700",
    color: "#111827",
  },
  totalBadge: {
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  totalBadgeText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#065F46",
  },
  rowActionsCell: {
    width: 155,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  useRowBtn: {
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  useRowBtnText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
  iconActionBtn: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: "#F3F4F6",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(17, 24, 39, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalCard: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 6,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#111827",
  },
  modalBody: {
    padding: 16,
    gap: 12,
  },
  modalFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 6,
  },
  modalCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: "#F3F4F6",
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#374151",
  },
  modalSaveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: "#7A0C2E",
    alignItems: "center",
    justifyContent: "center",
  },
  modalSaveText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  pickerTabsRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  pickerTabBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  pickerTabBtnActive: {
    borderBottomColor: "#7A0C2E",
    backgroundColor: "#FDF2F4",
  },
  pickerTabText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#6B7280",
  },
  pickerTabTextActive: {
    color: "#7A0C2E",
  },
  modalSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    margin: 12,
    paddingHorizontal: 10,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    backgroundColor: "#F9FAFB",
  },
  emptyPickerText: {
    padding: 24,
    textAlign: "center",
    color: "#6B7280",
    fontSize: 13,
  },
  pickerOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  pickerOptionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#111827",
  },
  pickerOptionSub: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
  },
  importPreviewBox: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 10,
    gap: 5,
  },
  importPreviewTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#15803D",
    marginBottom: 4,
  },
  importPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 3,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  importPreviewCell: {
    fontSize: 12,
    fontWeight: "600",
    color: "#111827",
  },
  importPreviewNum: {
    fontSize: 11,
    fontWeight: "700",
    color: "#374151",
  },
  guideText: {
    fontSize: 13,
    color: "#374151",
    lineHeight: 19,
  },
  stepHeading: {
    fontSize: 13,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  stepDesc: {
    fontSize: 12,
    color: "#4B5563",
    lineHeight: 18,
  },
  codeBox: {
    backgroundColor: "#111827",
    borderRadius: 8,
    padding: 12,
  },
  codeText: {
    color: "#E5E7EB",
    fontSize: 11,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    lineHeight: 16,
  },
});
