import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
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
import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import { supabase } from "../services/supabase";

export type ItemRecord = {
  id: string;
  item_name: string;
  vendor_item_name?: string | null;
  vendor_name?: string | null;
  min_qty?: number | null;
  max_qty?: number | null;
  closing_stock?: number | null;
  in_transit?: number | null;
  out_transit?: number | null;
  stock_36?: number | null;
  item_url?: string | null;
  asin?: string | null;
  part_no?: string | null;
  barcode?: string | null;
  stick?: string | null;
  replace_timestamp?: string | null;
  replace_user?: string | null;
  edit_timestamp?: string | null;
  edit_user?: string | null;
  added_by?: string | null;
  return_material?: number | null;
  item_name_2?: string | null;
  item_name_3?: string | null;
  item_name_4?: string | null;
  item_name_5?: string | null;
  secondary_updated_at?: string | null;
  updated_by?: string | null;
  unconfirm_ot?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
};

const TABLE_COLUMNS = [
  { key: "created_at", label: "Timestamp", width: 120 },
  { key: "item_name", label: "Item Name", width: 180 },
  { key: "vendor_item_name", label: "Vendor Item", width: 140 },
  { key: "vendor_name", label: "Vendor", width: 140 },
  { key: "min_qty", label: "Min", width: 70 },
  { key: "max_qty", label: "Max", width: 70 },
  { key: "closing_stock", label: "Closing", width: 80 },
  { key: "in_transit", label: "In", width: 70 },
  { key: "out_transit", label: "Out", width: 70 },
  { key: "stock_36", label: "Stock (36)", width: 90 },
  { key: "item_url", label: "URL", width: 70 },
  { key: "asin", label: "ASIN", width: 100 },
  { key: "part_no", label: "Part No", width: 100 },
  { key: "barcode", label: "Barcode", width: 110 },
  { key: "stick", label: "Stick", width: 80 },
  { key: "return_material", label: "Return", width: 80 },
  { key: "item_name_2", label: "Item Name 2", width: 130 },
  { key: "item_name_3", label: "Item Name 3", width: 130 },
  { key: "item_name_4", label: "Item Name 4", width: 130 },
  { key: "item_name_5", label: "Item Name 5", width: 130 },
  { key: "unconfirm_ot", label: "Unconfirm OT", width: 100 },
  { key: "added_by", label: "Added By", width: 110 },
  { key: "updated_by", label: "Updated By", width: 110 },
];

