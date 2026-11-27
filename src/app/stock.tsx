import { useRouter, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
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
  type DateFilterPreset,
  fetchAllStockTransactions,
  formatTxDateTime,
  getRawTxDateString,
  insertStockTransactionSchemaSafe,
  matchesDateFilter,
  normalizeTxType,
  parseTxTimestamp,
  updateItemStockSchemaSafe,
} from "../utils/stock-db";

type ItemMaster = {
  item_code: string;
  item_name: string;
  current_stock: number;
  in_transit: number;
  out_transit: number;
};

type EntryRow = {
  id: string;
  selectedItem: ItemMaster | null;
  quantity: string;
  type: "In" | "Out";
};

export type TransactionHistory = {
  id: string;
  created_at: string;
  timestamp?: string;
  entry_date?: string;
  date?: string;
  item_name: string;
  item_code?: string;
  type: "In" | "Out";
  in_out?: string;
  quantity: number;
  user_email?: string;
  user_name?: string;
  est_code?: string;
  est_no?: string;
  client_name?: string;
  previous_stock?: number;
  new_stock?: number;
  remarks?: string;
};

export type SortOption = "newest" | "oldest" | "z_to_a" | "a_to_z" | "qty_desc";

export default function StockInOutScreen() {
  const router = useRouter();

  const [itemsList, setItemsList] = useState<ItemMaster[]>([]);
  const [history, setHistory] = useState<TransactionHistory[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [datePreset, setDatePreset] = useState<DateFilterPreset>("all");
  const [customFromDate, setCustomFromDate] = useState("");
  const [customToDate, setCustomToDate] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOption>("newest");
  const [typeFilter, setTypeFilter] = useState<"all" | "In" | "Out">("all");
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(50);
  const [deleteModalItem, setDeleteModalItem] = useState<TransactionHistory | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [currentUserEmail, setCurrentUserEmail] = useState("Unknown");

  // Multi-row entry state
  const [rows, setRows] = useState<EntryRow[]>([
    { id: "1", selectedItem: null, quantity: "", type: "In" },
  ]);

  // Modal selector state
  const [activeRowIdForSelect, setActiveRowIdForSelect] = useState<
    string | null
  >(null);
  const [modalSearch, setModalSearch] = useState("");

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  const fetchHistory = useCallback(async (showLoading = false) => {
    if (showLoading) setLoadingHistory(true);
    try {
      // Fetch ALL records (paginated beyond 1000-row limit) & normalize App + Sheet columns
      const { data, error } = await fetchAllStockTransactions(supabase);

      if (!error && data) {
        const normalized: TransactionHistory[] = data.map((row: any, idx: number) => ({
          ...row,
          id: String(row.id ?? `tx-${idx}`),
          created_at: getRawTxDateString(row),
          type: normalizeTxType(row),
          quantity: Number(row.quantity || 0),
          user_email: row.user_email || row.user_name || "",
          est_code: row.est_code || row.est_no || "",
        }));
        setHistory(normalized);
      } else if (error) {
        console.warn("fetchHistory error:", error);
      }
    } catch (e: any) {
      console.warn("fetchHistory fallback error:", e);
    } finally {
      if (showLoading) setLoadingHistory(false);
    }
  }, []);

  const fetchInitialData = useCallback(async () => {
    // Current user
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      router.replace("/");
      return;
    }

    if (user.email) setCurrentUserEmail(user.email);

    // Items list (supports closing_stock, current_stock, vendor_item_name)
    try {
      const { data: items } = await supabase.from("items").select("*");
      const { data: txs } = await fetchAllStockTransactions(supabase);

      const inOutMap: Record<string, { totalIn: number; totalOut: number }> = {};
      (txs || []).forEach((t: any) => {
        const k = (t.item_name || "").trim().toLowerCase();
        if (!k) return;
        if (!inOutMap[k]) inOutMap[k] = { totalIn: 0, totalOut: 0 };
        const q = Number(t.quantity || 0);
        const norm = normalizeTxType(t);
        if (norm === "In") inOutMap[k].totalIn += q;
        else inOutMap[k].totalOut += q;
      });

      if (items && items.length > 0) {
        setItemsList(
          items.map((i: any) => {
            const k = (i.item_name || "").trim().toLowerCase();
            const stats = inOutMap[k] || { totalIn: 0, totalOut: 0 };
            const calculatedStock = (stats.totalIn > 0 || stats.totalOut > 0)
              ? Math.max(0, stats.totalIn - stats.totalOut)
              : Math.max(0, Number(i.closing_stock ?? i.current_stock ?? 0));

            return {
              item_code: i.vendor_item_name || i.vendor_item || i.item_code || i.id,
              item_name: i.item_name,
              current_stock: calculatedStock,
              in_transit: Number(i.in_transit ?? 0),
              out_transit: Number(i.out_transit ?? 0),
            };
          })
        );
      } else {
        setItemsList([]);
      }
    } catch (e) {
      console.warn("Stock items fetch fallback:", e);
    }

    // Transactions log
    fetchHistory();
  }, [router, fetchHistory]);

  // Refresh on screen focus & mount so newly scanned QR transactions show up live
  useFocusEffect(
    useCallback(() => {
      fetchInitialData();
    }, [fetchInitialData])
  );

  // Row operations
  function handleAddRow() {
    setRows((prev) => [
      ...prev,
      {
        id: Date.now().toString(),
        selectedItem: null,
        quantity: "",
        type: "In",
      },
    ]);
  }

  function handleRemoveRow(id: string) {
    if (rows.length === 1) {
      notify("Notice", "Kam se kam ek row rehna zaroori hai.");
      return;
    }
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  function updateRow(id: string, field: keyof EntryRow, val: any) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: val } : row)),
    );
  }

  // Submit Handler
  async function handleSubmitEntries() {
    // Validation
    const validEntries = rows.filter(
      (r) => r.selectedItem && parseFloat(r.quantity) > 0,
    );

    if (validEntries.length === 0) {
      notify("Error", "Kripya valid item aur quantity enter karein.");
      return;
    }

    // Stock sufficiency check for OUT
    for (const entry of validEntries) {
      if (entry.type === "Out") {
        const qty = parseFloat(entry.quantity);
        if (entry.selectedItem!.current_stock < qty) {
          notify(
            "Stock Error",
            `${entry.selectedItem!.item_name} me paryapt stock nahi hai (Available: ${entry.selectedItem!.current_stock})`,
          );
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      for (const entry of validEntries) {
        const qty = parseFloat(entry.quantity);
        const item = entry.selectedItem!;
        const prevStock = item.current_stock;
        const stockDelta = entry.type === "In" ? qty : -qty;
        const newStock = Math.max(0, prevStock + stockDelta);

        // 1. Insert transaction log (schema-safe across App & Google Sheet columns)
        const nowIso = new Date().toISOString();
        const todayDate = nowIso.split("T")[0];
        const { error: txErr } = await insertStockTransactionSchemaSafe(
          supabase,
          {
            item_code: item.item_code,
            item_name: item.item_name,
            type: entry.type,
            in_out: entry.type,
            quantity: qty,
            user_email: currentUserEmail,
            user_name: currentUserEmail,
            est_code: "MANUAL",
            est_no: "MANUAL",
            client_name: "",
            previous_stock: prevStock,
            new_stock: newStock,
            created_at: nowIso,
            timestamp: nowIso,
            entry_date: todayDate,
            date: todayDate,
          }
        );

        if (txErr) {
          throw new Error(txErr);
        }

        // 2. Update stock in master (schema-safe)
        await updateItemStockSchemaSafe(
          supabase,
          item.item_name,
          newStock,
          currentUserEmail
        );
      }

      notify("Success", "Stock record successfully update ho gaya!");
      setRows([
        {
          id: Date.now().toString(),
          selectedItem: null,
          quantity: "",
          type: "In",
        },
      ]);
      fetchInitialData();
    } catch (e: any) {
      notify("Submit Error", e.message || "Entry submit nahi ho saki.");
    } finally {
      setSubmitting(false);
    }
  }

  // Delete transaction log entry and revert stock
  async function handleDeleteTransaction(tx: TransactionHistory) {
    setDeleting(true);
    try {
      const { error } = await supabase
        .from("stock_transactions")
        .delete()
        .eq("id", tx.id);

      if (error) {
        notify("Delete Failed", error.message);
      } else {
        // Revert stock delta in items table
        try {
          const { data: itemData } = await supabase
            .from("items")
            .select("closing_stock")
            .ilike("item_name", tx.item_name)
            .maybeSingle();

          if (itemData) {
            const current = Number(itemData.closing_stock ?? 0);
            const revertDelta = tx.type === "In" ? -Number(tx.quantity) : Number(tx.quantity);
            const revertedStock = Math.max(0, current + revertDelta);

            await updateItemStockSchemaSafe(
              supabase,
              tx.item_name,
              revertedStock,
              currentUserEmail
            );
          }
        } catch (revertErr) {
          console.warn("Stock revert fallback warning:", revertErr);
        }

        notify("Deleted", `Entry "${tx.item_name}" delete kar di gayi aur stock update ho gaya.`);
        setDeleteModalItem(null);
        fetchHistory(true);
      }
    } catch (err: any) {
      notify("Error", err?.message || "Delete nahi ho saka.");
    } finally {
      setDeleting(false);
    }
  }

  // Export full/filtered log to CSV
  function handleExportCsv() {
    if (sortedHistory.length === 0) {
      notify("Export", "Koi transactions export karne ke liye nahi hain.");
      return;
    }
    const headers = [
      "Timestamp",
      "Item Name",
      "Item Code",
      "Type",
      "Quantity",
      "S/N or Est Code",
      "User Email",
      "Previous Stock",
      "New Stock",
    ];
    const csvRows = sortedHistory.map((h) => [
      `"${formatTxDateTime(h).replace(/"/g, '""')}"`,
      `"${(h.item_name || "").replace(/"/g, '""')}"`,
      `"${(h.item_code || "").replace(/"/g, '""')}"`,
      `"${h.type}"`,
      h.quantity,
      `"${(h.est_code || "").replace(/"/g, '""')}"`,
      `"${(h.user_email || "").replace(/"/g, '""')}"`,
      h.previous_stock ?? "",
      h.new_stock ?? "",
    ]);
    const csvContent = [headers.join(","), ...csvRows.map((r) => r.join(","))].join("\n");

    if (Platform.OS === "web" && typeof document !== "undefined") {
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "Mahabir_Stock_Entries.csv");
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      notify("Export Successful", "Stock Log CSV file download ho gayi hai!");
    } else {
      notify("Export", `Total ${sortedHistory.length} records ready.`);
    }
  }
  // Filter & Sort Logic
  let filtered = history;
  if (typeFilter !== "all") {
    filtered = filtered.filter((h) => h.type === typeFilter);
  }

  if (datePreset !== "all") {
    filtered = filtered.filter((h) =>
      matchesDateFilter(h, datePreset, customFromDate, customToDate)
    );
  }

  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    filtered = filtered.filter(
      (h) =>
        h.item_name?.toLowerCase().includes(q) ||
        h.item_code?.toLowerCase().includes(q) ||
        h.est_code?.toLowerCase().includes(q) ||
        h.est_no?.toLowerCase().includes(q) ||
        h.client_name?.toLowerCase().includes(q) ||
        h.user_email?.toLowerCase().includes(q) ||
        h.user_name?.toLowerCase().includes(q) ||
        h.type?.toLowerCase().includes(q)
    );
  }

  // Sort Newest First by default, or user selected sort
  const sortedHistory = [...filtered].sort((a, b) => {
    if (sortOrder === "newest") {
      return parseTxTimestamp(b) - parseTxTimestamp(a);
    }
    if (sortOrder === "oldest") {
      return parseTxTimestamp(a) - parseTxTimestamp(b);
    }
    if (sortOrder === "z_to_a") {
      return (b.item_name || "").localeCompare(a.item_name || "");
    }
    if (sortOrder === "a_to_z") {
      return (a.item_name || "").localeCompare(b.item_name || "");
    }
    if (sortOrder === "qty_desc") {
      return (b.quantity || 0) - (a.quantity || 0);
    }
    return 0;
  });

  const displayedHistory = sortedHistory.slice(0, visibleLimit);
  const totalInCount = history.filter((h) => h.type === "In").length;
  const totalOutCount = history.filter((h) => h.type === "Out").length;

  const modalFilteredItems = itemsList.filter((it) =>
    it.item_name?.toLowerCase().includes(modalSearch.toLowerCase()),
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        {/* Header */}
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.pageTitle}>Stock In / Out Entry</Text>
            <Text style={styles.pageSubtitle}>
              Mahabir IMS • Inventory Tracking
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <TouchableOpacity
              onPress={() => router.push("/qr-scaner" as any)}
              style={styles.qrScanBtn}
              activeOpacity={0.85}
            >
              <FontAwesome5
                name="qrcode"
                size={12}
                color="#FFFFFF"
                style={{ marginRight: 6 }}
              />
              <Text style={styles.qrScanBtnText}>Scan QR</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace("/dashboard" as any);
                }
              }}
              style={styles.backBtn}
            >
              <FontAwesome5
                name="arrow-left"
                size={12}
                color="#7A0C2E"
                style={{ marginRight: 6 }}
              />
              <Text style={styles.backText}>Dashboard</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Dynamic Entry Form */}
        <View style={styles.card}>
          <Text style={styles.cardHeader}>Add Stock Movement</Text>

          {rows.map((row, index) => (
            <View key={row.id} style={styles.entryRowBox}>
              <View style={styles.rowTopLine}>
                <Text style={styles.rowNumber}>Item #{index + 1}</Text>
                <TouchableOpacity onPress={() => handleRemoveRow(row.id)}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <FontAwesome5
                      name="trash-alt"
                      size={11}
                      color="#EF4444"
                      style={{ marginRight: 4 }}
                    />
                    <Text style={styles.removeText}>Remove</Text>
                  </View>
                </TouchableOpacity>
              </View>

              {/* Item Selector Button */}
              <TouchableOpacity
                style={styles.selectButton}
                onPress={() => {
                  setActiveRowIdForSelect(row.id);
                  setModalSearch("");
                }}
              >
                <Text
                  style={
                    row.selectedItem
                      ? styles.selectedItemText
                      : styles.placeholderText
                  }
                >
                  {row.selectedItem
                    ? row.selectedItem.item_name
                    : "Select Item..."}
                </Text>
                <FontAwesome5 name="chevron-down" size={11} color="#9CA3AF" />
              </TouchableOpacity>

              {/* Stock Preview Badge */}
              {row.selectedItem && (
                <View style={styles.stockBadge}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <FontAwesome5
                      name="box"
                      size={11}
                      color="#92400E"
                      style={{ marginRight: 5 }}
                    />
                    <Text style={styles.stockTextClose}>
                      Available: {row.selectedItem.current_stock}
                    </Text>
                  </View>
                  <Text style={styles.stockTextTransit}>
                    In: {row.selectedItem.in_transit} | Out:{" "}
                    {row.selectedItem.out_transit}
                  </Text>
                </View>
              )}

              {/* Quantity and In/Out Selectors */}
              <View style={styles.actionInputsRow}>
                <TextInput
                  style={styles.qtyInput}
                  placeholder="Quantity"
                  placeholderTextColor="#999"
                  keyboardType="numeric"
                  value={row.quantity}
                  onChangeText={(val) => updateRow(row.id, "quantity", val)}
                />

                <View style={styles.typeToggle}>
                  <TouchableOpacity
                    style={[
                      styles.typeBtn,
                      row.type === "In" && styles.typeBtnActiveIn,
                    ]}
                    onPress={() => updateRow(row.id, "type", "In")}
                  >
                    <Text
                      style={[
                        styles.typeBtnText,
                        row.type === "In" && styles.textWhite,
                      ]}
                    >
                      IN (+)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.typeBtn,
                      row.type === "Out" && styles.typeBtnActiveOut,
                    ]}
                    onPress={() => updateRow(row.id, "type", "Out")}
                  >
                    <Text
                      style={[
                        styles.typeBtnText,
                        row.type === "Out" && styles.textWhite,
                      ]}
                    >
                      OUT (-)
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ))}

          {/* Form Actions */}
          <View style={styles.buttonGroup}>
            <TouchableOpacity style={styles.addRowBtn} onPress={handleAddRow}>
              <FontAwesome5
                name="plus"
                size={12}
                color="#7A0C2E"
                style={{ marginRight: 6 }}
              />
              <Text style={styles.addRowText}>Add More Item</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.submitBtn}
              onPress={handleSubmitEntries}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.submitBtnText}>Submit Entries</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Stock Entries Log */}
        <View style={styles.card}>
          <View style={styles.historyHeaderRow}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Text style={styles.cardHeader}>Stock Entries Log</Text>
                <View style={styles.totalBadge}>
                  <Text style={styles.totalBadgeText}>
                    {history.length} Total
                  </Text>
                </View>
              </View>
              <Text style={styles.historySub}>
                Sorted: {sortOrder === "z_to_a" ? "Z to A (Item Name)" : sortOrder === "a_to_z" ? "A to Z" : sortOrder === "newest" ? "Newest First" : sortOrder === "oldest" ? "Oldest First" : "Highest Qty"}
                {sortedHistory.length !== history.length ? ` • Showing: ${sortedHistory.length}` : ""}
              </Text>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              {/* CSV Export Button */}
              <TouchableOpacity
                onPress={handleExportCsv}
                style={styles.exportBtn}
                activeOpacity={0.8}
              >
                <FontAwesome5
                  name="file-excel"
                  size={11}
                  color="#15803D"
                  style={{ marginRight: 5 }}
                />
                <Text style={styles.exportBtnText}>CSV</Text>
              </TouchableOpacity>

              {/* Refresh Button */}
              <TouchableOpacity
                onPress={() => fetchHistory(true)}
                disabled={loadingHistory}
                style={styles.refreshBtn}
                activeOpacity={0.8}
              >
                {loadingHistory ? (
                  <ActivityIndicator size="small" color="#7A0C2E" />
                ) : (
                  <>
                    <FontAwesome5
                      name="sync-alt"
                      size={11}
                      color="#7A0C2E"
                      style={{ marginRight: 5 }}
                    />
                    <Text style={styles.refreshText}>Refresh</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Search Box */}
          <View style={styles.searchBoxWrapper}>
            <FontAwesome5
              name="search"
              size={12}
              color="#9CA3AF"
              style={{ marginRight: 8 }}
            />
            <TextInput
              style={styles.historySearchInput}
              placeholder="Search by item, code, S/N, client, email, type..."
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery ? (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <FontAwesome5 name="times-circle" size={13} color="#9CA3AF" />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Date Filter Bar */}
          <View style={{ marginBottom: 10 }}>
            <DateFilterBar
              preset={datePreset}
              onChangePreset={setDatePreset}
              customFrom={customFromDate}
              customTo={customToDate}
              onChangeCustomFrom={setCustomFromDate}
              onChangeCustomTo={setCustomToDate}
            />
          </View>

          {/* Type Filter Pills */}
          <View style={styles.filtersRow}>
            <View style={styles.pillGroup}>
              <TouchableOpacity
                style={[
                  styles.filterPill,
                  typeFilter === "all" && styles.filterPillActive,
                ]}
                onPress={() => setTypeFilter("all")}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    typeFilter === "all" && styles.filterPillTextActive,
                  ]}
                >
                  All ({history.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.filterPill,
                  typeFilter === "In" && styles.filterPillInActive,
                ]}
                onPress={() => setTypeFilter("In")}
              >
                <FontAwesome5
                  name="arrow-down"
                  size={10}
                  color={typeFilter === "In" ? "#FFFFFF" : "#166534"}
                  style={{ marginRight: 4 }}
                />
                <Text
                  style={[
                    styles.filterPillText,
                    typeFilter === "In" && styles.filterPillTextActive,
                  ]}
                >
                  IN (+{totalInCount})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.filterPill,
                  typeFilter === "Out" && styles.filterPillOutActive,
                ]}
                onPress={() => setTypeFilter("Out")}
              >
                <FontAwesome5
                  name="arrow-up"
                  size={10}
                  color={typeFilter === "Out" ? "#FFFFFF" : "#991B1B"}
                  style={{ marginRight: 4 }}
                />
                <Text
                  style={[
                    styles.filterPillText,
                    typeFilter === "Out" && styles.filterPillTextActive,
                  ]}
                >
                  OUT (-{totalOutCount})
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Sort Order Pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.sortScroll}
            contentContainerStyle={styles.sortScrollContainer}
          >
            <Text style={styles.sortLabel}>Sort:</Text>

            <TouchableOpacity
              style={[
                styles.sortPill,
                sortOrder === "newest" && styles.sortPillActive,
              ]}
              onPress={() => setSortOrder("newest")}
            >
              <FontAwesome5
                name="clock"
                size={11}
                color={sortOrder === "newest" ? "#FFFFFF" : "#4B5563"}
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.sortPillText,
                  sortOrder === "newest" && styles.sortPillTextActive,
                ]}
              >
                Newest First
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.sortPill,
                sortOrder === "oldest" && styles.sortPillActive,
              ]}
              onPress={() => setSortOrder("oldest")}
            >
              <FontAwesome5
                name="history"
                size={11}
                color={sortOrder === "oldest" ? "#FFFFFF" : "#4B5563"}
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.sortPillText,
                  sortOrder === "oldest" && styles.sortPillTextActive,
                ]}
              >
                Oldest First
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.sortPill,
                sortOrder === "z_to_a" && styles.sortPillActive,
              ]}
              onPress={() => setSortOrder("z_to_a")}
            >
              <FontAwesome5
                name="sort-alpha-down-alt"
                size={11}
                color={sortOrder === "z_to_a" ? "#FFFFFF" : "#4B5563"}
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.sortPillText,
                  sortOrder === "z_to_a" && styles.sortPillTextActive,
                ]}
              >
                Z to A (Item)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.sortPill,
                sortOrder === "a_to_z" && styles.sortPillActive,
              ]}
              onPress={() => setSortOrder("a_to_z")}
            >
              <FontAwesome5
                name="sort-alpha-down"
                size={11}
                color={sortOrder === "a_to_z" ? "#FFFFFF" : "#4B5563"}
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.sortPillText,
                  sortOrder === "a_to_z" && styles.sortPillTextActive,
                ]}
              >
                A to Z (Item)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.sortPill,
                sortOrder === "qty_desc" && styles.sortPillActive,
              ]}
              onPress={() => setSortOrder("qty_desc")}
            >
              <FontAwesome5
                name="sort-numeric-down-alt"
                size={11}
                color={sortOrder === "qty_desc" ? "#FFFFFF" : "#4B5563"}
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.sortPillText,
                  sortOrder === "qty_desc" && styles.sortPillTextActive,
                ]}
              >
                Highest Qty
              </Text>
            </TouchableOpacity>
          </ScrollView>

          {/* List of Entries */}
          {displayedHistory.length === 0 ? (
            <View style={styles.emptyContainer}>
              <FontAwesome5 name="inbox" size={32} color="#D1D5DB" />
              <Text style={styles.emptyText}>
                {searchQuery || typeFilter !== "all"
                  ? "Koi matching entry nahi mili."
                  : "Abhi tak koi stock transaction entry nahi hai."}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 8, marginTop: 4 }}>
              {displayedHistory.map((item) => {
                const dateStr = formatTxDateTime(item);

                return (
                  <View
                    key={item.id}
                    style={[
                      styles.entryCard,
                      item.type === "In"
                        ? styles.entryCardIn
                        : styles.entryCardOut,
                    ]}
                  >
                    <View style={styles.entryMainRow}>
                      {/* Left: Item Details */}
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                          <Text style={styles.entryItemTitle}>
                            {item.item_name}
                          </Text>
                          {item.est_code ? (
                            <View style={styles.snBadge}>
                              <Text style={styles.snBadgeText}>
                                {item.est_code}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        {item.item_code ? (
                          <Text style={styles.entryItemCode}>
                            Code: {item.item_code}
                          </Text>
                        ) : null}

                        <View style={styles.entryMetaRow}>
                          <FontAwesome5
                            name="calendar-alt"
                            size={10}
                            color="#9CA3AF"
                            style={{ marginRight: 4 }}
                          />
                          <Text style={styles.entryMetaText}>
                            {dateStr}
                          </Text>

                          {item.user_email ? (
                            <>
                              <Text style={styles.entryMetaDivider}>•</Text>
                              <FontAwesome5
                                name="user"
                                size={10}
                                color="#9CA3AF"
                                style={{ marginRight: 4 }}
                              />
                              <Text
                                style={styles.entryMetaText}
                                numberOfLines={1}
                              >
                                {item.user_email}
                              </Text>
                            </>
                          ) : null}
                        </View>

                        {item.previous_stock !== undefined &&
                        item.new_stock !== undefined ? (
                          <View style={styles.stockShiftRow}>
                            <Text style={styles.stockShiftText}>
                              Stock: {item.previous_stock} ➔ {item.new_stock}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      {/* Right: Badge, Qty & Delete */}
                      <View style={{ alignItems: "flex-end", justifyContent: "space-between" }}>
                        <View
                          style={[
                            styles.typeBadge,
                            item.type === "In"
                              ? styles.bgInBadge
                              : styles.bgOutBadge,
                          ]}
                        >
                          <FontAwesome5
                            name={item.type === "In" ? "arrow-down" : "arrow-up"}
                            size={9}
                            color={item.type === "In" ? "#065F46" : "#991B1B"}
                            style={{ marginRight: 4 }}
                          />
                          <Text
                            style={[
                              styles.typeBadgeText,
                              item.type === "In"
                                ? styles.textInBadge
                                : styles.textOutBadge,
                            ]}
                          >
                            {item.type.toUpperCase()}
                          </Text>
                        </View>

                        <Text
                          style={[
                            styles.entryQtyText,
                            item.type === "In"
                              ? styles.entryQtyIn
                              : styles.entryQtyOut,
                          ]}
                        >
                          {item.type === "In" ? `+${item.quantity}` : `-${item.quantity}`}
                        </Text>

                        <TouchableOpacity
                          style={styles.deleteEntryBtn}
                          onPress={() => setDeleteModalItem(item)}
                          activeOpacity={0.7}
                        >
                          <FontAwesome5
                            name="trash-alt"
                            size={11}
                            color="#EF4444"
                          />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {/* Show More / Show All Pagination Bar */}
          {sortedHistory.length > displayedHistory.length ? (
            <View style={styles.paginationBar}>
              <TouchableOpacity
                style={styles.showMoreBtn}
                onPress={() => setVisibleLimit((prev) => prev + 50)}
              >
                <Text style={styles.showMoreBtnText}>
                  Show 50 More (Remaining: {sortedHistory.length - displayedHistory.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.showAllBtn}
                onPress={() => setVisibleLimit(sortedHistory.length)}
              >
                <Text style={styles.showAllBtnText}>Show All ({sortedHistory.length})</Text>
              </TouchableOpacity>
            </View>
          ) : sortedHistory.length > 50 ? (
            <View style={styles.allShownBar}>
              <Text style={styles.allShownText}>
                Showing all {sortedHistory.length} entries (Sorted Z to A)
              </Text>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Item Picker Modal */}
      <Modal
        visible={activeRowIdForSelect !== null}
        animationType="slide"
        transparent
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Item</Text>
              <TouchableOpacity onPress={() => setActiveRowIdForSelect(null)}>
                <Text style={styles.modalCloseText}>Done</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.modalSearch}
              placeholder="Search item name or code..."
              placeholderTextColor="#999"
              value={modalSearch}
              onChangeText={setModalSearch}
            />

            {modalFilteredItems.length === 0 ? (
              <Text style={styles.emptyText}>No items matching search</Text>
            ) : (
              <FlatList
                data={modalFilteredItems}
                keyExtractor={(item) => item.item_code}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.modalListItem}
                    onPress={() => {
                      if (activeRowIdForSelect) {
                        updateRow(activeRowIdForSelect, "selectedItem", item);
                      }
                      setActiveRowIdForSelect(null);
                    }}
                  >
                    <View>
                      <Text style={styles.modalItemName}>{item.item_name}</Text>
                      <Text style={styles.modalItemStock}>
                        Current Stock: {item.current_stock}
                      </Text>
                    </View>
                  </TouchableOpacity>
                )}
              />
            )}
          </View>
        </SafeAreaView>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        visible={deleteModalItem !== null}
        animationType="fade"
        transparent
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.deleteModalCard}>
            <View style={styles.deleteModalIcon}>
              <FontAwesome5 name="exclamation-triangle" size={24} color="#DC2626" />
            </View>
            <Text style={styles.deleteModalTitle}>Delete Stock Entry?</Text>
            <Text style={styles.deleteModalDesc}>
              Kya aap is entry ko record se permanently delete karna chahte hain?
            </Text>

            {deleteModalItem && (
              <View style={styles.deleteItemInfoBox}>
                <Text style={styles.deleteItemName}>{deleteModalItem.item_name}</Text>
                <Text style={styles.deleteItemSub}>
                  Type: {deleteModalItem.type} • Qty: {deleteModalItem.quantity} • Date:{" "}
                  {new Date(deleteModalItem.created_at).toLocaleDateString()}
                </Text>
              </View>
            )}

            <View style={styles.deleteModalActions}>
              <TouchableOpacity
                style={styles.deleteCancelBtn}
                onPress={() => setDeleteModalItem(null)}
                disabled={deleting}
              >
                <Text style={styles.deleteCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.deleteConfirmBtn}
                onPress={() => deleteModalItem && handleDeleteTransaction(deleteModalItem)}
                disabled={deleting}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.deleteConfirmText}>Delete Entry</Text>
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
    backgroundColor: "#F8F5F6",
  },
  container: {
    padding: 12,
    maxWidth: 700,
    width: "100%",
    alignSelf: "center",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  pageTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  pageSubtitle: {
    fontSize: 11,
    color: "#666666",
    marginTop: 2,
  },
  qrScanBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 7,
    paddingHorizontal: 12,
    backgroundColor: "#7A0C2E",
    borderRadius: 8,
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  qrScanBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 12,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 7,
    paddingHorizontal: 12,
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  backText: {
    color: "#7A0C2E",
    fontWeight: "700",
    fontSize: 12,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: {
    fontSize: 17,
    fontWeight: "700",
    color: "#1F2937",
    marginBottom: 14,
  },
  entryRowBox: {
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  rowTopLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  rowNumber: {
    fontSize: 13,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  removeText: {
    fontSize: 12,
    color: "#EF4444",
    fontWeight: "600",
  },
  selectButton: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
  },
  selectedItemText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111827",
  },
  placeholderText: {
    fontSize: 14,
    color: "#9CA3AF",
  },
  stockBadge: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    backgroundColor: "#FEF3C7",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    marginBottom: 10,
    gap: 4,
  },
  stockTextClose: {
    fontSize: 12,
    fontWeight: "600",
    color: "#92400E",
  },
  stockTextTransit: {
    fontSize: 12,
    color: "#78350F",
  },
  actionInputsRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  qtyInput: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: "#111827",
  },
  typeToggle: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    overflow: "hidden",
  },
  typeBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
  },
  typeBtnActiveIn: {
    backgroundColor: "#10B981",
  },
  typeBtnActiveOut: {
    backgroundColor: "#EF4444",
  },
  typeBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#374151",
  },
  textWhite: {
    color: "#FFFFFF",
  },
  buttonGroup: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  addRowBtn: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#7A0C2E",
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: "center",
  },
  addRowText: {
    color: "#7A0C2E",
    fontWeight: "700",
    fontSize: 14,
  },
  submitBtn: {
    flex: 1,
    backgroundColor: "#7A0C2E",
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: "center",
  },
  submitBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
  historyHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 12,
    gap: 10,
  },
  totalBadge: {
    backgroundColor: "#FCE7EB",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  totalBadgeText: {
    fontSize: 11,
    color: "#7A0C2E",
    fontWeight: "700",
  },
  historySub: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
  },
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  exportBtnText: {
    fontSize: 11,
    color: "#166534",
    fontWeight: "700",
  },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  refreshText: {
    fontSize: 11,
    color: "#7A0C2E",
    fontWeight: "700",
  },
  searchBoxWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  historySearchInput: {
    flex: 1,
    paddingVertical: 8,
    fontSize: 13,
    color: "#111827",
  },
  filtersRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    flexWrap: "wrap",
    gap: 8,
  },
  pillGroup: {
    flexDirection: "row",
    gap: 6,
    flexWrap: "wrap",
  },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: "#F3F4F6",
  },
  filterPillActive: {
    backgroundColor: "#1F2937",
  },
  filterPillInActive: {
    backgroundColor: "#166534",
  },
  filterPillOutActive: {
    backgroundColor: "#7A0C2E",
  },
  filterPillText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#4B5563",
  },
  filterPillTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  sortScroll: {
    marginBottom: 12,
  },
  sortScrollContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 2,
  },
  sortLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#6B7280",
    marginRight: 4,
  },
  sortPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  sortPillActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  sortPillText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#374151",
  },
  sortPillTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 24,
    gap: 8,
  },
  emptyText: {
    textAlign: "center",
    color: "#6B7280",
    fontSize: 12,
    fontWeight: "500",
  },
  entryCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderLeftWidth: 4,
  },
  entryCardIn: {
    borderLeftColor: "#10B981",
  },
  entryCardOut: {
    borderLeftColor: "#7A0C2E",
  },
  entryMainRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  entryItemTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#111827",
  },
  snBadge: {
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  snBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#4B5563",
  },
  entryItemCode: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
  },
  entryMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
    flexWrap: "wrap",
  },
  entryMetaText: {
    fontSize: 11,
    color: "#6B7280",
  },
  entryMetaDivider: {
    marginHorizontal: 6,
    color: "#9CA3AF",
    fontSize: 10,
  },
  stockShiftRow: {
    marginTop: 4,
    backgroundColor: "#F9FAFB",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: "flex-start",
  },
  stockShiftText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#4B5563",
  },
  entryQtyText: {
    fontSize: 16,
    fontWeight: "800",
    marginTop: 4,
    marginBottom: 4,
  },
  entryQtyIn: {
    color: "#166534",
  },
  entryQtyOut: {
    color: "#991B1B",
  },
  deleteEntryBtn: {
    padding: 4,
  },
  paginationBar: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 10,
    marginTop: 14,
  },
  showMoreBtn: {
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  showMoreBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  showAllBtn: {
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  showAllBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#374151",
  },
  allShownBar: {
    alignItems: "center",
    marginTop: 12,
  },
  allShownText: {
    fontSize: 11,
    color: "#9CA3AF",
    fontWeight: "500",
  },
  typeBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  bgInBadge: {
    backgroundColor: "#DCFCE7",
  },
  bgOutBadge: {
    backgroundColor: "#FEE2E2",
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: "800",
  },
  textInBadge: {
    color: "#166534",
  },
  textOutBadge: {
    color: "#991B1B",
  },
  deleteModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    width: "100%",
    maxWidth: 380,
    alignSelf: "center",
  },
  deleteModalIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#FEE2E2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  deleteModalTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#111827",
    marginBottom: 6,
  },
  deleteModalDesc: {
    fontSize: 12,
    color: "#6B7280",
    textAlign: "center",
    lineHeight: 18,
    marginBottom: 14,
  },
  deleteItemInfoBox: {
    backgroundColor: "#F9FAFB",
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    width: "100%",
    marginBottom: 16,
  },
  deleteItemName: {
    fontSize: 13,
    fontWeight: "700",
    color: "#111827",
    marginBottom: 2,
  },
  deleteItemSub: {
    fontSize: 11,
    color: "#6B7280",
  },
  deleteModalActions: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  deleteCancelBtn: {
    flex: 1,
    backgroundColor: "#F3F4F6",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  deleteCancelText: {
    color: "#374151",
    fontWeight: "600",
    fontSize: 13,
  },
  deleteConfirmBtn: {
    flex: 1,
    backgroundColor: "#DC2626",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  deleteConfirmText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 16,
  },
  modalContent: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 18,
    maxHeight: "80%",
    maxWidth: 500,
    width: "100%",
    alignSelf: "center",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#111827",
  },
  modalCloseText: {
    fontSize: 14,
    color: "#7A0C2E",
    fontWeight: "700",
  },
  modalSearch: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 14,
  },
  modalListItem: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: "#F3F4F6",
  },
  modalItemName: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
  },
  modalItemStock: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
});
