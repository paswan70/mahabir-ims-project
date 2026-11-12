import { useRouter, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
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
import { supabase } from "../services/supabase";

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

type TransactionHistory = {
  id: string;
  created_at: string;
  item_name: string;
  type: "In" | "Out";
  quantity: number;
  user_email: string;
  est_code: string;
};

export default function StockInOutScreen() {
  const router = useRouter();

  const [itemsList, setItemsList] = useState<ItemMaster[]>([]);
  const [history, setHistory] = useState<TransactionHistory[]>([]);
  const [filteredHistory, setFilteredHistory] = useState<TransactionHistory[]>(
    [],
  );
  const [searchQuery, setSearchQuery] = useState("");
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

  useEffect(() => {
    fetchInitialData();
  }, []);

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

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
      const { data: items } = await supabase
        .from("items")
        .select("*");
      if (items && items.length > 0) {
        setItemsList(
          items.map((i: any) => ({
            item_code: i.vendor_item_name || i.item_code || i.id,
            item_name: i.item_name,
            current_stock: Number(i.closing_stock ?? i.current_stock ?? 0),
            in_transit: Number(i.in_transit ?? 0),
            out_transit: Number(i.out_transit ?? 0),
          }))
        );
      }
    } catch (e) {
      console.warn("Stock items fetch fallback:", e);
    }

    // Transactions log
    fetchHistory();
  }, [router]);

  // Refresh on screen focus so newly scanned QR transactions show up live
  useFocusEffect(
    useCallback(() => {
      fetchInitialData();
    }, [fetchInitialData])
  );

  async function fetchHistory() {
    const { data, error } = await supabase
      .from("stock_transactions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30);

    if (!error && data) {
      setHistory(data as TransactionHistory[]);
      setFilteredHistory(data as TransactionHistory[]);
    }
  }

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

        // 1. Insert transaction log
        await supabase.from("stock_transactions").insert({
          item_code: item.item_code,
          item_name: item.item_name,
          type: entry.type,
          quantity: qty,
          user_email: currentUserEmail,
          est_code: "MAIN",
        });

        // 2. Update stock in master
        const stockDelta = entry.type === "In" ? qty : -qty;
        await supabase
          .from("items")
          .update({ current_stock: item.current_stock + stockDelta })
          .eq("item_code", item.item_code);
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

  function handleSearch(text: string) {
    setSearchQuery(text);
    if (!text.trim()) {
      setFilteredHistory(history);
      return;
    }
    const q = text.toLowerCase();
    setFilteredHistory(
      history.filter(
        (h) =>
          h.item_name?.toLowerCase().includes(q) ||
          h.type?.toLowerCase().includes(q) ||
          (h.user_email && h.user_email.toLowerCase().includes(q)),
      ),
    );
  }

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

        {/* History Table */}
        <View style={styles.card}>
          <View style={styles.historyHeaderRow}>
            <Text style={styles.cardHeader}>Recent Stock Log</Text>
            <TouchableOpacity onPress={fetchHistory}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <FontAwesome5
                  name="sync-alt"
                  size={11}
                  color="#7A0C2E"
                  style={{ marginRight: 5 }}
                />
                <Text style={styles.refreshText}>Refresh</Text>
              </View>
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.historySearchInput}
            placeholder="Search records by item, type, user..."
            placeholderTextColor="#999"
            value={searchQuery}
            onChangeText={handleSearch}
          />

          <View style={styles.tableHeader}>
            <Text style={[styles.tableCol, { flex: 2 }]}>Item</Text>
            <Text style={[styles.tableCol, { flex: 1, textAlign: "center" }]}>
              Type
            </Text>
            <Text style={[styles.tableCol, { flex: 1, textAlign: "right" }]}>
              Qty
            </Text>
          </View>

          {filteredHistory.length === 0 ? (
            <Text style={styles.emptyText}>No recent transactions found</Text>
          ) : (
            filteredHistory.map((item) => (
              <View key={item.id} style={styles.tableRow}>
                <View style={{ flex: 2 }}>
                  <Text style={styles.tableItemTitle}>{item.item_name}</Text>
                  <Text style={styles.tableSubtitle}>
                    {new Date(item.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    • {item.user_email?.split("@")[0]}
                  </Text>
                </View>
                <View style={{ flex: 1, alignItems: "center" }}>
                  <View
                    style={[
                      styles.typeBadge,
                      item.type === "In" ? styles.bgInBadge : styles.bgOutBadge,
                    ]}
                  >
                    <Text
                      style={[
                        styles.typeBadgeText,
                        item.type === "In"
                          ? styles.textInBadge
                          : styles.textOutBadge,
                      ]}
                    >
                      {item.type}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.tableQty, { flex: 1 }]}>
                  {item.type === "In" ? `+${item.quantity}` : `-${item.quantity}`}
                </Text>
              </View>
            ))
          )}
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
    alignItems: "center",
    marginBottom: 12,
  },
  refreshText: {
    fontSize: 13,
    color: "#7A0C2E",
    fontWeight: "600",
  },
  historySearchInput: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    marginBottom: 14,
  },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: "#E5E7EB",
    paddingBottom: 8,
    marginBottom: 8,
  },
  tableCol: {
    fontSize: 12,
    fontWeight: "700",
    color: "#6B7280",
    textTransform: "uppercase",
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: "#F3F4F6",
  },
  tableItemTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
  },
  tableSubtitle: {
    fontSize: 11,
    color: "#9CA3AF",
    marginTop: 2,
  },
  typeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  bgInBadge: {
    backgroundColor: "#D1FAE5",
  },
  bgOutBadge: {
    backgroundColor: "#FEE2E2",
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  textInBadge: {
    color: "#065F46",
  },
  textOutBadge: {
    color: "#991B1B",
  },
  tableQty: {
    fontSize: 15,
    fontWeight: "700",
    color: "#111827",
    textAlign: "right",
  },
  emptyText: {
    textAlign: "center",
    color: "#9CA3AF",
    fontSize: 13,
    marginVertical: 16,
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
