import { useRouter, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import { DateFilterBar } from "../components/date-filter-bar";
import { supabase } from "../services/supabase";
import {
  buildTransactionsWithRunningClosing,
  type DateFilterPreset,
  fetchAllStockTransactions,
  formatTxDateTime,
  matchesDateFilter,
  normalizeTxType,
  type TransactionWithRunningClosing,
  updateItemStockSchemaSafe,
} from "../utils/stock-db";

export type ImsStockItem = {
  id: string;
  item_name: string;
  vendor_item_name?: string | null;
  vendor_name?: string | null;
  min_qty: number;
  max_qty: number;
  closing_stock: number;
  in_transit: number;
  out_transit: number;
  unconfirm_ot: number;
  stock_36: number;
  item_url?: string | null;
  total_in: number;
  total_out: number;
  status: "out_of_stock" | "low_stock" | "normal" | "overstocked";
  reorder_needed: number;
};

export type ColumnKey =
  | "item_name"
  | "closing_stock"
  | "in_transit"
  | "out_transit"
  | "unconfirm_ot"
  | "stock_36"
  | "max_qty"
  | "min_qty"
  | "image";

const COLUMNS_CONFIG: { key: ColumnKey; label: string; minWidth: number }[] = [
  { key: "item_name", label: "Item Name", minWidth: 260 },
  { key: "closing_stock", label: "Closing Stock", minWidth: 120 },
  { key: "in_transit", label: "In Transit", minWidth: 100 },
  { key: "out_transit", label: "Out Transit", minWidth: 100 },
  { key: "unconfirm_ot", label: "Unconfirm OT", minWidth: 120 },
  { key: "stock_36", label: "Stock 36", minWidth: 100 },
  { key: "max_qty", label: "Max", minWidth: 80 },
  { key: "min_qty", label: "Min", minWidth: 80 },
  { key: "image", label: "Image", minWidth: 90 },
];

const DEFAULT_COLUMNS: Record<ColumnKey, boolean> = {
  item_name: true,
  closing_stock: true,
  in_transit: true,
  out_transit: true,
  unconfirm_ot: true,
  stock_36: true,
  max_qty: true,
  min_qty: true,
  image: true,
};

export default function ImsStockScreen() {
  const router = useRouter();

  // Core Data States
  const [loading, setLoading] = useState(true);
  const [recalculating, setRecalculating] = useState(false);
  const [stockList, setStockList] = useState<ImsStockItem[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Search & Filter States
  const [searchQuery, setSearchQuery] = useState("");
  const [pageSize, setPageSize] = useState<number>(10); // 10, 25, 50, 100, 0 (All)
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showPageSizePicker, setShowPageSizePicker] = useState(false);

  // Sorting
  const [sortColumn, setSortColumn] = useState<ColumnKey | null>("item_name");
  const [sortAscending, setSortAscending] = useState<boolean>(true);

  // Column Visibility (for table view and print out hide/unhide)
  const [colVisibility, setColVisibility] = useState<Record<ColumnKey, boolean>>(() => {
    if (Platform.OS === "web") {
      try {
        const saved = localStorage.getItem("mahabir_ims_stock_columns");
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return DEFAULT_COLUMNS;
  });
  const [showColumnModal, setShowColumnModal] = useState(false);

  // Edit Min/Max Modal States
  const [editTargetItem, setEditTargetItem] = useState<ImsStockItem | null>(null);
  const [editMinInput, setEditMinInput] = useState("");
  const [editMaxInput, setEditMaxInput] = useState("");
  const [editStock36Input, setEditStock36Input] = useState("");
  const [editInTransitInput, setEditInTransitInput] = useState("");
  const [editOutTransitInput, setEditOutTransitInput] = useState("");
  const [editUnconfirmOtInput, setEditUnconfirmOtInput] = useState("");
  const [savingRowData, setSavingRowData] = useState(false);

  // Image Upload & Preview Modal States
  const [imageModalItem, setImageModalItem] = useState<ImsStockItem | null>(null);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [savingImage, setSavingImage] = useState(false);

  // Closing Stock Calculation Breakdown Modal States (User click on closing stock cell)
  const [breakdownTargetItem, setBreakdownTargetItem] = useState<ImsStockItem | null>(null);
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [itemTransactions, setItemTransactions] = useState<TransactionWithRunningClosing[]>([]);
  const [breakdownTypeFilter, setBreakdownTypeFilter] = useState<"all" | "in" | "out">("all");
  const [breakdownSearch, setBreakdownSearch] = useState("");
  const [breakdownDatePreset, setBreakdownDatePreset] = useState<DateFilterPreset>("all");
  const [breakdownCustomFrom, setBreakdownCustomFrom] = useState("");
  const [breakdownCustomTo, setBreakdownCustomTo] = useState("");

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  // Save Column preferences to localStorage on web
  const toggleColumn = (key: ColumnKey) => {
    setColVisibility((prev) => {
      const updated = { ...prev, [key]: !prev[key] };
      if (Platform.OS === "web") {
        try {
          localStorage.setItem("mahabir_ims_stock_columns", JSON.stringify(updated));
        } catch {}
      }
      return updated;
    });
  };

  const resetColumns = (allVisible: boolean) => {
    const updated: Record<ColumnKey, boolean> = {
      item_name: true,
      closing_stock: allVisible ? true : DEFAULT_COLUMNS.closing_stock,
      in_transit: allVisible ? true : DEFAULT_COLUMNS.in_transit,
      out_transit: allVisible ? true : DEFAULT_COLUMNS.out_transit,
      unconfirm_ot: allVisible ? true : DEFAULT_COLUMNS.unconfirm_ot,
      stock_36: allVisible ? true : DEFAULT_COLUMNS.stock_36,
      max_qty: allVisible ? true : DEFAULT_COLUMNS.max_qty,
      min_qty: allVisible ? true : DEFAULT_COLUMNS.min_qty,
      image: allVisible ? true : DEFAULT_COLUMNS.image,
    };
    setColVisibility(updated);
    if (Platform.OS === "web") {
      try {
        localStorage.setItem("mahabir_ims_stock_columns", JSON.stringify(updated));
      } catch {}
    }
  };

  // Inject Print stylesheet once on web
  useEffect(() => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const styleId = "ims-stock-print-css-rule";
      if (!document.getElementById(styleId)) {
        const style = document.createElement("style");
        style.id = styleId;
        style.innerHTML = `
          @media print {
            body * {
              visibility: hidden !important;
            }
            #ims-printable-area, #ims-printable-area * {
              visibility: visible !important;
            }
            #ims-printable-area {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              margin: 0 !important;
              padding: 10px !important;
              background: #ffffff !important;
              display: block !important;
            }
            .no-print, [data-no-print="true"] {
              display: none !important;
            }
            table, .ims-table {
              width: 100% !important;
              border-collapse: collapse !important;
            }
            th, td, .ims-td, .ims-th {
              border: 1px solid #d1d5db !important;
              padding: 6px 8px !important;
              font-size: 11px !important;
              color: #000000 !important;
            }
          }
        `;
        document.head.appendChild(style);
      }
    }
  }, []);

  // Fetch Items & Transactions, then calculate real-time closing stock
  const loadStockData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch Items Master
      const { data: itemsData, error: itemsError } = await supabase
        .from("items")
        .select("*")
        .order("item_name", { ascending: true });

      if (itemsError) {
        console.warn("Error fetching items master:", itemsError.message);
      }

      // 2. Fetch ALL In/Out Transactions (paginated beyond 1000-row Supabase cap)
      const { data: txData, error: txError } = await fetchAllStockTransactions(supabase);

      if (txError) {
        console.warn("Error fetching stock transactions:", txError);
      }

      // Pre-calculate sums for each item from transactions (supports type & in_out)
      const inOutMap: Record<string, { totalIn: number; totalOut: number }> = {};
      if (txData && txData.length > 0) {
        for (const tx of txData) {
          const key = (tx.item_name || "").trim().toLowerCase();
          if (!key) continue;
          if (!inOutMap[key]) {
            inOutMap[key] = { totalIn: 0, totalOut: 0 };
          }
          const qty = Number(tx.quantity || 0);
          const normType = normalizeTxType(tx);
          if (normType === "In") {
            inOutMap[key].totalIn += qty;
          } else {
            inOutMap[key].totalOut += qty;
          }
        }
      }

      // Source items from Supabase
      let sourceItems: any[] = [];
      if (!itemsError && Array.isArray(itemsData)) {
        sourceItems = itemsData;
        try {
          if (itemsData.length > 0) {
            localStorage.setItem("mahabir_cached_items", JSON.stringify(itemsData));
          } else {
            localStorage.removeItem("mahabir_cached_items");
          }
        } catch {}
      } else {
        try {
          const cached = localStorage.getItem("mahabir_cached_items");
          if (cached) sourceItems = JSON.parse(cached);
        } catch {}
      }

      // Map items with calculated closing stock (Total IN - Total OUT), min, max, etc.
      const calculatedItems: ImsStockItem[] = sourceItems.map((it: any) => {
        const itemKey = (it.item_name || "").trim().toLowerCase();
        const txStats = inOutMap[itemKey] || { totalIn: 0, totalOut: 0 };

        const minVal = Number(it.min_qty ?? it.min ?? 0);
        const maxVal = Number(it.max_qty ?? it.max ?? 0);
        const inTransitVal = Number(it.in_transit ?? 0);
        const outTransitVal = Number(it.out_transit ?? 0);
        const unconfirmOtVal = Number(it.unconfirm_ot ?? 0);
        const stock36Val = Number(it.stock_36 ?? 0);
        const itemUrlVal = it.item_url || it.image_url || it.image || null;

        // Dynamically calculate closing stock from In/Out entries
        const calculatedClosing = txStats.totalIn - txStats.totalOut;
        const closingVal =
          txStats.totalIn > 0 || txStats.totalOut > 0
            ? Math.max(0, calculatedClosing)
            : Math.max(0, Number(it.closing_stock ?? it.current_stock ?? 0));

        // Sync closing stock back to Supabase if different (schema-safe)
        if (it.id && Number(it.closing_stock ?? 0) !== closingVal) {
          supabase
            .from("items")
            .update({ closing_stock: closingVal })
            .eq("id", it.id)
            .then();
        }

        // Determine stock health status
        let status: ImsStockItem["status"] = "normal";
        if (closingVal <= 0) {
          status = "out_of_stock";
        } else if (minVal > 0 && closingVal <= minVal) {
          status = "low_stock";
        } else if (maxVal > 0 && closingVal > maxVal) {
          status = "overstocked";
        }

        let reorderAmt = 0;
        if (status === "out_of_stock" || status === "low_stock") {
          reorderAmt = maxVal > 0 ? Math.max(0, maxVal - closingVal) : Math.max(0, minVal - closingVal);
        }

        return {
          id: it.id || it.item_name,
          item_name: it.item_name || "Unnamed Item",
          vendor_item_name: it.vendor_item_name || it.vendor_item || null,
          vendor_name: it.vendor_name || it.name_of_vendor || null,
          min_qty: minVal,
          max_qty: maxVal,
          closing_stock: closingVal,
          in_transit: inTransitVal,
          out_transit: outTransitVal,
          unconfirm_ot: unconfirmOtVal,
          stock_36: stock36Val,
          item_url: itemUrlVal,
          total_in: txStats.totalIn,
          total_out: txStats.totalOut,
          status,
          reorder_needed: reorderAmt,
        };
      });

      setStockList(calculatedItems);
    } catch (e: any) {
      console.warn("loadStockData exception:", e);
      notify("Notice", "Stock data load karte waqt issue aaya.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadStockData();
    }, [loadStockData])
  );

  // Recalculate and Sync All Items Closing Stock against stock_transactions
  const handleRecalculateAndSyncAll = async () => {
    setRecalculating(true);
    try {
      const { data: allItems } = await supabase.from("items").select("id, item_name, closing_stock");
      const { data: allTxs } = await fetchAllStockTransactions(supabase);

      if (!allItems || allItems.length === 0) {
        showToast("Koi items nahi mile.");
        return;
      }

      const totalsMap: Record<string, number> = {};
      (allTxs || []).forEach((t: any) => {
        const k = (t.item_name || "").trim().toLowerCase();
        if (!k) return;
        const q = Number(t.quantity || 0);
        if (!totalsMap[k]) totalsMap[k] = 0;
        const normType = normalizeTxType(t);
        if (normType === "In") {
          totalsMap[k] += q;
        } else {
          totalsMap[k] -= q;
        }
      });

      let syncCount = 0;
      for (const it of allItems) {
        const k = (it.item_name || "").trim().toLowerCase();
        if (totalsMap[k] !== undefined) {
          const calculatedStock = Math.max(0, totalsMap[k]);
          await updateItemStockSchemaSafe(supabase, it.item_name, calculatedStock, "Recalculate");
          syncCount++;
        }
      }

      showToast(`Calculation complete! ${syncCount} items updated.`);
      await loadStockData();
    } catch (e: any) {
      notify("Error", e?.message || "Recalculation error.");
    } finally {
      setRecalculating(false);
    }
  };

  // Open Closing Stock Breakdown Modal (Shows all matching in/out entries, newest first, with running closing stock)
  const handleOpenStockBreakdown = async (item: ImsStockItem) => {
    setBreakdownTargetItem(item);
    setBreakdownTypeFilter("all");
    setBreakdownSearch("");
    setBreakdownDatePreset("all");
    setBreakdownCustomFrom("");
    setBreakdownCustomTo("");
    setBreakdownLoading(true);
    try {
      const { data, error } = await fetchAllStockTransactions(
        supabase,
        item.item_name.trim()
      );

      if (error) throw new Error(error);
      setItemTransactions(buildTransactionsWithRunningClosing(data || []));
    } catch (err: any) {
      console.warn("Failed to fetch transactions for item:", err);
      notify("Error", "Is item ki In/Out entries load nahi ho payi.");
    } finally {
      setBreakdownLoading(false);
    }
  };

  // Export CSV
  const handleExportCsv = () => {
    if (stockList.length === 0) {
      showToast("Export karne ke liye koi data nahi hai.");
      return;
    }

    const headers = [
      "Item Name",
      "Closing Stock",
      "In Transit",
      "Out Transit",
      "Unconfirm OT",
      "Stock 36",
      "Max",
      "Min",
      "Image URL",
      "Vendor Name",
      "Vendor Item Code",
    ];

    const rows = sortedList.map((item) => [
      `"${(item.item_name || "").replace(/"/g, '""')}"`,
      item.closing_stock,
      item.in_transit,
      item.out_transit,
      item.unconfirm_ot,
      item.stock_36,
      item.max_qty || "",
      item.min_qty || "",
      `"${(item.item_url || "").replace(/"/g, '""')}"`,
      `"${(item.vendor_name || "").replace(/"/g, '""')}"`,
      `"${(item.vendor_item_name || "").replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

    if (Platform.OS === "web") {
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `ims_stock_register_${new Date().toISOString().split("T")[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast("CSV file download ho gayi!");
    } else {
      Alert.alert("CSV Export", "CSV file download web browser par available hai.");
    }
  };

  // Print Handler
  const handlePrint = () => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.print();
    } else {
      Alert.alert("Print", "Web browser mein Print dialog open ho jayega. Mobile mein Print option browser share se available hai.");
    }
  };

  // Header Sort Toggle
  const handleHeaderSort = (colKey: ColumnKey) => {
    if (colKey === "image") return;
    if (sortColumn === colKey) {
      setSortAscending(!sortAscending);
    } else {
      setSortColumn(colKey);
      setSortAscending(true);
    }
    setCurrentPage(1);
  };

  // Open Edit Row Modal (Min, Max, Stock 36, In Transit, Out Transit, Unconfirm OT)
  const handleOpenEditRow = (item: ImsStockItem) => {
    setEditTargetItem(item);
    setEditMinInput(item.min_qty > 0 ? String(item.min_qty) : "");
    setEditMaxInput(item.max_qty > 0 ? String(item.max_qty) : "");
    setEditStock36Input(item.stock_36 > 0 ? String(item.stock_36) : "");
    setEditInTransitInput(item.in_transit > 0 ? String(item.in_transit) : "");
    setEditOutTransitInput(item.out_transit > 0 ? String(item.out_transit) : "");
    setEditUnconfirmOtInput(item.unconfirm_ot > 0 ? String(item.unconfirm_ot) : "");
  };

  // Save Row Data
  const handleSaveRowData = async () => {
    if (!editTargetItem) return;
    setSavingRowData(true);
    try {
      const minVal = Math.max(0, parseInt(editMinInput, 10) || 0);
      const maxVal = Math.max(0, parseInt(editMaxInput, 10) || 0);
      const stock36Val = Math.max(0, parseInt(editStock36Input, 10) || 0);
      const inTransitVal = Math.max(0, parseInt(editInTransitInput, 10) || 0);
      const outTransitVal = Math.max(0, parseInt(editOutTransitInput, 10) || 0);
      const unconfirmOtVal = Math.max(0, parseInt(editUnconfirmOtInput, 10) || 0);

      const updatePayload: Record<string, any> = {
        min_qty: minVal,
        max_qty: maxVal,
        stock_36: stock36Val,
        in_transit: inTransitVal,
        out_transit: outTransitVal,
        unconfirm_ot: unconfirmOtVal,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("items")
        .update(updatePayload)
        .eq("id", editTargetItem.id);

      if (error) {
        throw error;
      }

      setStockList((prev) =>
        prev.map((it) =>
          it.id === editTargetItem.id
            ? {
                ...it,
                min_qty: minVal,
                max_qty: maxVal,
                stock_36: stock36Val,
                in_transit: inTransitVal,
                out_transit: outTransitVal,
                unconfirm_ot: unconfirmOtVal,
              }
            : it
        )
      );

      showToast(`Updated details for "${editTargetItem.item_name}"`);
      setEditTargetItem(null);
    } catch (e: any) {
      notify("Save Error", e?.message || "Failed to update item details.");
    } finally {
      setSavingRowData(false);
    }
  };

  // Image Upload / Preview Modal
  const handleOpenImageModal = (item: ImsStockItem) => {
    setImageModalItem(item);
    setImageUrlInput(item.item_url || "");
  };

  const handleSaveImageUrl = async () => {
    if (!imageModalItem) return;
    setSavingImage(true);
    try {
      const cleanUrl = imageUrlInput.trim();

      // 1. Update in Supabase by id
      const { error } = await supabase
        .from("items")
        .update({ item_url: cleanUrl || null, updated_at: new Date().toISOString() })
        .eq("id", imageModalItem.id);

      if (error) {
        // Fallback update by item_name
        await supabase
          .from("items")
          .update({ item_url: cleanUrl || null, updated_at: new Date().toISOString() })
          .ilike("item_name", imageModalItem.item_name.trim());
      }

      // 2. Update local state
      setStockList((prev) =>
        prev.map((it) => (it.id === imageModalItem.id ? { ...it, item_url: cleanUrl || null } : it))
      );

      // 3. Update localStorage cache
      try {
        const cached = localStorage.getItem("mahabir_cached_items");
        if (cached) {
          const parsed = JSON.parse(cached);
          const updated = parsed.map((it: any) =>
            it.id === imageModalItem.id ? { ...it, item_url: cleanUrl || null } : it
          );
          localStorage.setItem("mahabir_cached_items", JSON.stringify(updated));
        }
      } catch {}

      showToast(`Image successfully saved for "${imageModalItem.item_name}"!`);
      setImageModalItem(null);
    } catch (e: any) {
      notify("Image Save Error", e?.message || "Failed to update image URL.");
    } finally {
      setSavingImage(false);
    }
  };

  const handleRemoveImage = async () => {
    if (!imageModalItem) return;
    setSavingImage(true);
    try {
      const { error } = await supabase
        .from("items")
        .update({ item_url: null, updated_at: new Date().toISOString() })
        .eq("id", imageModalItem.id);

      if (error) {
        await supabase
          .from("items")
          .update({ item_url: null, updated_at: new Date().toISOString() })
          .ilike("item_name", imageModalItem.item_name.trim());
      }

      setStockList((prev) =>
        prev.map((it) => (it.id === imageModalItem.id ? { ...it, item_url: null } : it))
      );

      try {
        const cached = localStorage.getItem("mahabir_cached_items");
        if (cached) {
          const parsed = JSON.parse(cached);
          const updated = parsed.map((it: any) =>
            it.id === imageModalItem.id ? { ...it, item_url: null } : it
          );
          localStorage.setItem("mahabir_cached_items", JSON.stringify(updated));
        }
      } catch {}

      showToast(`Image removed for "${imageModalItem.item_name}"`);
      setImageModalItem(null);
    } catch (e: any) {
      notify("Image Error", e?.message || "Failed to remove image.");
    } finally {
      setSavingImage(false);
    }
  };

  // Compressed Image File Upload on Web (Resizes image to max 400x400 for fast saving & rendering)
  const handleWebFileUpload = (event: any) => {
    if (Platform.OS === "web" && event.target && event.target.files && event.target.files[0]) {
      const file = event.target.files[0];
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result as string;
        if (!result) return;

        // Resize and compress using HTML5 canvas
        const img = new (window as any).Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const MAX_WIDTH = 400;
          const MAX_HEIGHT = 400;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height *= MAX_WIDTH / width;
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width *= MAX_HEIGHT / height;
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL("image/jpeg", 0.8);
            setImageUrlInput(compressed);
          } else {
            setImageUrlInput(result);
          }
        };
        img.src = result;
      };
      reader.readAsDataURL(file);
    }
  };

  // Filtering & Sorting
  let filteredList = stockList;
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    filteredList = filteredList.filter(
      (it) =>
        it.item_name.toLowerCase().includes(q) ||
        (it.vendor_name && it.vendor_name.toLowerCase().includes(q)) ||
        (it.vendor_item_name && it.vendor_item_name.toLowerCase().includes(q))
    );
  }

  const sortedList = sortColumn
    ? [...filteredList].sort((a, b) => {
        let comparison = 0;
        if (sortColumn === "item_name") {
          comparison = (a.item_name || "").localeCompare(b.item_name || "");
        } else if (sortColumn === "closing_stock") {
          comparison = a.closing_stock - b.closing_stock;
        } else if (sortColumn === "in_transit") {
          comparison = a.in_transit - b.in_transit;
        } else if (sortColumn === "out_transit") {
          comparison = a.out_transit - b.out_transit;
        } else if (sortColumn === "unconfirm_ot") {
          comparison = a.unconfirm_ot - b.unconfirm_ot;
        } else if (sortColumn === "stock_36") {
          comparison = a.stock_36 - b.stock_36;
        } else if (sortColumn === "max_qty") {
          comparison = a.max_qty - b.max_qty;
        } else if (sortColumn === "min_qty") {
          comparison = a.min_qty - b.min_qty;
        }
        return sortAscending ? comparison : -comparison;
      })
    : filteredList;

  // Pagination calculation
  const totalEntries = sortedList.length;
  const effectivePageSize = pageSize === 0 ? totalEntries : pageSize;
  const totalPages = effectivePageSize > 0 ? Math.max(1, Math.ceil(totalEntries / effectivePageSize)) : 1;
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = effectivePageSize > 0 ? (safeCurrentPage - 1) * effectivePageSize : 0;
  const endIndex = effectivePageSize > 0 ? Math.min(startIndex + effectivePageSize, totalEntries) : totalEntries;
  const paginatedItems = sortedList.slice(startIndex, endIndex);

  // Pagination numbers generator
  const getPaginationNumbers = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (safeCurrentPage <= 4) {
      return [1, 2, 3, 4, 5, "...", totalPages];
    }
    if (safeCurrentPage >= totalPages - 3) {
      return [1, "...", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, "...", safeCurrentPage - 1, safeCurrentPage, safeCurrentPage + 1, "...", totalPages];
  };

  // Closing Stock Cell Background & Text Color Style (Matches Screenshot 1:1)
  const getClosingStockCellBg = (item: ImsStockItem) => {
    if (item.closing_stock === 0 && item.min_qty > 0) {
      return "#FEE2E2"; // Light Red if 0 & Min > 0
    }
    if (item.closing_stock === 0) {
      return "#FEF9C3"; // Pale Yellow if 0 & Min not set
    }
    return "#FFEDD5"; // Soft Peach / Orange if stock > 0
  };

  const getClosingStockTextColor = (item: ImsStockItem) => {
    if (item.closing_stock === 0 && item.min_qty > 0) {
      return "#991B1B";
    }
    if (item.closing_stock === 0) {
      return "#854D0E";
    }
    return "#9A3412";
  };

  // Calculate Breakdown totals for modal (supports both type & in_out)
  const breakdownTotalIn = itemTransactions
    .filter((t) => t._normType === "In")
    .reduce((sum, t) => sum + Number(t.quantity || 0), 0);
  const breakdownTotalOut = itemTransactions
    .filter((t) => t._normType === "Out")
    .reduce((sum, t) => sum + Number(t.quantity || 0), 0);
  const breakdownInCount = itemTransactions.filter(
    (t) => t._normType === "In"
  ).length;
  const breakdownOutCount = itemTransactions.filter(
    (t) => t._normType === "Out"
  ).length;

  const filteredTransactions = itemTransactions.filter((t) => {
    if (breakdownTypeFilter === "in" && t._normType !== "In") return false;
    if (breakdownTypeFilter === "out" && t._normType !== "Out") return false;

    if (
      !matchesDateFilter(
        t,
        breakdownDatePreset,
        breakdownCustomFrom,
        breakdownCustomTo
      )
    ) {
      return false;
    }

    if (breakdownSearch.trim()) {
      const q = breakdownSearch.toLowerCase().trim();
      const dateStr = formatTxDateTime(t).toLowerCase();
      const userStr = String(t.user_name || t.user_email || "").toLowerCase();
      const refStr = String(t.est_no || t.est_code || "").toLowerCase();
      const clientStr = String(t.client_name || "").toLowerCase();
      const qtyStr = String(t.quantity || "");
      const typeStr = t._normType.toLowerCase();
      if (
        !dateStr.includes(q) &&
        !userStr.includes(q) &&
        !refStr.includes(q) &&
        !clientStr.includes(q) &&
        !qtyStr.includes(q) &&
        !typeStr.includes(q)
      ) {
        return false;
      }
    }

    return true;
  });

  const filteredStartLabel =
    filteredTransactions.length > 0
      ? formatTxDateTime(filteredTransactions[filteredTransactions.length - 1])
      : "-";
  const filteredEndLabel =
    filteredTransactions.length > 0
      ? formatTxDateTime(filteredTransactions[0])
      : "-";

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Toast Feedback */}
      {toastMessage && (
        <View style={styles.toastBanner}>
          <Text style={styles.toastBannerText}>{toastMessage}</Text>
        </View>
      )}

      <ScrollView contentContainerStyle={styles.container}>
        {/* Top Header & Navigation Bar */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Text style={styles.pageTitle}>Ims Stock</Text>
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{stockList.length} Items</Text>
              </View>
            </View>
            <Text style={styles.pageSubtitle}>
              Live Synchronized Inventory Register • Click Closing Stock to View In/Out Calculation
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {/* Quick In/Out Link */}
            <TouchableOpacity
              onPress={() => router.push("/stock" as any)}
              style={styles.inOutBtn}
              activeOpacity={0.85}
            >
              <FontAwesome5 name="exchange-alt" size={11} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.inOutBtnText}>Ims In/Out</Text>
            </TouchableOpacity>

            {/* Quick QR Scanner */}
            <TouchableOpacity
              onPress={() => router.push("/qr-scaner" as any)}
              style={styles.scannerNavBtn}
              activeOpacity={0.85}
            >
              <FontAwesome5 name="qrcode" size={11} color="#7A0C2E" style={{ marginRight: 5 }} />
              <Text style={styles.scannerNavText}>QR Scanner</Text>
            </TouchableOpacity>

            {/* Back to Dashboard */}
            <TouchableOpacity
              onPress={() => router.replace("/dashboard" as any)}
              style={styles.backBtn}
              activeOpacity={0.8}
            >
              <FontAwesome5 name="arrow-left" size={11} color="#4B5563" style={{ marginRight: 5 }} />
              <Text style={styles.backText}>Dashboard</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Main Content Card (Matches Screenshot Table View) */}
        <View style={styles.tableCard}>
          {/* DataTables Controls Toolbar (Show entries, Search, Refresh, Calculate, CSV, Print, Columns) */}
          <View style={styles.toolbarRow}>
            {/* Left: Show Entries Dropdown */}
            <View style={styles.showEntriesBox}>
              <Text style={styles.showEntriesLabel}>Show</Text>
              <TouchableOpacity
                onPress={() => setShowPageSizePicker(!showPageSizePicker)}
                style={styles.pageSizeSelectBtn}
                activeOpacity={0.8}
              >
                <Text style={styles.pageSizeSelectText}>{pageSize === 0 ? "All" : pageSize}</Text>
                <FontAwesome5 name="chevron-down" size={9} color="#6B7280" style={{ marginLeft: 4 }} />
              </TouchableOpacity>
              <Text style={styles.showEntriesLabel}>entries</Text>
            </View>

            {/* Right: Search Box & Action Buttons */}
            <View style={styles.toolbarRightBox}>
              {/* Search Box */}
              <View style={styles.searchBox}>
                <Text style={styles.searchPrefix}>Search:</Text>
                <TextInput
                  style={styles.searchInput}
                  value={searchQuery}
                  onChangeText={(txt) => {
                    setSearchQuery(txt);
                    setCurrentPage(1);
                  }}
                  placeholder=""
                  placeholderTextColor="#9CA3AF"
                />
                {searchQuery ? (
                  <TouchableOpacity onPress={() => setSearchQuery("")} style={{ padding: 4 }}>
                    <FontAwesome5 name="times-circle" size={12} color="#9CA3AF" />
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Refresh Button */}
              <TouchableOpacity
                onPress={loadStockData}
                disabled={loading}
                style={styles.toolBtn}
                activeOpacity={0.8}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#374151" />
                ) : (
                  <>
                    <FontAwesome5 name="sync-alt" size={11} color="#374151" style={{ marginRight: 5 }} />
                    <Text style={styles.toolBtnText}>Refresh</Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Calculate Button */}
              <TouchableOpacity
                onPress={handleRecalculateAndSyncAll}
                disabled={recalculating}
                style={styles.toolBtn}
                activeOpacity={0.8}
              >
                {recalculating ? (
                  <ActivityIndicator size="small" color="#374151" />
                ) : (
                  <>
                    <FontAwesome5 name="calculator" size={11} color="#374151" style={{ marginRight: 5 }} />
                    <Text style={styles.toolBtnText}>Calculate</Text>
                  </>
                )}
              </TouchableOpacity>

              {/* CSV Export Button */}
              <TouchableOpacity onPress={handleExportCsv} style={styles.toolBtn} activeOpacity={0.8}>
                <FontAwesome5 name="file-csv" size={11} color="#374151" style={{ marginRight: 5 }} />
                <Text style={styles.toolBtnText}>CSV</Text>
              </TouchableOpacity>

              {/* Print Button */}
              <TouchableOpacity onPress={handlePrint} style={styles.toolBtn} activeOpacity={0.8}>
                <FontAwesome5 name="print" size={11} color="#374151" style={{ marginRight: 5 }} />
                <Text style={styles.toolBtnText}>Print</Text>
              </TouchableOpacity>

              {/* Columns Visibility Button */}
              <TouchableOpacity
                onPress={() => setShowColumnModal(true)}
                style={[styles.toolBtn, styles.columnsBtnActive]}
                activeOpacity={0.8}
              >
                <FontAwesome5 name="columns" size={11} color="#374151" style={{ marginRight: 5 }} />
                <Text style={styles.toolBtnText}>Columns</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Page Size Dropdown Modal */}
          {showPageSizePicker && (
            <View style={styles.pageSizeDropdown}>
              {[10, 25, 50, 100, 0].map((size) => (
                <TouchableOpacity
                  key={size}
                  onPress={() => {
                    setPageSize(size);
                    setCurrentPage(1);
                    setShowPageSizePicker(false);
                  }}
                  style={[styles.pageSizeOption, pageSize === size && styles.pageSizeOptionActive]}
                >
                  <Text style={[styles.pageSizeOptionText, pageSize === size && styles.pageSizeOptionTextActive]}>
                    {size === 0 ? "All Entries" : `${size} entries`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Printable & Interactive Table Section */}
          <View nativeID="ims-printable-area" style={{ width: "100%" }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={true}
              contentContainerStyle={{ minWidth: "100%" }}
            >
              <View style={styles.tableContainer}>
                {/* Table Header Row */}
                <View style={styles.tableHeaderRow}>
                  {COLUMNS_CONFIG.map((col) => {
                    if (!colVisibility[col.key]) return null;

                    const isSorted = sortColumn === col.key;
                    return (
                      <TouchableOpacity
                        key={col.key}
                        onPress={() => handleHeaderSort(col.key)}
                        style={[styles.thCell, { minWidth: col.minWidth, flex: col.key === "item_name" ? 2 : 1 }]}
                        activeOpacity={col.key === "image" ? 1 : 0.7}
                      >
                        <Text style={styles.thText}>{col.label}</Text>
                        {col.key !== "image" && (
                          <View style={styles.sortIconBox}>
                            <FontAwesome5
                              name={
                                isSorted
                                  ? sortAscending
                                    ? "sort-up"
                                    : "sort-down"
                                  : "sort"
                              }
                              size={11}
                              color={isSorted ? "#111827" : "#CBD5E1"}
                            />
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Table Body */}
                {loading ? (
                  <View style={styles.loadingBox}>
                    <ActivityIndicator size="large" color="#7A0C2E" />
                    <Text style={styles.loadingText}>Loading Inventory Data...</Text>
                  </View>
                ) : paginatedItems.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <FontAwesome5 name="inbox" size={32} color="#CBD5E1" />
                    <Text style={styles.emptyText}>
                      {searchQuery ? "Koi matching item nahi mila." : "Database mein abhi koi items nahi hain."}
                    </Text>
                  </View>
                ) : (
                  paginatedItems.map((item, idx) => {
                    return (
                      <View
                        key={item.id || idx}
                        style={[styles.trRow, idx % 2 === 1 && styles.trRowEven]}
                      >
                        {/* Item Name */}
                        {colVisibility.item_name && (
                          <TouchableOpacity
                            onPress={() => handleOpenEditRow(item)}
                            style={[styles.tdCell, { minWidth: 260, flex: 2 }]}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.tdItemNameText}>{item.item_name}</Text>
                            {item.vendor_name ? (
                              <Text style={styles.tdVendorText}>{item.vendor_name}</Text>
                            ) : null}
                          </TouchableOpacity>
                        )}

                        {/* Closing Stock (Clickable to view exact In/Out calculation breakdown) */}
                        {colVisibility.closing_stock && (
                          <TouchableOpacity
                            onPress={() => handleOpenStockBreakdown(item)}
                            style={[
                              styles.tdCell,
                              styles.closingStockCell,
                              { minWidth: 120, backgroundColor: getClosingStockCellBg(item) },
                            ]}
                            activeOpacity={0.75}
                          >
                            <View style={styles.closingStockInnerBox}>
                              <Text
                                style={[
                                  styles.tdClosingStockText,
                                  { color: getClosingStockTextColor(item) },
                                ]}
                              >
                                {item.closing_stock}
                              </Text>
                              <FontAwesome5
                                name="info-circle"
                                size={10}
                                color={getClosingStockTextColor(item)}
                                style={{ opacity: 0.6, marginLeft: 4 }}
                              />
                            </View>
                          </TouchableOpacity>
                        )}

                        {/* In Transit */}
                        {colVisibility.in_transit && (
                          <View style={[styles.tdCell, { minWidth: 100 }]}>
                            <Text style={styles.tdNumText}>{item.in_transit}</Text>
                          </View>
                        )}

                        {/* Out Transit */}
                        {colVisibility.out_transit && (
                          <View style={[styles.tdCell, { minWidth: 100 }]}>
                            <Text style={styles.tdNumText}>{item.out_transit}</Text>
                          </View>
                        )}

                        {/* Unconfirm OT */}
                        {colVisibility.unconfirm_ot && (
                          <View style={[styles.tdCell, { minWidth: 120 }]}>
                            <Text style={styles.tdNumText}>{item.unconfirm_ot}</Text>
                          </View>
                        )}

                        {/* Stock 36 */}
                        {colVisibility.stock_36 && (
                          <View style={[styles.tdCell, { minWidth: 100 }]}>
                            <Text style={styles.tdNumText}>{item.stock_36}</Text>
                          </View>
                        )}

                        {/* Max */}
                        {colVisibility.max_qty && (
                          <TouchableOpacity
                            onPress={() => handleOpenEditRow(item)}
                            style={[styles.tdCell, { minWidth: 80 }]}
                            activeOpacity={0.7}
                          >
                            <Text style={styles.tdNumText}>
                              {item.max_qty > 0 ? item.max_qty : ""}
                            </Text>
                          </TouchableOpacity>
                        )}

                        {/* Min */}
                        {colVisibility.min_qty && (
                          <TouchableOpacity
                            onPress={() => handleOpenEditRow(item)}
                            style={[styles.tdCell, { minWidth: 80 }]}
                            activeOpacity={0.7}
                          >
                            <Text style={styles.tdNumText}>
                              {item.min_qty > 0 ? item.min_qty : ""}
                            </Text>
                          </TouchableOpacity>
                        )}

                        {/* Image Thumbnail / Upload Button */}
                        {colVisibility.image && (
                          <View style={[styles.tdCell, styles.tdImageCell, { minWidth: 90 }]}>
                            {item.item_url ? (
                              <TouchableOpacity
                                onPress={() => handleOpenImageModal(item)}
                                style={styles.thumbWrap}
                                activeOpacity={0.8}
                              >
                                <Image
                                  source={{ uri: item.item_url }}
                                  style={styles.cellThumbImage}
                                  resizeMode="cover"
                                />
                              </TouchableOpacity>
                            ) : (
                              <TouchableOpacity
                                onPress={() => handleOpenImageModal(item)}
                                style={styles.uploadCellBtn}
                                activeOpacity={0.7}
                              >
                                <Text style={styles.uploadCellText}>Upload</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })
                )}
              </View>
            </ScrollView>
          </View>

          {/* Bottom Pagination Bar */}
          <View style={styles.paginationRow}>
            {/* Left: Showing 1 to 10 of 1,268 entries */}
            <Text style={styles.showingText}>
              Showing {totalEntries === 0 ? 0 : startIndex + 1} to {endIndex} of{" "}
              {totalEntries.toLocaleString()} entries
            </Text>

            {/* Right: Page Buttons */}
            <View style={styles.pageButtonsRow}>
              {/* Previous */}
              <TouchableOpacity
                onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safeCurrentPage <= 1}
                style={[
                  styles.pageBtn,
                  styles.pagePrevNextBtn,
                  safeCurrentPage <= 1 && styles.pageBtnDisabled,
                ]}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.pageBtnText,
                    safeCurrentPage <= 1 && styles.pageBtnTextDisabled,
                  ]}
                >
                  Previous
                </Text>
              </TouchableOpacity>

              {/* Numbered Pages */}
              {getPaginationNumbers().map((pageNum, pIdx) => {
                const isActive = pageNum === safeCurrentPage;
                const isDots = pageNum === "...";

                return (
                  <TouchableOpacity
                    key={pIdx}
                    onPress={() => typeof pageNum === "number" && setCurrentPage(pageNum)}
                    disabled={isDots}
                    style={[
                      styles.pageBtn,
                      isActive && styles.pageBtnActive,
                      isDots && styles.pageBtnDots,
                    ]}
                    activeOpacity={isDots ? 1 : 0.7}
                  >
                    <Text style={[styles.pageBtnText, isActive && styles.pageBtnTextActive]}>
                      {pageNum}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              {/* Next */}
              <TouchableOpacity
                onPress={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage >= totalPages || totalPages <= 1}
                style={[
                  styles.pageBtn,
                  styles.pagePrevNextBtn,
                  (safeCurrentPage >= totalPages || totalPages <= 1) && styles.pageBtnDisabled,
                ]}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.pageBtnText,
                    (safeCurrentPage >= totalPages || totalPages <= 1) && styles.pageBtnTextDisabled,
                  ]}
                >
                  Next
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Closing Stock In/Out Calculation Breakdown Modal */}
      <Modal visible={breakdownTargetItem !== null} animationType="fade" transparent>
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.breakdownModalCard}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <FontAwesome5 name="calculator" size={14} color="#7A0C2E" />
                  <Text style={styles.modalTitle}>Stock Calculation Breakdown</Text>
                </View>
                <Text style={styles.breakdownItemName} numberOfLines={1}>
                  {breakdownTargetItem?.item_name}
                </Text>
                {breakdownTargetItem?.vendor_name ? (
                  <Text style={styles.breakdownItemVendor}>
                    Vendor: {breakdownTargetItem.vendor_name}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity onPress={() => setBreakdownTargetItem(null)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* KPI Cards: Total In, Total Out, Calculated Closing Stock */}
            <View style={styles.breakdownKpiRow}>
              {/* Total In */}
              <View style={[styles.breakdownKpiCard, { backgroundColor: "#F0FDF4", borderColor: "#BBF7D0" }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <FontAwesome5 name="arrow-down" size={11} color="#15803D" />
                  <Text style={[styles.breakdownKpiLabel, { color: "#15803D" }]}>TOTAL IN</Text>
                </View>
                <Text style={[styles.breakdownKpiValue, { color: "#15803D" }]}>
                  +{breakdownTotalIn}
                </Text>
                <Text style={styles.breakdownKpiSub}>{breakdownInCount} entries</Text>
              </View>

              {/* Total Out */}
              <View style={[styles.breakdownKpiCard, { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <FontAwesome5 name="arrow-up" size={11} color="#DC2626" />
                  <Text style={[styles.breakdownKpiLabel, { color: "#DC2626" }]}>TOTAL OUT</Text>
                </View>
                <Text style={[styles.breakdownKpiValue, { color: "#DC2626" }]}>
                  -{breakdownTotalOut}
                </Text>
                <Text style={styles.breakdownKpiSub}>{breakdownOutCount} entries</Text>
              </View>

              {/* Net Closing Stock */}
              <View style={[styles.breakdownKpiCard, { backgroundColor: "#FFF7ED", borderColor: "#FED7AA" }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <FontAwesome5 name="layer-group" size={11} color="#9A3412" />
                  <Text style={[styles.breakdownKpiLabel, { color: "#9A3412" }]}>CLOSING STOCK</Text>
                </View>
                <Text style={[styles.breakdownKpiValue, { color: "#9A3412" }]}>
                  {breakdownTargetItem?.closing_stock}
                </Text>
                <Text style={styles.breakdownKpiSub}>Net Active Units</Text>
              </View>
            </View>

            {/* Formula Banner */}
            <View style={styles.formulaBanner}>
              <Text style={styles.formulaBannerText}>
                Calculation: Total IN (+{breakdownTotalIn}) − Total OUT (-{breakdownTotalOut}) ={" "}
                <Text style={{ fontWeight: "800", color: "#7A0C2E" }}>
                  {Math.max(0, breakdownTotalIn - breakdownTotalOut)} units
                </Text>
              </Text>
            </View>

            {/* Transaction Filter Tabs, Date Filter & Search */}
            <View style={{ gap: 8, marginBottom: 10 }}>
              <View style={styles.breakdownFilterRow}>
                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                  <Text style={styles.breakdownSectionTitle}>Matched Transactions Log</Text>
                  <View style={styles.rangeMetaPill}>
                    <Text style={styles.rangeMetaText}>
                      Start: {filteredStartLabel} • End: {filteredEndLabel}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: "row", gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => setBreakdownTypeFilter("all")}
                    style={[
                      styles.txFilterPill,
                      breakdownTypeFilter === "all" && styles.txFilterPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.txFilterPillText,
                        breakdownTypeFilter === "all" && styles.txFilterPillTextActive,
                      ]}
                    >
                      All ({itemTransactions.length})
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setBreakdownTypeFilter("in")}
                    style={[
                      styles.txFilterPill,
                      breakdownTypeFilter === "in" && styles.txFilterPillInActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.txFilterPillText,
                        breakdownTypeFilter === "in" && styles.txFilterPillTextActive,
                      ]}
                    >
                      IN ({breakdownInCount})
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setBreakdownTypeFilter("out")}
                    style={[
                      styles.txFilterPill,
                      breakdownTypeFilter === "out" && styles.txFilterPillOutActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.txFilterPillText,
                        breakdownTypeFilter === "out" && styles.txFilterPillTextActive,
                      ]}
                    >
                      OUT ({breakdownOutCount})
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Search Bar inside Breakdown Modal */}
              <View style={styles.breakdownSearchBox}>
                <FontAwesome5
                  name="search"
                  size={12}
                  color="#9CA3AF"
                  style={{ marginRight: 8 }}
                />
                <TextInput
                  style={styles.breakdownSearchInput}
                  placeholder="Search user, est no / S/N, client, date, qty..."
                  placeholderTextColor="#9CA3AF"
                  value={breakdownSearch}
                  onChangeText={setBreakdownSearch}
                />
                {breakdownSearch ? (
                  <TouchableOpacity onPress={() => setBreakdownSearch("")}>
                    <FontAwesome5 name="times-circle" size={13} color="#9CA3AF" />
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Date Filter inside Breakdown Modal */}
              <DateFilterBar
                preset={breakdownDatePreset}
                onChangePreset={setBreakdownDatePreset}
                customFrom={breakdownCustomFrom}
                customTo={breakdownCustomTo}
                onChangeCustomFrom={setBreakdownCustomFrom}
                onChangeCustomTo={setBreakdownCustomTo}
              />
            </View>

            {/* Transaction Table / List */}
            {breakdownLoading ? (
              <View style={{ paddingVertical: 30, alignItems: "center" }}>
                <ActivityIndicator size="small" color="#7A0C2E" />
                <Text style={{ fontSize: 12, color: "#6B7280", marginTop: 6 }}>
                  Entries fetch ho rahi hain...
                </Text>
              </View>
            ) : filteredTransactions.length === 0 ? (
              <View style={styles.emptyBreakdownBox}>
                <FontAwesome5 name="receipt" size={28} color="#D1D5DB" />
                <Text style={styles.emptyBreakdownText}>
                  {itemTransactions.length === 0
                    ? "Is item ke liye koi In/Out transaction record nahi mila. Closing stock initial master value se liya gaya hai."
                    : "Filter ke mutabiq koi entry nahi hai."}
                </Text>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 280 }}>
                <ScrollView horizontal showsHorizontalScrollIndicator>
                  <View style={[styles.txTableContainer, { minWidth: 740 }]}>
                    {/* Table Header */}
                    <View style={styles.txTableHeader}>
                      <Text style={[styles.txThText, { width: 155 }]}>Timestamp</Text>
                      <Text style={[styles.txThText, { width: 68, textAlign: "center" }]}>In/Out</Text>
                      <Text style={[styles.txThText, { width: 70, textAlign: "right" }]}>Qty</Text>
                      <Text style={[styles.txThText, { width: 105, textAlign: "center" }]}>Closing Stock</Text>
                      <Text style={[styles.txThText, { width: 130 }]}>User</Text>
                      <Text style={[styles.txThText, { width: 110 }]}>Est No / S/N</Text>
                      <Text style={[styles.txThText, { width: 140 }]}>Client</Text>
                    </View>

                    {/* Table Rows (Today / Newest first, Oldest below) */}
                    {filteredTransactions.map((tx, tIdx) => {
                      const isIn = tx._normType === "In";
                      const dateFormatted = formatTxDateTime(tx);
                      const loggedBy = tx.user_name || tx.user_email || "System";
                      const refInfo = tx.est_no || tx.est_code || "-";
                      const clientInfo = tx.client_name || "-";

                      return (
                        <View
                          key={tx.id || tIdx}
                          style={[styles.txTableRow, tIdx % 2 === 1 && styles.txTableRowEven]}
                        >
                          <Text style={[styles.txTdText, { width: 155 }]}>{dateFormatted}</Text>
                          <View style={{ width: 68, alignItems: "center" }}>
                            <View
                              style={[
                                styles.typeBadge,
                                isIn ? styles.typeBadgeIn : styles.typeBadgeOut,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.typeBadgeText,
                                  isIn ? styles.typeBadgeTextIn : styles.typeBadgeTextOut,
                                ]}
                              >
                                {isIn ? "In" : "Out"}
                              </Text>
                            </View>
                          </View>
                          <Text
                            style={[
                              styles.txTdText,
                              {
                                width: 70,
                                textAlign: "right",
                                fontWeight: "700",
                                color: isIn ? "#15803D" : "#DC2626",
                              },
                            ]}
                          >
                            {isIn ? `+${tx.quantity}` : `-${tx.quantity}`}
                          </Text>
                          <View style={styles.txClosingCell}>
                            <Text style={styles.txClosingCellText}>
                              {tx._runningClosing}
                            </Text>
                          </View>
                          <Text style={[styles.txTdText, { width: 130 }]} numberOfLines={1}>
                            {loggedBy}
                          </Text>
                          <Text style={[styles.txTdText, { width: 110 }]} numberOfLines={1}>
                            {refInfo}
                          </Text>
                          <Text style={[styles.txTdText, { width: 140 }]} numberOfLines={1}>
                            {clientInfo}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </ScrollView>
              </ScrollView>
            )}

            {/* Modal Footer Actions */}
            <View style={styles.breakdownModalFooter}>
              <TouchableOpacity
                onPress={() => {
                  setBreakdownTargetItem(null);
                  router.push("/stock" as any);
                }}
                style={styles.addStockEntryBtn}
                activeOpacity={0.8}
              >
                <FontAwesome5 name="plus-circle" size={12} color="#FFFFFF" style={{ marginRight: 6 }} />
                <Text style={styles.addStockEntryText}>Add In/Out Entry</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setBreakdownTargetItem(null)}
                style={styles.breakdownCloseBtn}
                activeOpacity={0.8}
              >
                <Text style={styles.breakdownCloseText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Column Visibility Selector Modal */}
      <Modal visible={showColumnModal} animationType="fade" transparent>
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.columnModalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Customize Columns</Text>
                <Text style={styles.modalSubTitle}>
                  Select columns to display or include in printout
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowColumnModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* Checkboxes List */}
            <View style={styles.columnCheckGrid}>
              {COLUMNS_CONFIG.map((col) => {
                const isChecked = colVisibility[col.key];
                return (
                  <TouchableOpacity
                    key={col.key}
                    onPress={() => toggleColumn(col.key)}
                    style={[styles.colCheckRow, isChecked && styles.colCheckRowActive]}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.checkboxSquare, isChecked && styles.checkboxSquareActive]}>
                      {isChecked && <FontAwesome5 name="check" size={10} color="#FFFFFF" />}
                    </View>
                    <Text style={[styles.colCheckLabel, isChecked && styles.colCheckLabelActive]}>
                      {col.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Quick Actions */}
            <View style={styles.colModalActions}>
              <TouchableOpacity
                onPress={() => resetColumns(true)}
                style={styles.colActionSubBtn}
              >
                <Text style={styles.colActionSubBtnText}>Show All</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => resetColumns(false)}
                style={styles.colActionSubBtn}
              >
                <Text style={styles.colActionSubBtnText}>Reset Default</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setShowColumnModal(false)}
                style={styles.colActionDoneBtn}
              >
                <Text style={styles.colActionDoneText}>Apply & Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Edit Item Details (Min, Max, Stock 36, Transit) Modal */}
      <Modal visible={editTargetItem !== null} animationType="fade" transparent>
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.editRowModalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.modalTitle}>Edit Item Data</Text>
                <Text style={styles.modalSubTitle} numberOfLines={1}>
                  {editTargetItem?.item_name}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setEditTargetItem(null)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 12 }}>
              <View style={styles.formRowTwo}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Min Qty (Threshold)</Text>
                  <TextInput
                    style={styles.formInput}
                    value={editMinInput}
                    onChangeText={setEditMinInput}
                    placeholder="e.g. 10"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Max Qty (Ceiling)</Text>
                  <TextInput
                    style={styles.formInput}
                    value={editMaxInput}
                    onChangeText={setEditMaxInput}
                    placeholder="e.g. 50"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
              </View>

              <View style={styles.formRowTwo}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Stock 36</Text>
                  <TextInput
                    style={styles.formInput}
                    value={editStock36Input}
                    onChangeText={setEditStock36Input}
                    placeholder="0"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Unconfirm OT</Text>
                  <TextInput
                    style={styles.formInput}
                    value={editUnconfirmOtInput}
                    onChangeText={setEditUnconfirmOtInput}
                    placeholder="0"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
              </View>

              <View style={styles.formRowTwo}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>In Transit</Text>
                  <TextInput
                    style={styles.formInput}
                    value={editInTransitInput}
                    onChangeText={setEditInTransitInput}
                    placeholder="0"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Out Transit</Text>
                  <TextInput
                    style={styles.formInput}
                    value={editOutTransitInput}
                    onChangeText={setEditOutTransitInput}
                    placeholder="0"
                    keyboardType="numeric"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                onPress={() => setEditTargetItem(null)}
                style={styles.modalCancelBtn}
                disabled={savingRowData}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSaveRowData}
                style={styles.modalSaveBtn}
                disabled={savingRowData}
              >
                {savingRowData ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSaveText}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Image Upload / Preview Modal (Direct File Upload & Supabase Persistence) */}
      <Modal visible={imageModalItem !== null} animationType="fade" transparent>
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.imageModalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.modalTitle}>Item Image</Text>
                <Text style={styles.modalSubTitle} numberOfLines={1}>
                  {imageModalItem?.item_name}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setImageModalItem(null)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* Current Image Preview */}
            <View style={styles.imagePreviewWrapper}>
              {imageUrlInput ? (
                <Image
                  source={{ uri: imageUrlInput }}
                  style={styles.largePreviewImage}
                  resizeMode="contain"
                />
              ) : (
                <View style={styles.noImagePlaceholder}>
                  <FontAwesome5 name="image" size={36} color="#D1D5DB" />
                  <Text style={styles.noImagePlaceholderText}>No image assigned</Text>
                </View>
              )}
            </View>

            {/* File Upload Button (Web) */}
            {Platform.OS === "web" && (
              <View style={{ marginTop: 12 }}>
                <input
                  id="ims-image-file-input"
                  type="file"
                  accept="image/*"
                  onChange={handleWebFileUpload}
                  style={{ display: "none" }}
                />
                <TouchableOpacity
                  onPress={() => {
                    const input = document.getElementById("ims-image-file-input");
                    if (input) input.click();
                  }}
                  style={styles.chooseFileBtn}
                  activeOpacity={0.8}
                >
                  <FontAwesome5 name="folder-open" size={13} color="#7A0C2E" style={{ marginRight: 6 }} />
                  <Text style={styles.chooseFileBtnText}>Choose Image from PC / Phone</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* URL Input */}
            <View style={{ marginTop: 10 }}>
              <Text style={styles.inputLabel}>Or Enter Direct Image URL:</Text>
              <TextInput
                style={styles.formInput}
                value={imageUrlInput.startsWith("data:") ? "[Image file loaded]" : imageUrlInput}
                onChangeText={(txt) => setImageUrlInput(txt)}
                placeholder="https://example.com/item.jpg"
                placeholderTextColor="#9CA3AF"
              />
            </View>

            {/* Actions */}
            <View style={styles.modalActionsRow}>
              {imageModalItem?.item_url ? (
                <TouchableOpacity
                  onPress={handleRemoveImage}
                  style={styles.removeImageBtn}
                  disabled={savingImage}
                >
                  <Text style={styles.removeImageText}>Remove</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                onPress={() => setImageModalItem(null)}
                style={styles.modalCancelBtn}
                disabled={savingImage}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSaveImageUrl}
                style={styles.modalSaveBtn}
                disabled={savingImage}
              >
                {savingImage ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSaveText}>Save Image</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F3F4F6",
  },
  container: {
    padding: 16,
    width: "100%",
    maxWidth: 1600,
    alignSelf: "center",
  },
  toastBanner: {
    backgroundColor: "#15803D",
    paddingVertical: 9,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  toastBannerText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },

  // Header
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
    flexWrap: "wrap",
    gap: 12,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  countBadge: {
    backgroundColor: "#FCE7EB",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  pageSubtitle: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },

  inOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
  },
  inOutBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  scannerNavBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#FCE7EB",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
  },
  scannerNavText: {
    color: "#7A0C2E",
    fontSize: 12,
    fontWeight: "700",
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
  },
  backText: {
    color: "#4B5563",
    fontSize: 12,
    fontWeight: "600",
  },

  // Table Card
  tableCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000000",
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
    padding: 14,
    position: "relative",
  },

  // Toolbar Row (DataTables Style)
  toolbarRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
    flexWrap: "wrap",
    gap: 10,
  },
  showEntriesBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  showEntriesLabel: {
    fontSize: 13,
    color: "#374151",
    fontWeight: "500",
  },
  pageSizeSelectBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  pageSizeSelectText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  pageSizeDropdown: {
    position: "absolute",
    top: 50,
    left: 60,
    backgroundColor: "#FFFFFF",
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
    zIndex: 100,
    minWidth: 110,
  },
  pageSizeOption: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  pageSizeOptionActive: {
    backgroundColor: "#FDF2F4",
  },
  pageSizeOptionText: {
    fontSize: 12,
    color: "#374151",
  },
  pageSizeOptionTextActive: {
    fontWeight: "700",
    color: "#7A0C2E",
  },

  toolbarRightBox: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginRight: 4,
  },
  searchPrefix: {
    fontSize: 13,
    color: "#4B5563",
    marginRight: 6,
    fontWeight: "500",
  },
  searchInput: {
    fontSize: 13,
    color: "#111827",
    minWidth: 140,
    paddingVertical: 2,
  },

  toolBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  toolBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#374151",
  },
  columnsBtnActive: {
    backgroundColor: "#F3F4F6",
    borderColor: "#9CA3AF",
  },

  // Table
  tableContainer: {
    width: "100%",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 4,
    overflow: "hidden",
  },
  tableHeaderRow: {
    flexDirection: "row",
    backgroundColor: "#F9FAFB",
    borderBottomWidth: 2,
    borderBottomColor: "#E5E7EB",
    alignItems: "center",
  },
  thCell: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRightWidth: 1,
    borderRightColor: "#E5E7EB",
  },
  thText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#111827",
  },
  sortIconBox: {
    marginLeft: 4,
  },

  // Table Rows
  trRow: {
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    alignItems: "center",
  },
  trRowEven: {
    backgroundColor: "#FBFBFB",
  },
  tdCell: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    justifyContent: "center",
    borderRightWidth: 1,
    borderRightColor: "#E5E7EB",
  },
  tdItemNameText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  tdVendorText: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
  },

  // Closing Stock Cell (Colored as in screenshot & clickable)
  closingStockCell: {
    alignItems: "center",
    justifyContent: "center",
  },
  closingStockInnerBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  tdClosingStockText: {
    fontSize: 14,
    fontWeight: "800",
    textAlign: "center",
  },
  tdNumText: {
    fontSize: 13,
    color: "#111827",
    textAlign: "center",
    fontWeight: "500",
  },

  // Image Cell
  tdImageCell: {
    alignItems: "center",
    justifyContent: "center",
  },
  thumbWrap: {
    width: 38,
    height: 38,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  cellThumbImage: {
    width: "100%",
    height: "100%",
  },
  uploadCellBtn: {
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  uploadCellText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#4B5563",
  },

  // Empty & Loading
  loadingBox: {
    paddingVertical: 40,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  loadingText: {
    fontSize: 13,
    color: "#6B7280",
  },
  emptyBox: {
    paddingVertical: 40,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    color: "#6B7280",
  },

  // Pagination Footer Row
  paginationRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 14,
    flexWrap: "wrap",
    gap: 10,
  },
  showingText: {
    fontSize: 13,
    color: "#4B5563",
  },
  pageButtonsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  pageBtn: {
    minWidth: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 4,
    backgroundColor: "#FFFFFF",
  },
  pagePrevNextBtn: {
    paddingHorizontal: 10,
  },
  pageBtnActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  pageBtnDots: {
    borderWidth: 0,
    backgroundColor: "transparent",
  },
  pageBtnDisabled: {
    opacity: 0.4,
  },
  pageBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#374151",
  },
  pageBtnTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  pageBtnTextDisabled: {
    color: "#9CA3AF",
  },

  // Modals Overlay
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 16,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#111827",
  },
  modalSubTitle: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },

  // Breakdown Modal
  breakdownModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 18,
    maxWidth: 840,
    maxHeight: "92%",
    width: "100%",
    alignSelf: "center",
  },
  breakdownItemName: {
    fontSize: 14,
    fontWeight: "700",
    color: "#7A0C2E",
    marginTop: 2,
  },
  breakdownItemVendor: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 1,
  },
  breakdownKpiRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 12,
  },
  breakdownKpiCard: {
    flex: 1,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  breakdownKpiLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  breakdownKpiValue: {
    fontSize: 20,
    fontWeight: "900",
    marginTop: 2,
  },
  breakdownKpiSub: {
    fontSize: 10,
    color: "#6B7280",
    marginTop: 1,
  },
  formulaBanner: {
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#FCE7EB",
    marginBottom: 12,
  },
  formulaBannerText: {
    fontSize: 12,
    color: "#374151",
    fontWeight: "600",
    textAlign: "center",
  },
  breakdownFilterRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  rangeMetaPill: {
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  rangeMetaText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#4B5563",
  },
  breakdownSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 36,
  },
  breakdownSearchInput: {
    flex: 1,
    fontSize: 12,
    color: "#111827",
    paddingVertical: 0,
  },
  txClosingCell: {
    width: 105,
    backgroundColor: "#ECFDF5",
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: 4,
  },
  txClosingCellText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#065F46",
  },
  breakdownSectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#111827",
  },
  txFilterPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: "#F3F4F6",
  },
  txFilterPillActive: {
    backgroundColor: "#1F2937",
  },
  txFilterPillInActive: {
    backgroundColor: "#15803D",
  },
  txFilterPillOutActive: {
    backgroundColor: "#DC2626",
  },
  txFilterPillText: {
    fontSize: 11,
    color: "#4B5563",
    fontWeight: "600",
  },
  txFilterPillTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  emptyBreakdownBox: {
    paddingVertical: 26,
    alignItems: "center",
    gap: 6,
  },
  emptyBreakdownText: {
    fontSize: 12,
    color: "#6B7280",
    textAlign: "center",
    maxWidth: 400,
  },
  txTableContainer: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 6,
    overflow: "hidden",
  },
  txTableHeader: {
    flexDirection: "row",
    backgroundColor: "#F9FAFB",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  txThText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#4B5563",
  },
  txTableRow: {
    flexDirection: "row",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
    alignItems: "center",
  },
  txTableRowEven: {
    backgroundColor: "#FAFAFA",
  },
  txTdText: {
    fontSize: 12,
    color: "#111827",
  },
  typeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  typeBadgeIn: {
    backgroundColor: "#DCFCE7",
  },
  typeBadgeOut: {
    backgroundColor: "#FEE2E2",
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: "800",
  },
  typeBadgeTextIn: {
    color: "#15803D",
  },
  typeBadgeTextOut: {
    color: "#DC2626",
  },
  breakdownModalFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 8,
    marginTop: 14,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    paddingTop: 12,
  },
  addStockEntryBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
  },
  addStockEntryText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  breakdownCloseBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6,
    backgroundColor: "#F3F4F6",
  },
  breakdownCloseText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#374151",
  },

  // Column Visibility Modal
  columnModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 20,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  columnCheckGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginVertical: 14,
  },
  colCheckRow: {
    flexDirection: "row",
    alignItems: "center",
    width: "48%",
    backgroundColor: "#F9FAFB",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  colCheckRowActive: {
    borderColor: "#7A0C2E",
    backgroundColor: "#FFF8F9",
  },
  checkboxSquare: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#9CA3AF",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  checkboxSquareActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  colCheckLabel: {
    fontSize: 13,
    color: "#374151",
    fontWeight: "500",
  },
  colCheckLabelActive: {
    fontWeight: "700",
    color: "#7A0C2E",
  },
  colModalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    paddingTop: 12,
  },
  colActionSubBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 6,
    backgroundColor: "#F3F4F6",
  },
  colActionSubBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#374151",
  },
  colActionDoneBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6,
    backgroundColor: "#7A0C2E",
  },
  colActionDoneText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },

  // Edit Row Modal
  editRowModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 20,
    maxWidth: 500,
    width: "100%",
    alignSelf: "center",
  },
  formRowTwo: {
    flexDirection: "row",
    gap: 12,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#374151",
    marginBottom: 4,
  },
  formInput: {
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    color: "#111827",
  },
  modalActionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    paddingTop: 12,
  },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: "#F3F4F6",
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: "center",
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#374151",
  },
  modalSaveBtn: {
    flex: 1,
    backgroundColor: "#7A0C2E",
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: "center",
  },
  modalSaveText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },

  // Image Modal
  imageModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 20,
    maxWidth: 440,
    width: "100%",
    alignSelf: "center",
  },
  imagePreviewWrapper: {
    height: 200,
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  largePreviewImage: {
    width: "100%",
    height: "100%",
  },
  noImagePlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  noImagePlaceholderText: {
    fontSize: 12,
    color: "#9CA3AF",
  },
  chooseFileBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#FCE7EB",
    paddingVertical: 9,
    borderRadius: 6,
  },
  chooseFileBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  removeImageBtn: {
    backgroundColor: "#FEE2E2",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: "center",
  },
  removeImageText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#DC2626",
  },
});