export default function ItemsMasterScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const isMobile = windowWidth < 768;

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ItemRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [searchStats, setSearchStats] = useState<{ count: number; timeMs: string } | null>(null);

  // Sorting
  const [sortColumn, setSortColumn] = useState<string>("item_name");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // View Mode: 'table' or 'card'
  const [viewMode, setViewMode] = useState<"table" | "card">(isMobile ? "card" : "table");

  // Current User
  const [currentUserName, setCurrentUserName] = useState("Unknown");

  // Column Visibility
  const [colVisibility, setColVisibility] = useState<Record<string, boolean>>(() => {
    try {
      const stored = localStorage.getItem("mahabir_items_col_visibility");
      if (stored) return JSON.parse(stored);
    } catch {}
    const initial: Record<string, boolean> = {};
    TABLE_COLUMNS.forEach((col) => {
      initial[col.key] = true;
    });
    return initial;
  });
  const [showColumnModal, setShowColumnModal] = useState(false);

  // Vendors list for dropdowns
  const [vendorsList, setVendorsList] = useState<string[]>([]);

  // Modals state
  // 1. Add Item
  const [showAddModal, setShowAddModal] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [addingItem, setAddingItem] = useState(false);

  // 2. Edit Vendor Info
  const [showEditVendorModal, setShowEditVendorModal] = useState(false);
  const [editVendorItem, setEditVendorItem] = useState("");
  const [editVendorName, setEditVendorName] = useState("");
  const [editMin, setEditMin] = useState("");
  const [editMax, setEditMax] = useState("");
  const [savingVendorInfo, setSavingVendorInfo] = useState(false);

  // 3. Edit Item Name
  const [showEditNameModal, setShowEditNameModal] = useState(false);
  const [targetItemToRename, setTargetItemToRename] = useState<ItemRecord | null>(null);
  const [newPrimaryName, setNewPrimaryName] = useState("");
  const [renamingItem, setRenamingItem] = useState(false);

  // 4. Secondary Names (2-5)
  const [showSecondaryModal, setShowSecondaryModal] = useState(false);
  const [targetSecondaryItem, setTargetSecondaryItem] = useState<ItemRecord | null>(null);
  const [secName2, setSecName2] = useState("");
  const [secName3, setSecName3] = useState("");
  const [secName4, setSecName4] = useState("");
  const [secName5, setSecName5] = useState("");
  const [savingSecondary, setSavingSecondary] = useState(false);

  // 5. Replace Item Modal
  const [showReplaceModal, setShowReplaceModal] = useState(false);
  const [findItemVal, setFindItemVal] = useState("");
  const [replaceItemVal, setReplaceItemVal] = useState("");
  const [replacingItems, setReplacingItems] = useState(false);

  // 6. Delete Confirmation Modal
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingItems, setDeletingItems] = useState(false);

  // 7. Supabase Setup SQL Guide Modal
  const [showSqlGuideModal, setShowSqlGuideModal] = useState(false);

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  // Load Search History
  const loadSearchHistory = useCallback(() => {
    try {
      const stored = localStorage.getItem("mahabir_items_search_history");
      if (stored) setSearchHistory(JSON.parse(stored));
    } catch {}
  }, []);

  const saveSearchQuery = useCallback((query: string) => {
    const q = query.trim();
    if (!q || q.length < 2) return;
    setSearchHistory((prev) => {
      const filtered = prev.filter((item) => item.toLowerCase() !== q.toLowerCase());
      const updated = [q, ...filtered].slice(0, 10);
      try {
        localStorage.setItem("mahabir_items_search_history", JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, []);

  const clearAllSearchHistory = useCallback(() => {
    setSearchHistory([]);
    try {
      localStorage.removeItem("mahabir_items_search_history");
    } catch {}
    setShowSearchDropdown(false);
  }, []);

  // Fetch Items from Supabase
  const loadItemsData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Current user
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.email) {
        setCurrentUserName(user.user_metadata?.full_name || user.email.split("@")[0]);
      }

      // 2. Fetch from Supabase table 'items'
      let fetched: any[] | null = null;
      try {
        const { data, error } = await supabase
          .from("items")
          .select("*")
          .order("item_name", { ascending: true });

        if (!error && Array.isArray(data)) {
          fetched = data;
          try {
            if (data.length > 0) {
              localStorage.setItem("mahabir_cached_items", JSON.stringify(data));
            } else {
              localStorage.removeItem("mahabir_cached_items");
            }
          } catch {}
        }
      } catch (e) {
        console.warn("Supabase items fetch warning:", e);
      }

      // 3. Fallback to cached items only if network error occurred
      if (fetched === null) {
        try {
          const cached = localStorage.getItem("mahabir_cached_items");
          if (cached) {
            fetched = JSON.parse(cached);
          }
        } catch {}
      }

      const sourceList = fetched || [];

      // 4. Fetch In/Out totals from stock_transactions to calculate exact closing stock
      const inOutMap: Record<string, number> = {};
      try {
        const { data: txs } = await supabase
          .from("stock_transactions")
          .select("item_name, type, quantity");

        (txs || []).forEach((t) => {
          const k = (t.item_name || "").trim().toLowerCase();
          if (!k) return;
          if (!inOutMap[k]) inOutMap[k] = 0;
          const q = Number(t.quantity || 0);
          if (t.type === "In") inOutMap[k] += q;
          else if (t.type === "Out") inOutMap[k] -= q;
        });
      } catch (txErr) {
        console.warn("Stock transactions fetch warning in items:", txErr);
      }

      // Map & Enrich items with calculated closing stock, min, and max
      const enrichedItems: ItemRecord[] = sourceList.map((it: any) => {
        const k = (it.item_name || "").trim().toLowerCase();
        const calculatedStock = inOutMap[k] !== undefined
          ? Math.max(0, inOutMap[k])
          : Number(it.closing_stock ?? it.current_stock ?? 0);

        return {
          ...it,
          min_qty: Number(it.min_qty ?? it.min ?? 0),
          max_qty: Number(it.max_qty ?? it.max ?? 0),
          vendor_name: it.vendor_name || it.name_of_vendor || null,
          vendor_item_name: it.vendor_item_name || it.vendor_item || null,
          closing_stock: calculatedStock,
        };
      });

      setItems(enrichedItems);

      // Collect distinct vendors
      const uniqueVendors = Array.from(
        new Set(
          enrichedItems
            .map((i) => i.vendor_name?.trim())
            .filter((v): v is string => Boolean(v && v.length > 0))
        )
      );
      setVendorsList(uniqueVendors);
    } catch (err: any) {
      console.error("Load items error:", err);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isSubscribed = true;
    const timer = setTimeout(() => {
      if (isSubscribed) {
        loadItemsData();
        loadSearchHistory();
      }
    }, 0);
    return () => {
      isSubscribed = false;
      clearTimeout(timer);
    };
  }, [loadItemsData, loadSearchHistory]);

  // Handle Search Input
  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    if (text.trim().length >= 2) {
      saveSearchQuery(text);
    }
  };

  // Filtered & Sorted items
  let filteredItems = [...items];

  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    filteredItems = filteredItems.filter((item) => {
      return (
        item.item_name?.toLowerCase().includes(q) ||
        item.vendor_item_name?.toLowerCase().includes(q) ||
        item.vendor_name?.toLowerCase().includes(q) ||
        item.asin?.toLowerCase().includes(q) ||
        item.part_no?.toLowerCase().includes(q) ||
        item.barcode?.toLowerCase().includes(q) ||
        item.item_name_2?.toLowerCase().includes(q) ||
        item.item_name_3?.toLowerCase().includes(q) ||
        item.item_name_4?.toLowerCase().includes(q) ||
        item.item_name_5?.toLowerCase().includes(q)
      );
    });
  }

  filteredItems.sort((a, b) => {
    let valA: any = a[sortColumn as keyof ItemRecord] ?? "";
    let valB: any = b[sortColumn as keyof ItemRecord] ?? "";

    const numA = Number(String(valA).replace(/,/g, "").trim());
    const numB = Number(String(valB).replace(/,/g, "").trim());

    if (valA !== "" && valB !== "" && !isNaN(numA) && !isNaN(numB)) {
      return sortDirection === "asc" ? numA - numB : numB - numA;
    }

    valA = String(valA).toLowerCase();
    valB = String(valB).toLowerCase();
    return sortDirection === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
  });

  // Selection helpers
  const handleToggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllRows = () => {
    if (selectedIds.size === filteredItems.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((item) => item.id)));
    }
  };

  const handleSortColumn = (colKey: string) => {
    if (sortColumn === colKey) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(colKey);
      setSortDirection("asc");
    }
  };

  // Toggle Column Visibility
  const toggleCol = (key: string) => {
    setColVisibility((prev) => {
      const updated = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem("mahabir_items_col_visibility", JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // 1. Add Item Handler
  const handleAddItem = async () => {
    const name = newItemName.trim();
    if (!name) {
      notify("Required", "Item Name enter karein.");
      return;
    }

    // Duplicate check
    const exists = items.some(
      (item) => item.item_name.toLowerCase() === name.toLowerCase()
    );
    if (exists) {
      notify("Duplicate Item", `"${name}" naam ka item pehle se maujood hai.`);
      return;
    }

    setAddingItem(true);
    const nowIso = new Date().toISOString();
    const newItem: ItemRecord = {
      id: "item-" + Date.now(),
      item_name: name,
      closing_stock: 0,
      min_qty: 0,
      max_qty: 0,
      in_transit: 0,
      out_transit: 0,
      stock_36: 0,
      created_at: nowIso,
      added_by: currentUserName,
      updated_at: nowIso,
      updated_by: currentUserName,
    };

    try {
      const { data, error } = await supabase
        .from("items")
        .insert({
          item_name: name,
          closing_stock: 0,
          min_qty: 0,
          max_qty: 0,
          in_transit: 0,
          out_transit: 0,
          stock_36: 0,
          added_by: currentUserName,
        })
        .select()
        .single();

      if (!error && data) {
        newItem.id = data.id;
      }
    } catch (e) {
      console.warn("Supabase insert fallback:", e);
    }

    setItems((prev) => {
      const updated = [newItem, ...prev];
      try {
        localStorage.setItem("mahabir_cached_items", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    notify("Success", `"${name}" successfully add ho gaya!`);
    setNewItemName("");
    setShowAddModal(false);
    setAddingItem(false);
  };

  // 2. Open & Save Edit Vendor Info
  const openEditVendorInfo = () => {
    if (selectedIds.size === 0) {
      notify("Select Item", "Pehle checkbox se item select karein jise edit karna hai.");
      return;
    }
    // Pre-fill with the first selected item
    const firstSelected = items.find((i) => selectedIds.has(i.id));
    if (firstSelected) {
      setEditVendorItem(firstSelected.vendor_item_name || "");
      setEditVendorName(firstSelected.vendor_name || "");
      setEditMin(firstSelected.min_qty != null ? String(firstSelected.min_qty) : "");
      setEditMax(firstSelected.max_qty != null ? String(firstSelected.max_qty) : "");
    }
    setShowEditVendorModal(true);
  };

  const handleSaveVendorInfo = async () => {
    setSavingVendorInfo(true);
    const nowIso = new Date().toISOString();
    const parsedMin = editMin ? parseFloat(editMin) : 0;
    const parsedMax = editMax ? parseFloat(editMax) : 0;

    try {
      const idsArray = Array.from(selectedIds);
      await supabase
        .from("items")
        .update({
          vendor_item_name: editVendorItem.trim(),
          vendor_name: editVendorName.trim(),
          min_qty: parsedMin,
          max_qty: parsedMax,
          updated_at: nowIso,
          updated_by: currentUserName,
        })
        .in("id", idsArray);
    } catch (e) {
      console.warn("Supabase vendor update fallback:", e);
    }

    setItems((prev) => {
      const updated = prev.map((item) =>
        selectedIds.has(item.id)
          ? {
              ...item,
              vendor_item_name: editVendorItem.trim(),
              vendor_name: editVendorName.trim(),
              min_qty: parsedMin,
              max_qty: parsedMax,
              updated_at: nowIso,
              updated_by: currentUserName,
            }
          : item
      );
      try {
        localStorage.setItem("mahabir_cached_items", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    notify("Vendor Info Updated", `${selectedIds.size} item(s) ki vendor details update ho gayi!`);
    setShowEditVendorModal(false);
    setSavingVendorInfo(false);
  };

  // 3. Open & Save Edit Item Name
  const openEditItemName = () => {
    if (selectedIds.size !== 1) {
      notify("Selection Required", "Item rename karne ke liye sirf 1 item select karein.");
      return;
    }
    const selected = items.find((i) => selectedIds.has(i.id));
    if (!selected) return;
    setTargetItemToRename(selected);
    setNewPrimaryName(selected.item_name);
    setShowEditNameModal(true);
  };

  const handleSaveRenamedItem = async () => {
    if (!targetItemToRename) return;
    const cleanNewName = newPrimaryName.trim();
    if (!cleanNewName) {
      notify("Required", "Naya item name enter karein.");
      return;
    }

    if (cleanNewName.toLowerCase() === targetItemToRename.item_name.toLowerCase()) {
      setShowEditNameModal(false);
      return;
    }

    // Duplicate check
    const dup = items.some(
      (i) => i.id !== targetItemToRename.id && i.item_name.toLowerCase() === cleanNewName.toLowerCase()
    );
    if (dup) {
      notify("Duplicate", `"${cleanNewName}" pehle se dusre item me maujood hai.`);
      return;
    }

    setRenamingItem(true);
    const nowIso = new Date().toISOString();

    try {
      await supabase
        .from("items")
        .update({
          item_name: cleanNewName,
          updated_at: nowIso,
          updated_by: currentUserName,
        })
        .eq("id", targetItemToRename.id);
    } catch (e) {
      console.warn("Supabase rename fallback:", e);
    }

    setItems((prev) => {
      const updated = prev.map((item) =>
        item.id === targetItemToRename.id
          ? {
              ...item,
              item_name: cleanNewName,
              updated_at: nowIso,
              updated_by: currentUserName,
            }
          : item
      );
      try {
        localStorage.setItem("mahabir_cached_items", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    notify("Item Renamed", `Item name successfully update ho kar "${cleanNewName}" ho gaya!`);
    setShowEditNameModal(false);
    setRenamingItem(false);
  };

  // 4. Open & Save Secondary Item Names (2-5)
  const openEditSecondaryNames = () => {
    if (selectedIds.size !== 1) {
      notify("Select 1 Item", "Item Names (2-5) edit karne ke liye 1 item select karein.");
      return;
    }
    const selected = items.find((i) => selectedIds.has(i.id));
    if (!selected) return;
    setTargetSecondaryItem(selected);
    setSecName2(selected.item_name_2 || "");
    setSecName3(selected.item_name_3 || "");
    setSecName4(selected.item_name_4 || "");
    setSecName5(selected.item_name_5 || "");
    setShowSecondaryModal(true);
  };

  const handleSaveSecondaryNames = async () => {
    if (!targetSecondaryItem) return;

    // Format to UPPERCASE and single spaces (matching Google Apps Script business logic)
    const clean2 = secName2.trim().replace(/\s+/g, " ").toUpperCase();
    const clean3 = secName3.trim().replace(/\s+/g, " ").toUpperCase();
    const clean4 = secName4.trim().replace(/\s+/g, " ").toUpperCase();
    const clean5 = secName5.trim().replace(/\s+/g, " ").toUpperCase();

    // Duplicate check between main name and 2-5
    const mainUpper = targetSecondaryItem.item_name.trim().replace(/\s+/g, " ").toUpperCase();
    const allNames = [mainUpper, clean2, clean3, clean4, clean5].filter((n) => n.length > 0);
    const unique = new Set(allNames.map((n) => n.toLowerCase()));

    if (unique.size !== allNames.length) {
      notify(
        "Duplicate Names Error",
        "Item Names duplicate nahi ho sakte (Main item aur Item 2-5 sab alag hone chahiye)."
      );
      return;
    }

    setSavingSecondary(true);
    const nowIso = new Date().toISOString();

    try {
      await supabase
        .from("items")
        .update({
          item_name_2: clean2,
          item_name_3: clean3,
          item_name_4: clean4,
          item_name_5: clean5,
          updated_at: nowIso,
          updated_by: currentUserName,
        })
        .eq("id", targetSecondaryItem.id);
    } catch (e) {
      console.warn("Supabase secondary names update fallback:", e);
    }

    setItems((prev) => {
      const updated = prev.map((item) =>
        item.id === targetSecondaryItem.id
          ? {
              ...item,
              item_name_2: clean2,
              item_name_3: clean3,
              item_name_4: clean4,
              item_name_5: clean5,
              updated_at: nowIso,
              updated_by: currentUserName,
            }
          : item
      );
      try {
        localStorage.setItem("mahabir_cached_items", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    notify("Secondary Names Saved", "Item Names (2-5) successfully update ho gaye!");
    setShowSecondaryModal(false);
    setSavingSecondary(false);
  };

  // 5. Replace Item (Find & Replace across DB)
  const handleReplaceItems = async () => {
    const findClean = findItemVal.trim();
    const replaceClean = replaceItemVal.trim();

    if (!findClean || !replaceClean) {
      notify("Required", "Find aur Replace dono item names enter karein.");
      return;
    }

    setReplacingItems(true);
    const nowIso = new Date().toISOString();
    let replacedCount = 0;

    try {
      const { data } = await supabase
        .from("items")
        .update({
          item_name: replaceClean,
          updated_at: nowIso,
          updated_by: currentUserName,
        })
        .ilike("item_name", findClean)
        .select();

      if (data) replacedCount = data.length;
    } catch (e) {
      console.warn("Supabase replace fallback:", e);
    }

    setItems((prev) => {
      const updated = prev.map((item) => {
        if (item.item_name.toLowerCase() === findClean.toLowerCase()) {
          replacedCount++;
          return {
            ...item,
            item_name: replaceClean,
            updated_at: nowIso,
            updated_by: currentUserName,
          };
        }
        return item;
      });
      try {
        localStorage.setItem("mahabir_cached_items", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    notify("Replace Complete", `${replacedCount || 1} item(s) successfully replace ho gaye!`);
    setFindItemVal("");
    setReplaceItemVal("");
    setShowReplaceModal(false);
    setReplacingItems(false);
  };

  // 6. Delete Selected Items
  const handleConfirmDeleteItems = async () => {
    if (selectedIds.size === 0) return;
    setDeletingItems(true);

    const idsArray = Array.from(selectedIds);
    const itemsToDelete = items.filter((i) => selectedIds.has(i.id));

    try {
      // 1. Log to item_delete_history
      try {
        const logs = itemsToDelete.map((item) => ({
          item_name: item.item_name,
          deleted_by: currentUserName,
          target_sheet: "Items",
        }));
        await supabase.from("item_delete_history").insert(logs);
      } catch {}

      // 2. Delete from Supabase
      await supabase.from("items").delete().in("id", idsArray);
    } catch (e) {
      console.warn("Supabase delete fallback:", e);
    }

    setItems((prev) => {
      const updated = prev.filter((item) => !selectedIds.has(item.id));
      try {
        localStorage.setItem("mahabir_cached_items", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    notify("Deleted", `${selectedIds.size} item(s) successfully delete ho gaye.`);
    setSelectedIds(new Set());
    setShowDeleteModal(false);
    setDeletingItems(false);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Bar Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.replace("/dashboard" as any)}
            activeOpacity={0.8}
          >
            <FontAwesome5 name="arrow-left" size={13} color="#7A0C2E" style={{ marginRight: 6 }} />
            <Text style={styles.backBtnText}>Dashboard</Text>
          </TouchableOpacity>

          <View>
            <Text style={styles.title}>Items Master</Text>
            <Text style={styles.subtitle}>
              Manage inventory items, vendor codes, min/max & secondary names
            </Text>
          </View>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.sqlGuideBtn}
            onPress={() => setShowSqlGuideModal(true)}
            activeOpacity={0.8}
          >
            <FontAwesome5 name="database" size={12} color="#7A0C2E" style={{ marginRight: 5 }} />
            <Text style={styles.sqlGuideBtnText}>Supabase Setup Guide</Text>
          </TouchableOpacity>

          <View style={styles.viewToggleGroup}>
            <TouchableOpacity
              style={[styles.toggleBtn, viewMode === "table" && styles.toggleBtnActive]}
              onPress={() => setViewMode("table")}
            >
              <FontAwesome5
                name="table"
                size={12}
                color={viewMode === "table" ? "#FFFFFF" : "#6B7280"}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleBtn, viewMode === "card" && styles.toggleBtnActive]}
              onPress={() => setViewMode("card")}
            >
              <FontAwesome5
                name="th-large"
                size={12}
                color={viewMode === "card" ? "#FFFFFF" : "#6B7280"}
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Search & Actions Bar */}
      <View style={styles.searchActionBar}>
        {/* Search Input with History Dropdown */}
        <View style={styles.searchWrapper}>
          <FontAwesome5 name="search" size={13} color="#9CA3AF" style={{ marginRight: 8 }} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search items, vendor, item codes..."
            placeholderTextColor="#9CA3AF"
            value={searchQuery}
            onChangeText={handleSearchChange}
            onFocus={() => setShowSearchDropdown(true)}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                setSearchQuery("");
                setSearchStats(null);
              }}
              style={{ padding: 4 }}
            >
              <FontAwesome5 name="times" size={12} color="#9CA3AF" />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={() => setShowSearchDropdown(!showSearchDropdown)}
            style={{ padding: 6, marginLeft: 4 }}
          >
            <FontAwesome5 name="history" size={13} color="#6B7280" />
          </TouchableOpacity>

          {/* History Dropdown */}
          {showSearchDropdown && (
            <View style={styles.historyDropdown}>
              <View style={styles.historyHeader}>
                <Text style={styles.historyHeaderText}>RECENT SEARCHES</Text>
                <TouchableOpacity onPress={clearAllSearchHistory}>
                  <Text style={styles.clearAllHistoryText}>Clear All</Text>
                </TouchableOpacity>
              </View>
              {searchHistory.length === 0 ? (
                <Text style={styles.emptyHistoryText}>No recent searches</Text>
              ) : (
                searchHistory.map((item, idx) => (
                  <TouchableOpacity
                    key={idx}
                    style={styles.historyRow}
                    onPress={() => {
                      setSearchQuery(item);
                      setShowSearchDropdown(false);
                    }}
                  >
                    <FontAwesome5 name="search" size={11} color="#9CA3AF" style={{ marginRight: 8 }} />
                    <Text style={styles.historyItemText}>{item}</Text>
                  </TouchableOpacity>
                ))
              )}
            </View>
          )}
        </View>

        {/* Action Buttons Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.actionButtonsScroll}
        >
          {/* Add Item */}
          <TouchableOpacity
            style={styles.actionBtnPrimary}
            onPress={() => setShowAddModal(true)}
            activeOpacity={0.85}
          >
            <FontAwesome5 name="plus" size={12} color="#FFFFFF" style={{ marginRight: 6 }} />
            <Text style={styles.actionBtnPrimaryText}>Add Item</Text>
          </TouchableOpacity>

          {/* Edit Vendor Info */}
          <TouchableOpacity
            style={[
              styles.actionBtn,
              selectedIds.size > 0 && styles.actionBtnHighlightYellow,
            ]}
            onPress={openEditVendorInfo}
            activeOpacity={0.8}
          >
            <FontAwesome5 name="pen" size={11} color="#B45309" style={{ marginRight: 6 }} />
            <Text style={styles.actionBtnText}>Edit Vendor Info</Text>
          </TouchableOpacity>

          {/* Edit Item Name */}
          <TouchableOpacity
            style={[
              styles.actionBtn,
              selectedIds.size === 1 && styles.actionBtnHighlightPurple,
            ]}
            onPress={openEditItemName}
            activeOpacity={0.8}
          >
            <FontAwesome5 name="i-cursor" size={11} color="#6B21A8" style={{ marginRight: 6 }} />
            <Text style={styles.actionBtnText}>
              Edit Item Name {selectedIds.size > 0 ? `(${selectedIds.size})` : ""}
            </Text>
          </TouchableOpacity>

          {/* Edit Names (2-5) */}
          <TouchableOpacity
            style={[
              styles.actionBtn,
              selectedIds.size === 1 && styles.actionBtnHighlightBlue,
            ]}
            onPress={openEditSecondaryNames}
            activeOpacity={0.8}
          >
            <FontAwesome5 name="edit" size={11} color="#1D4ED8" style={{ marginRight: 6 }} />
            <Text style={styles.actionBtnText}>Edit Names (2-5)</Text>
          </TouchableOpacity>

          {/* Replace Items */}
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setShowReplaceModal(true)}
            activeOpacity={0.8}
          >
            <FontAwesome5 name="exchange-alt" size={11} color="#7A0C2E" style={{ marginRight: 6 }} />
            <Text style={styles.actionBtnText}>Replace</Text>
          </TouchableOpacity>

          {/* Column Visibility */}
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setShowColumnModal(true)}
            activeOpacity={0.8}
          >
            <FontAwesome5 name="columns" size={11} color="#374151" style={{ marginRight: 6 }} />
            <Text style={styles.actionBtnText}>Columns</Text>
          </TouchableOpacity>

          {/* Refresh */}
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={loadItemsData}
            activeOpacity={0.8}
          >
            <FontAwesome5 name="sync-alt" size={11} color="#374151" style={{ marginRight: 6 }} />
            <Text style={styles.actionBtnText}>Refresh</Text>
          </TouchableOpacity>

          {/* Delete Selected (Visible only if rows selected) */}
          {selectedIds.size > 0 && (
            <TouchableOpacity
              style={styles.deleteSelectedBtn}
              onPress={() => setShowDeleteModal(true)}
              activeOpacity={0.85}
            >
              <FontAwesome5 name="trash-alt" size={11} color="#DC2626" style={{ marginRight: 6 }} />
              <Text style={styles.deleteSelectedBtnText}>
                Delete Selected ({selectedIds.size})
              </Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </View>

      {/* Stats bar */}
      <View style={styles.statsBar}>
        <Text style={styles.statsText}>
          Total: <Text style={{ fontWeight: "700", color: "#1F2937" }}>{items.length}</Text> items
          {searchQuery ? ` • Found: ${filteredItems.length} results` : ""}
          {searchStats ? ` (${searchStats.timeMs}ms)` : ""}
        </Text>
        {selectedIds.size > 0 && (
          <Text style={styles.selectedCountText}>
            Selected: {selectedIds.size} of {filteredItems.length}
          </Text>
        )}
      </View>

      {/* MAIN CONTENT AREA */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#7A0C2E" />
          <Text style={styles.loadingText}>Loading Items Master...</Text>
        </View>
      ) : filteredItems.length === 0 ? (
        <View style={styles.emptyBox}>
          <FontAwesome5 name="boxes" size={36} color="#D1D5DB" />
          <Text style={styles.emptyTitle}>No items found</Text>
          <Text style={styles.emptySubtitle}>
            {searchQuery
              ? "Aapke search query ke matching koi item nahi mila."
              : "Abhi koi items database me nahi hain. 'Add Item' button se add karein."}
          </Text>
          <TouchableOpacity style={styles.emptyAddBtn} onPress={() => setShowAddModal(true)}>
            <Text style={styles.emptyAddBtnText}>Add First Item</Text>
          </TouchableOpacity>
        </View>
      ) : viewMode === "card" ? (
        /* CARD VIEW (Great for mobile screens) */
        <ScrollView contentContainerStyle={styles.cardContainer}>
          {filteredItems.map((item) => {
            const isSelected = selectedIds.has(item.id);
            return (
              <TouchableOpacity
                key={item.id}
                style={[styles.itemCard, isSelected && styles.itemCardSelected]}
                onPress={() => handleToggleSelectRow(item.id)}
                activeOpacity={0.9}
              >
                <View style={styles.cardTopRow}>
                  <View style={styles.cardCheckbox}>
                    <View style={[styles.miniCheck, isSelected && styles.miniCheckActive]}>
                      {isSelected && <FontAwesome5 name="check" size={9} color="#FFFFFF" />}
                    </View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardItemName}>{item.item_name}</Text>
                    {item.vendor_item_name ? (
                      <Text style={styles.cardVendorCode}>Code: {item.vendor_item_name}</Text>
                    ) : null}
                  </View>
                  <View style={styles.stockBadge}>
                    <Text style={styles.stockBadgeLabel}>Closing</Text>
                    <Text style={styles.stockBadgeValue}>{item.closing_stock ?? 0}</Text>
                  </View>
                </View>

                {/* Details Grid */}
                <View style={styles.cardDetailsGrid}>
                  <View style={styles.cardDetailCol}>
                    <Text style={styles.detailLabel}>Vendor</Text>
                    <Text style={styles.detailVal}>{item.vendor_name || "-"}</Text>
                  </View>
                  <View style={styles.cardDetailCol}>
                    <Text style={styles.detailLabel}>Min / Max</Text>
                    <Text style={styles.detailVal}>
                      {item.min_qty ?? 0} / {item.max_qty ?? 0}
                    </Text>
                  </View>
                  <View style={styles.cardDetailCol}>
                    <Text style={styles.detailLabel}>In / Out Transit</Text>
                    <Text style={styles.detailVal}>
                      {item.in_transit ?? 0} / {item.out_transit ?? 0}
                    </Text>
                  </View>
                  <View style={styles.cardDetailCol}>
                    <Text style={styles.detailLabel}>Stock (36)</Text>
                    <Text style={styles.detailVal}>{item.stock_36 ?? 0}</Text>
                  </View>
                </View>

                {/* Secondary Names if present */}
                {(item.item_name_2 || item.item_name_3 || item.item_name_4 || item.item_name_5) && (
                  <View style={styles.secondaryPillsWrap}>
                    {[item.item_name_2, item.item_name_3, item.item_name_4, item.item_name_5]
                      .filter(Boolean)
                      .map((sec, idx) => (
                        <View key={idx} style={styles.secondaryPill}>
                          <Text style={styles.secondaryPillText}>{sec}</Text>
                        </View>
                      ))}
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : (
        /* TABLE VIEW (Sticky Header & Horizontal Scroll) */
        <ScrollView horizontal style={styles.tableHorizontalScroll}>
          <View style={styles.tableWrapper}>
            {/* Table Header */}
            <View style={styles.tableHeaderRow}>
              {/* Checkbox column */}
              <TouchableOpacity
                style={styles.tableHeaderCellCheckbox}
                onPress={handleSelectAllRows}
              >
                <View
                  style={[
                    styles.miniCheck,
                    selectedIds.size === filteredItems.length &&
                      filteredItems.length > 0 &&
                      styles.miniCheckActive,
                  ]}
                >
                  {selectedIds.size === filteredItems.length && filteredItems.length > 0 && (
                    <FontAwesome5 name="check" size={9} color="#FFFFFF" />
                  )}
                </View>
              </TouchableOpacity>

              {TABLE_COLUMNS.map((col) => {
                if (!colVisibility[col.key]) return null;
                const isCurrentSort = sortColumn === col.key;
                return (
                  <TouchableOpacity
                    key={col.key}
                    style={[styles.tableHeaderCell, { width: col.width }]}
                    onPress={() => handleSortColumn(col.key)}
                  >
                    <Text style={styles.tableHeaderCellText}>{col.label}</Text>
                    {isCurrentSort && (
                      <FontAwesome5
                        name={sortDirection === "asc" ? "sort-up" : "sort-down"}
                        size={10}
                        color="#7A0C2E"
                        style={{ marginLeft: 4 }}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Table Rows */}
            <ScrollView style={{ flex: 1 }}>
              {filteredItems.map((item) => {
                const isSelected = selectedIds.has(item.id);
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.tableDataRow, isSelected && styles.tableDataRowSelected]}
                    onPress={() => handleToggleSelectRow(item.id)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.tableDataCellCheckbox}>
                      <View style={[styles.miniCheck, isSelected && styles.miniCheckActive]}>
                        {isSelected && <FontAwesome5 name="check" size={9} color="#FFFFFF" />}
                      </View>
                    </View>

                    {TABLE_COLUMNS.map((col) => {
                      if (!colVisibility[col.key]) return null;
                      const rawVal = item[col.key as keyof ItemRecord];

                      // Special render for item_url
                      if (col.key === "item_url") {
                        return (
                          <View key={col.key} style={[styles.tableDataCell, { width: col.width }]}>
                            {rawVal ? (
                              <TouchableOpacity
                                onPress={() => Linking.openURL(String(rawVal))}
                                style={{ flexDirection: "row", alignItems: "center" }}
                              >
                                <FontAwesome5 name="external-link-alt" size={10} color="#2563EB" />
                                <Text style={styles.urlLinkText}> Open</Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={styles.cellMutedText}>-</Text>
                            )}
                          </View>
                        );
                      }

                      // Special render for created_at
                      if (col.key === "created_at") {
                        const dateStr = rawVal
                          ? new Date(String(rawVal)).toLocaleDateString()
                          : "-";
                        return (
                          <View key={col.key} style={[styles.tableDataCell, { width: col.width }]}>
                            <Text style={styles.cellText}>{dateStr}</Text>
                          </View>
                        );
                      }

                      return (
                        <View key={col.key} style={[styles.tableDataCell, { width: col.width }]}>
                          <Text
                            style={[
                              styles.cellText,
                              col.key === "item_name" && styles.cellTextBold,
                            ]}
                            numberOfLines={1}
                          >
                            {rawVal != null && rawVal !== "" ? String(rawVal) : "-"}
                          </Text>
                        </View>
                      );
                    })}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </ScrollView>
      )}

      {/* 1. ADD ITEM MODAL */}
      <Modal visible={showAddModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add New Item</Text>
              <TouchableOpacity onPress={() => setShowAddModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <Text style={styles.label}>Item Name *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. COTTON CANVAS 12 OZ"
                placeholderTextColor="#9CA3AF"
                value={newItemName}
                onChangeText={setNewItemName}
                autoFocus
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelModalBtn}
                  onPress={() => setShowAddModal(false)}
                >
                  <Text style={styles.cancelModalBtnText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitModalBtn}
                  onPress={handleAddItem}
                  disabled={addingItem}
                >
                  {addingItem ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.submitModalBtnText}>Submit</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* 2. EDIT VENDOR INFO MODAL */}
      <Modal visible={showEditVendorModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Edit Vendor Info ({selectedIds.size} items)
              </Text>
              <TouchableOpacity onPress={() => setShowEditVendorModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 400 }}>
              <View style={styles.modalBody}>
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Vendor Item Name / Code</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="e.g. CC-12-WHITE"
                    placeholderTextColor="#9CA3AF"
                    value={editVendorItem}
                    onChangeText={setEditVendorItem}
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Vendor Name</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Vendor Name"
                    placeholderTextColor="#9CA3AF"
                    value={editVendorName}
                    onChangeText={setEditVendorName}
                  />
                  {vendorsList.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
                      {vendorsList.slice(0, 5).map((v, i) => (
                        <TouchableOpacity
                          key={i}
                          style={styles.vendorQuickChip}
                          onPress={() => setEditVendorName(v)}
                        >
                          <Text style={styles.vendorQuickChipText}>{v}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}
                </View>

                <View style={styles.twoColRow}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.label}>Min Qty</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="0"
                      placeholderTextColor="#9CA3AF"
                      value={editMin}
                      onChangeText={setEditMin}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Max Qty</Text>
                    <TextInput
                      style={styles.modalInput}
                      placeholder="0"
                      placeholderTextColor="#9CA3AF"
                      value={editMax}
                      onChangeText={setEditMax}
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.cancelModalBtn}
                    onPress={() => setShowEditVendorModal(false)}
                  >
                    <Text style={styles.cancelModalBtnText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.submitModalBtn}
                    onPress={handleSaveVendorInfo}
                    disabled={savingVendorInfo}
                  >
                    {savingVendorInfo ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Text style={styles.submitModalBtnText}>Save Vendor Info</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 3. EDIT ITEM NAME MODAL */}
      <Modal visible={showEditNameModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Rename Item</Text>
              <TouchableOpacity onPress={() => setShowEditNameModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <Text style={styles.label}>Old Item Name</Text>
              <Text style={styles.oldNameText}>{targetItemToRename?.item_name}</Text>

              <Text style={[styles.label, { marginTop: 12 }]}>New Item Name *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="Enter new item name"
                placeholderTextColor="#9CA3AF"
                value={newPrimaryName}
                onChangeText={setNewPrimaryName}
                autoFocus
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelModalBtn}
                  onPress={() => setShowEditNameModal(false)}
                >
                  <Text style={styles.cancelModalBtnText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitModalBtn}
                  onPress={handleSaveRenamedItem}
                  disabled={renamingItem}
                >
                  {renamingItem ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.submitModalBtnText}>Save New Name</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* 4. SECONDARY ITEM NAMES (2-5) MODAL */}
      <Modal visible={showSecondaryModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Secondary Names (2-5)</Text>
                <Text style={styles.modalSub}>{targetSecondaryItem?.item_name}</Text>
              </View>
              <TouchableOpacity onPress={() => setShowSecondaryModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }}>
              <View style={styles.modalBody}>
                <Text style={styles.secondaryHintText}>
                  Names automatically uppercase aur trimmed format me save honge. Koi bhi naam duplicate
                  nahi hona chahiye.
                </Text>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Item Name 2</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Secondary Alias 2"
                    placeholderTextColor="#9CA3AF"
                    value={secName2}
                    onChangeText={setSecName2}
                    autoCapitalize="characters"
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Item Name 3</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Secondary Alias 3"
                    placeholderTextColor="#9CA3AF"
                    value={secName3}
                    onChangeText={setSecName3}
                    autoCapitalize="characters"
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Item Name 4</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Secondary Alias 4"
                    placeholderTextColor="#9CA3AF"
                    value={secName4}
                    onChangeText={setSecName4}
                    autoCapitalize="characters"
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Item Name 5</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Secondary Alias 5"
                    placeholderTextColor="#9CA3AF"
                    value={secName5}
                    onChangeText={setSecName5}
                    autoCapitalize="characters"
                  />
                </View>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.cancelModalBtn}
                    onPress={() => setShowSecondaryModal(false)}
                  >
                    <Text style={styles.cancelModalBtnText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.submitModalBtn}
                    onPress={handleSaveSecondaryNames}
                    disabled={savingSecondary}
                  >
                    {savingSecondary ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Text style={styles.submitModalBtnText}>Save Names</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 5. REPLACE ITEM MODAL */}
      <Modal visible={showReplaceModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Find & Replace Item</Text>
              <TouchableOpacity onPress={() => setShowReplaceModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Find Item Name</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Old item name to find"
                  placeholderTextColor="#9CA3AF"
                  value={findItemVal}
                  onChangeText={setFindItemVal}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>Replace With</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="New item name to replace with"
                  placeholderTextColor="#9CA3AF"
                  value={replaceItemVal}
                  onChangeText={setReplaceItemVal}
                />
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelModalBtn}
                  onPress={() => setShowReplaceModal(false)}
                >
                  <Text style={styles.cancelModalBtnText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitModalBtn}
                  onPress={handleReplaceItems}
                  disabled={replacingItems}
                >
                  {replacingItems ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.submitModalBtnText}>Replace</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* 6. DELETE CONFIRMATION MODAL */}
      <Modal visible={showDeleteModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.confirmDeleteCard}>
            <View style={styles.deleteIconWrap}>
              <FontAwesome5 name="trash-alt" size={24} color="#DC2626" />
            </View>
            <Text style={styles.confirmDeleteTitle}>Delete Selected Items?</Text>
            <Text style={styles.confirmDeleteDesc}>
              Kya aap sach me {selectedIds.size} item(s) ko delete karna chahte hain? Ye action
              history log me record hoga.
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelModalBtn}
                onPress={() => setShowDeleteModal(false)}
                disabled={deletingItems}
              >
                <Text style={styles.cancelModalBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.confirmDeleteBtn}
                onPress={handleConfirmDeleteItems}
                disabled={deletingItems}
              >
                {deletingItems ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.confirmDeleteBtnText}>Yes, Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 7. COLUMN VISIBILITY MODAL */}
      <Modal visible={showColumnModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Show / Hide Columns</Text>
              <TouchableOpacity onPress={() => setShowColumnModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 380 }}>
              <View style={styles.columnCheckboxList}>
                {TABLE_COLUMNS.map((col) => {
                  const isVisible = !!colVisibility[col.key];
                  return (
                    <TouchableOpacity
                      key={col.key}
                      style={styles.columnCheckboxRow}
                      onPress={() => toggleCol(col.key)}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.miniCheck, isVisible && styles.miniCheckActive]}>
                        {isVisible && <FontAwesome5 name="check" size={9} color="#FFFFFF" />}
                      </View>
                      <Text style={styles.columnCheckboxText}>{col.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <TouchableOpacity
              style={styles.modalDoneBtn}
              onPress={() => setShowColumnModal(false)}
            >
              <Text style={styles.modalDoneBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 8. SUPABASE SETUP GUIDE MODAL */}
      <Modal visible={showSqlGuideModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 560 }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <FontAwesome5 name="database" size={15} color="#7A0C2E" style={{ marginRight: 8 }} />
                <Text style={styles.modalTitle}>Supabase Database Setup Guide</Text>
              </View>
              <TouchableOpacity onPress={() => setShowSqlGuideModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 440 }}>
              <Text style={styles.guideText}>
                Apne Google Sheet / Excel ke Items Master data ko Supabase me shift karne ke liye ye 2 steps karein:
              </Text>

              <Text style={styles.stepHeading}>Step 1: SQL Editor me Table banayein</Text>
              <Text style={styles.stepDesc}>
                Supabase Dashboard ➔ SQL Editor me jakar niche di gayi query run karein:
              </Text>

              <View style={styles.codeBox}>
                <Text style={styles.codeText}>
                  {`CREATE TABLE IF NOT EXISTS public.items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name TEXT NOT NULL UNIQUE,
  vendor_item_name TEXT DEFAULT '',
  vendor_name TEXT DEFAULT '',
  min_qty NUMERIC DEFAULT 0,
  max_qty NUMERIC DEFAULT 0,
  closing_stock NUMERIC DEFAULT 0,
  in_transit NUMERIC DEFAULT 0,
  out_transit NUMERIC DEFAULT 0,
  stock_36 NUMERIC DEFAULT 0,
  item_url TEXT DEFAULT '',
  item_name_2 TEXT DEFAULT '',
  item_name_3 TEXT DEFAULT '',
  item_name_4 TEXT DEFAULT '',
  item_name_5 TEXT DEFAULT '',
  added_by TEXT DEFAULT 'Unknown',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by TEXT DEFAULT 'Unknown'
);

-- Delete audit history table
CREATE TABLE IF NOT EXISTS public.item_delete_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name TEXT NOT NULL,
  target_sheet TEXT DEFAULT 'Items',
  deleted_by TEXT DEFAULT 'Unknown',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Allow authenticated read/write
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all for authenticated users" ON public.items
  FOR ALL TO authenticated USING (true) WITH CHECK (true);`}
                </Text>
              </View>

              <Text style={styles.stepHeading}>Step 2: Excel / Sheet se Data Import Karein</Text>
              <Text style={styles.stepDesc}>
                1. Apne Google Sheet &quot;Items&quot; ko open karein ➔ File ➔ Download ➔ Comma-separated values (.csv).{"\n"}
                2. Supabase Dashboard ➔ Table Editor ➔ &quot;items&quot; table open karein.{"\n"}
                3. Top right me &quot;Insert&quot; button par click karein ➔ &quot;Import data from CSV&quot; choose karein.{"\n"}
                4. Apni downloaded CSV file upload kar dein. Column headers match karke import ho jayega!
              </Text>
            </ScrollView>

            <TouchableOpacity
              style={styles.modalDoneBtn}
              onPress={() => setShowSqlGuideModal(false)}
            >
              <Text style={styles.modalDoneBtnText}>Got it</Text>
            </TouchableOpacity>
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
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginRight: 12,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  backBtnText: {
    color: "#7A0C2E",
    fontWeight: "700",
    fontSize: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: "800",
    color: "#1F2937",
  },
  subtitle: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 1,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sqlGuideBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  sqlGuideBtnText: {
    color: "#7A0C2E",
    fontSize: 11,
    fontWeight: "700",
  },
  viewToggleGroup: {
    flexDirection: "row",
    backgroundColor: "#F3F4F6",
    borderRadius: 8,
    padding: 2,
  },
  toggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
  },
  toggleBtnActive: {
    backgroundColor: "#7A0C2E",
  },

  // Search & Actions
  searchActionBar: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    gap: 8,
  },
  searchWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 40,
    position: "relative",
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: "#1F2937",
  },
  historyDropdown: {
    position: "absolute",
    top: 44,
    left: 0,
    right: 0,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 8,
    zIndex: 99,
    padding: 10,
  },
  historyHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
    marginBottom: 4,
  },
  historyHeaderText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#9CA3AF",
  },
  clearAllHistoryText: {
    fontSize: 11,
    color: "#DC2626",
    fontWeight: "600",
  },
  emptyHistoryText: {
    fontSize: 12,
    color: "#9CA3AF",
    textAlign: "center",
    paddingVertical: 8,
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
  },
  historyItemText: {
    fontSize: 12,
    color: "#374151",
  },

  // Action Buttons Scroll
  actionButtonsScroll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  actionBtnPrimary: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actionBtnPrimaryText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actionBtnHighlightYellow: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
  },
  actionBtnHighlightPurple: {
    backgroundColor: "#F3E8FF",
    borderColor: "#E9D5FF",
  },
  actionBtnHighlightBlue: {
    backgroundColor: "#DBEAFE",
    borderColor: "#BFDBFE",
  },
  actionBtnText: {
    color: "#374151",
    fontSize: 12,
    fontWeight: "600",
  },
  deleteSelectedBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEE2E2",
    borderWidth: 1,
    borderColor: "#FECACA",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  deleteSelectedBtnText: {
    color: "#DC2626",
    fontSize: 12,
    fontWeight: "700",
  },

  // Stats bar
  statsBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: "#F9FAFB",
  },
  statsText: {
    fontSize: 11,
    color: "#6B7280",
  },
  selectedCountText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7A0C2E",
  },

  // Card View
  cardContainer: {
    padding: 12,
    gap: 10,
  },
  itemCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    padding: 14,
  },
  itemCardSelected: {
    borderColor: "#7A0C2E",
    backgroundColor: "#FDF9FA",
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  cardCheckbox: {
    marginRight: 10,
    marginTop: 2,
  },
  cardItemName: {
    fontSize: 14,
    fontWeight: "800",
    color: "#1F2937",
  },
  cardVendorCode: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
  },
  stockBadge: {
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  stockBadgeLabel: {
    fontSize: 9,
    color: "#6B7280",
    fontWeight: "600",
  },
  stockBadgeValue: {
    fontSize: 13,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  cardDetailsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  cardDetailCol: {
    width: "50%",
    marginBottom: 6,
  },
  detailLabel: {
    fontSize: 10,
    color: "#9CA3AF",
    fontWeight: "600",
  },
  detailVal: {
    fontSize: 12,
    color: "#374151",
    fontWeight: "600",
    marginTop: 1,
  },
  secondaryPillsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginTop: 6,
  },
  secondaryPill: {
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  secondaryPillText: {
    fontSize: 10,
    color: "#4B5563",
    fontWeight: "600",
  },

  // Table View
  tableHorizontalScroll: {
    flex: 1,
  },
  tableWrapper: {
    minWidth: 1400,
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  tableHeaderRow: {
    flexDirection: "row",
    backgroundColor: "#F3F4F6",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  tableHeaderCellCheckbox: {
    width: 44,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    borderRightWidth: 1,
    borderRightColor: "#E5E7EB",
  },
  tableHeaderCell: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRightWidth: 1,
    borderRightColor: "#E5E7EB",
  },
  tableHeaderCellText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#4B5563",
  },
  tableDataRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
    backgroundColor: "#FFFFFF",
  },
  tableDataRowSelected: {
    backgroundColor: "#FDF2F4",
  },
  tableDataCellCheckbox: {
    width: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRightWidth: 1,
    borderRightColor: "#F3F4F6",
  },
  tableDataCell: {
    paddingHorizontal: 8,
    paddingVertical: 9,
    justifyContent: "center",
    borderRightWidth: 1,
    borderRightColor: "#F3F4F6",
  },
  cellText: {
    fontSize: 12,
    color: "#374151",
  },
  cellTextBold: {
    fontWeight: "700",
    color: "#1F2937",
  },
  cellMutedText: {
    fontSize: 12,
    color: "#9CA3AF",
  },
  urlLinkText: {
    fontSize: 11,
    color: "#2563EB",
    fontWeight: "600",
  },

  // Mini Checkbox
  miniCheck: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: "#D1D5DB",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  miniCheckActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },

  // Modals
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    width: "100%",
    maxWidth: 460,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#1F2937",
  },
  modalSub: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
  },
  modalBody: {
    marginTop: 4,
  },
  inputGroup: {
    marginBottom: 12,
  },
  twoColRow: {
    flexDirection: "row",
    marginBottom: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 5,
  },
  modalInput: {
    height: 42,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 13,
    backgroundColor: "#F9FAFB",
    color: "#111827",
  },
  oldNameText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#7A0C2E",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 6,
  },
  secondaryHintText: {
    fontSize: 11,
    color: "#6B7280",
    lineHeight: 16,
    marginBottom: 12,
  },
  vendorQuickChip: {
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginRight: 6,
  },
  vendorQuickChipText: {
    fontSize: 11,
    color: "#374151",
    fontWeight: "600",
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  cancelModalBtn: {
    flex: 1,
    height: 42,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    justifyContent: "center",
    alignItems: "center",
  },
  cancelModalBtnText: {
    color: "#4B5563",
    fontSize: 13,
    fontWeight: "600",
  },
  submitModalBtn: {
    flex: 1,
    height: 42,
    borderRadius: 8,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
  },
  submitModalBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  modalDoneBtn: {
    height: 42,
    borderRadius: 8,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 14,
  },
  modalDoneBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },

  // Column Checkbox
  columnCheckboxList: {
    gap: 8,
  },
  columnCheckboxRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  columnCheckboxText: {
    fontSize: 13,
    color: "#374151",
    marginLeft: 10,
    fontWeight: "500",
  },

  // Confirm Delete Card
  confirmDeleteCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 22,
    width: "100%",
    maxWidth: 420,
    alignItems: "center",
  },
  deleteIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#FEE2E2",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  confirmDeleteTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#1F2937",
    marginBottom: 6,
  },
  confirmDeleteDesc: {
    fontSize: 12,
    color: "#4B5563",
    textAlign: "center",
    lineHeight: 18,
  },
  confirmDeleteBtn: {
    flex: 1,
    height: 42,
    borderRadius: 8,
    backgroundColor: "#DC2626",
    justifyContent: "center",
    alignItems: "center",
  },
  confirmDeleteBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },

  // Setup Guide
  guideText: {
    fontSize: 12,
    color: "#4B5563",
    lineHeight: 18,
    marginBottom: 12,
  },
  stepHeading: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1F2937",
    marginTop: 8,
    marginBottom: 4,
  },
  stepDesc: {
    fontSize: 12,
    color: "#4B5563",
    lineHeight: 18,
    marginBottom: 8,
  },
  codeBox: {
    backgroundColor: "#1F2937",
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  codeText: {
    fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
    fontSize: 11,
    color: "#E5E7EB",
    lineHeight: 16,
  },

  // Empty & Center
  centerBox: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  loadingText: {
    marginTop: 10,
    color: "#4B5563",
    fontSize: 13,
  },
  emptyBox: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#374151",
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 12,
    color: "#6B7280",
    textAlign: "center",
    marginTop: 4,
    maxWidth: 320,
    lineHeight: 17,
  },
  emptyAddBtn: {
    marginTop: 16,
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
  },
  emptyAddBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },
});
