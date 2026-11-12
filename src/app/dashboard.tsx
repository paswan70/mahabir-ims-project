import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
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
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../services/supabase";
import { getTimeGreeting, getUserInitials } from "../utils/user";

type UserProfile = {
  company_name: string;
  email: string | null;
  mobile: string | null;
  access_role: string;
  full_name?: string | null;
  avatar_url?: string | null;
  allowed_pages?: string[] | null;
};

type AppModule = {
  id: string;
  title: string;
  description: string;
  category: "inventory" | "purchase" | "operations" | "tasks" | "account";
  faIcon: string;
  route?: string;
  badge?: string;
};

const ALL_MODULES: AppModule[] = [
  // Inventory Category (matches Apps Script HTML)
  {
    id: "stock",
    title: "IMS In/Out",
    description: "Material inward & outward stock entry and transactions",
    category: "inventory",
    faIcon: "exchange-alt",
    route: "/stock",
    badge: "Active",
  },
  {
    id: "ims-stock",
    title: "IMS Stock",
    description: "Real-time inventory closing stock showcase",
    category: "inventory",
    faIcon: "box",
  },
  {
    id: "segregate",
    title: "Segregate Stock",
    description: "Material inward & outward segregation tracking",
    category: "inventory",
    faIcon: "sync-alt",
  },
  {
    id: "items",
    title: "Items Master",
    description: "Manage all inventory items, codes & details",
    category: "inventory",
    route: "/items",
    faIcon: "boxes",
  },
  {
    id: "roll-stock",
    title: "Roll Stock",
    description: "Fabric / roll based inventory records",
    category: "inventory",
    faIcon: "scroll",
  },
  {
    id: "out-transit",
    title: "Out Transit",
    description: "Material sent out but not yet received",
    category: "inventory",
    faIcon: "truck",
  },
  {
    id: "client-order",
    title: "Approve Send Order",
    description: "Send client orders directly to dispatch",
    category: "inventory",
    faIcon: "paper-plane",
  },
  {
    id: "stock-giver",
    title: "Stock Giver",
    description: "Issued stock responsibility & person tracking",
    category: "inventory",
    faIcon: "dolly",
  },
  {
    id: "return-ims",
    title: "Return IMS",
    description: "Returned stock & defect tracking",
    category: "inventory",
    faIcon: "undo-alt",
  },
  {
    id: "qr-scaner",
    title: "QR Scanner",
    description: "Scan QR code for quick item verification & lookup",
    category: "inventory",
    route: "/qr-scaner",
    faIcon: "qrcode",
  },

  // Purchase Category
  {
    id: "reorder",
    title: "Reorder Planning",
    description: "Automatic & manual reorder for low stock items",
    category: "purchase",
    faIcon: "shopping-cart",
  },
  {
    id: "vendor-followup",
    title: "Vendor Follow-up",
    description: "Track pending vendor confirmations and deliveries",
    category: "purchase",
    faIcon: "user-clock",
  },
  {
    id: "approve",
    title: "Approve Vendor",
    description: "Approve purchase orders & stock requests",
    category: "purchase",
    faIcon: "check-circle",
  },
  {
    id: "purchase-fms",
    title: "Purchase FMS",
    description: "Purchase flow bills entries and tracking system",
    category: "purchase",
    faIcon: "file-invoice",
  },
  {
    id: "allbills-upload",
    title: "All Bills Upload",
    description: "Upload and manage all department bills & invoices",
    category: "purchase",
    faIcon: "file-upload",
  },
  {
    id: "confirmed-ot",
    title: "Unconfirm OT",
    description: "Verify orders quickly for faster client confirmation",
    category: "purchase",
    faIcon: "check",
  },

  // Task Management Category
  {
    id: "task-manager",
    title: "Task Manager",
    description: "Daily task creation, assignment & live tracking",
    category: "tasks",
    faIcon: "tasks",
    route: "/tasks",
    badge: "Active",
  },
  {
    id: "task-form",
    title: "Delegation Form",
    description: "Task delegation and employee assignment",
    category: "tasks",
    faIcon: "user-tag",
    route: "/tasks",
  },
  {
    id: "checklist-form",
    title: "Checklist Form",
    description: "Recurring daily checklist and audit verification",
    category: "tasks",
    faIcon: "clipboard-check",
    route: "/tasks",
  },
  {
    id: "task-activity",
    title: "Task Activity Logs",
    description: "Employee task completion history & live logs",
    category: "tasks",
    faIcon: "history",
    route: "/tasks",
  },

  // Operations Category
  {
    id: "attendance",
    title: "Attendance",
    description: "Employee attendance, punches & timings",
    category: "operations",
    faIcon: "user-check",
  },
  {
    id: "leave",
    title: "Leave Requests",
    description: "Apply, approve and manage team leaves",
    category: "operations",
    faIcon: "calendar-alt",
  },
  {
    id: "reports",
    title: "MIS Reports",
    description: "Operational performance & activity analytics",
    category: "operations",
    faIcon: "chart-line",
  },
  {
    id: "support",
    title: "Meeting Desk",
    description: "Meetings, schedules & operational support",
    category: "operations",
    faIcon: "headset",
  },
  {
    id: "logs",
    title: "Activity Logs",
    description: "User audit actions, timestamps & system changes",
    category: "operations",
    faIcon: "clock",
  },
  {
    id: "generate-qr",
    title: "Generate QR",
    description: "Create & print barcode/QR labels for items",
    category: "operations",
    faIcon: "qrcode",
  },

  // Account Category
  {
    id: "profile",
    title: "My Profile",
    description: "Personal details, role info & photo edit",
    category: "account",
    faIcon: "user-alt",
    route: "/profile",
  },
  {
    id: "users",
    title: "User Management",
    description: "Manage app users, access levels & page permissions",
    category: "account",
    faIcon: "users",
    route: "/users",
  },
  {
    id: "roles",
    title: "Roles & Permissions",
    description: "Admin privileges & operational system rights",
    category: "account",
    faIcon: "shield-alt",
  },
  {
    id: "settings",
    title: "System Settings",
    description: "App preferences, alerts & notifications",
    category: "account",
    faIcon: "cogs",
  },
];

export default function DashboardScreen() {
  const router = useRouter();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearchModal, setShowSearchModal] = useState(false);

  // AI Chatbot Modal State
  const [showAiModal, setShowAiModal] = useState(false);
  const [chatMessages, setChatMessages] = useState<
    { role: "ai" | "user"; text: string }[]
  >([
    {
      role: "ai",
      text: "Namaste! I am Mahabir AI. Need to check stock, delegate a task, or view reports? How can I help you?",
    },
  ]);
  const [chatInput, setChatInput] = useState("");

  // Feedback Modal State
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [feedbackTab, setFeedbackTab] = useState<
    "feedback" | "improvement" | "mistake"
  >("feedback");
  const [feedbackText, setFeedbackText] = useState("");

  // Active Module Drawer / Sheet for mobile-friendly view
  const [activeDetailModule, setActiveDetailModule] =
    useState<AppModule | null>(null);

  // Responsive mobile-first screen layout calculations
  const { width: windowWidth } = useWindowDimensions();
  const isMobile = windowWidth < 600;
  const isSmallScreen = windowWidth < 380;

  const containerPadding = isMobile ? 12 : 20;
  const contentWidth = Math.min(windowWidth - containerPadding * 2, 960);
  const numColumns = isMobile ? 2 : windowWidth < 900 ? 3 : 4;
  const gridGap = isMobile ? 10 : 14;
  const cardWidth = Math.floor(
    (contentWidth - gridGap * (numColumns - 1)) / numColumns,
  );

  const loadProfile = useCallback(async () => {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace("/");
        return;
      }

      const meta = user.user_metadata || {};

      let profileData: any = null;
      try {
        const { data } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();
        profileData = data;
      } catch {
        const { data } = await supabase
          .from("profiles")
          .select("company_name, email, mobile, access_role")
          .eq("id", user.id)
          .maybeSingle();
        profileData = data;
      }

      let localAvatar: string | null = null;
      try {
        localAvatar = localStorage.getItem("mahabir_user_avatar_" + user.id);
      } catch {}

      const combinedProfile: UserProfile = {
        company_name:
          profileData?.company_name || meta.company_name || "Mahabir Group",
        email: user.email || profileData?.email || null,
        mobile: profileData?.mobile || meta.mobile || null,
        access_role: profileData?.access_role || meta.access_role || "User",
        full_name: profileData?.full_name || meta.full_name || null,
        avatar_url:
          profileData?.avatar_url || meta.avatar_url || localAvatar || null,
        allowed_pages: profileData?.allowed_pages || meta.allowed_pages || null,
      };
      setProfile(combinedProfile);
    } catch (error) {
      console.error("Dashboard error:", error);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      loadProfile();
    }, [loadProfile]),
  );

  function handleModuleClick(module: AppModule) {
    const isAdmin = profile?.access_role?.toLowerCase() === "admin";

    // Permission check for non-admin users
    if (
      !isAdmin &&
      profile?.allowed_pages &&
      profile.allowed_pages.length > 0
    ) {
      if (!profile.allowed_pages.includes(module.id)) {
        const msg = `Access Restricted: Aapko "${module.title}" ka access nahi mila hai. Kripya Administrator se contact karein.`;
        if (Platform.OS === "web") {
          window.alert(msg);
        } else {
          Alert.alert("Permission Required", msg);
        }
        return;
      }
    }

    if (module.id === "profile") {
      router.push("/profile" as any);
    } else if (module.id === "users") {
      if (isAdmin) {
        router.push("/users" as any);
      } else {
        const msg =
          "Kewal Administrators hi User Management access kar sakte hain.";
        if (Platform.OS === "web") window.alert(msg);
        else Alert.alert("Access Denied", msg);
      }
    } else if (module.route) {
      router.push(module.route as any);
    } else {
      // Open clean interactive sheet/modal fitted for mobile screen
      setActiveDetailModule(module);
    }
  }

  function sendAiMessage() {
    if (!chatInput.trim()) return;
    const userMsg = chatInput.trim();
    setChatMessages((prev) => [...prev, { role: "user", text: userMsg }]);
    setChatInput("");

    setTimeout(() => {
      let reply =
        "Dhanyawaad! Main Mahabir IMS me aapki request process kar raha hu.";
      if (userMsg.toLowerCase().includes("stock")) {
        reply =
          "Stock update: Aap 'IMS In/Out' module se live entries submit kar sakte hain!";
      } else if (userMsg.toLowerCase().includes("task")) {
        reply =
          "Task assignment: Delegation Form aur Task Manager modules online hain.";
      }
      setChatMessages((prev) => [...prev, { role: "ai", text: reply }]);
    }, 600);
  }

  function submitFeedback() {
    if (!feedbackText.trim()) {
      if (Platform.OS === "web") {
        window.alert("Kripya feedback message enter karein.");
      } else {
        Alert.alert("Notice", "Kripya feedback message enter karein.");
      }
      return;
    }
    const msg = "Aapka feedback successfully submit ho gaya hai. Dhanyawaad!";
    if (Platform.OS === "web") {
      window.alert(msg);
    } else {
      Alert.alert("Success", msg);
    }
    setFeedbackText("");
    setShowFeedbackModal(false);
  }

  const filteredModules = ALL_MODULES.filter((m) => {
    const matchesCategory =
      selectedCategory === "all" || m.category === selectedCategory;
    const matchesSearch =
      m.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.description.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#7A0C2E" />
        <Text style={styles.loadingText}>Loading Mahabir IMS...</Text>
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Profile load nahi ho paya.</Text>
        <TouchableOpacity
          style={styles.loginFallbackBtn}
          onPress={() => router.replace("/")}
        >
          <Text style={styles.loginFallbackText}>Back to Login</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Calculate User Initials (e.g. Sumit Paswan -> SP)
  const userInitials = getUserInitials(profile.full_name, profile.email);

  // Time-based greeting (e.g. Good Morning / Good Afternoon)
  const greeting = getTimeGreeting();

  // User display name
  const displayName =
    profile.full_name || (profile.email ? profile.email.split("@")[0] : "User");

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* 1. TOP HEADER / NAVBAR */}
      <View style={[styles.navbar, { paddingHorizontal: isMobile ? 12 : 16 }]}>
        <View style={styles.navLeft}>
          <Image
            source={require("@/assets/images/mahabir-logo.png")}
            style={[styles.navLogo, isMobile && { width: 32, height: 32 }]}
            resizeMode="contain"
          />
          <View style={styles.brandContainer}>
            {!isSmallScreen && (
              <Text style={styles.navSubBrand}>IMS, PMS & Task System</Text>
            )}
          </View>
        </View>

        <View style={[styles.navRight, isMobile && { gap: 6 }]}>
          {/* Quick Search Button */}
          <TouchableOpacity
            style={[styles.navIconBtn, isMobile && { width: 32, height: 32 }]}
            onPress={() => setShowSearchModal(true)}
            activeOpacity={0.7}
            accessibilityLabel="Search modules"
          >
            <FontAwesome5
              name="search"
              size={isMobile ? 12 : 14}
              color="#4B5563"
            />
          </TouchableOpacity>

          {/* Feedback Button */}
          <TouchableOpacity
            style={[styles.navIconBtn, isMobile && { width: 32, height: 32 }]}
            onPress={() => setShowFeedbackModal(true)}
            activeOpacity={0.7}
            accessibilityLabel="Send feedback"
          >
            <FontAwesome5
              name="comment-alt"
              size={isMobile ? 12 : 14}
              color="#4B5563"
            />
          </TouchableOpacity>

          {/* Profile Avatar Button showing initials (e.g. SP) or Photo */}
          <TouchableOpacity
            style={[
              styles.navAvatarBtn,
              isMobile && { width: 34, height: 34, borderRadius: 17 },
            ]}
            onPress={() => router.push("/profile" as any)}
            activeOpacity={0.8}
            accessibilityLabel="My Profile"
          >
            {profile.avatar_url ? (
              <Image
                source={{ uri: profile.avatar_url }}
                style={[
                  styles.navAvatarImg,
                  isMobile && { width: 34, height: 34, borderRadius: 17 },
                ]}
                resizeMode="cover"
              />
            ) : (
              <Text
                style={[styles.navAvatarInitials, isMobile && { fontSize: 12 }]}
              >
                {userInitials}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 2. SUB-HEADER BREADCRUMB BAR */}
      <View
        style={[styles.subHeader, { paddingHorizontal: isMobile ? 12 : 16 }]}
      >
        <View style={styles.breadcrumbBox}>
          <Text style={styles.breadcrumbTitle}>Dashboard</Text>
          <Text style={styles.breadcrumbDivider}>/</Text>
          <Text style={styles.breadcrumbSubtitle} numberOfLines={1}>
            {profile.company_name || "Mahabir Group"}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View
          style={[styles.container, { paddingHorizontal: containerPadding }]}
        >
          {/* 3. TIME-BASED GREETING HERO CARD (No Email, shows Good Morning/Afternoon + Name) */}
          <View
            style={[
              styles.welcomeCard,
              {
                padding: isMobile ? 14 : 20,
                marginBottom: isMobile ? 14 : 20,
              },
            ]}
          >
            <View style={styles.welcomeTextGroup}>
              <Text
                style={[
                  styles.welcomeGreeting,
                  isMobile && { fontSize: 16, lineHeight: 22 },
                ]}
                numberOfLines={2}
              >
                {greeting}, {displayName}!
              </Text>
              <Text
                style={[
                  styles.welcomeCompany,
                  isMobile && { fontSize: 12, marginTop: 2 },
                ]}
                numberOfLines={1}
              >
                {profile.company_name || "Mahabir Group"}
              </Text>
            </View>

            <TouchableOpacity
              style={[
                styles.rolePill,
                isMobile && { paddingHorizontal: 9, paddingVertical: 4 },
              ]}
              onPress={() => router.push("/profile" as any)}
              activeOpacity={0.8}
            >
              <FontAwesome5
                name="user-shield"
                size={isMobile ? 10 : 11}
                color="#FFFFFF"
                style={{ marginRight: 5 }}
              />
              <Text style={[styles.rolePillText, isMobile && { fontSize: 10 }]}>
                {profile.access_role || "User"}
              </Text>
            </TouchableOpacity>
          </View>

          {/* 4. CATEGORY SELECTOR CHIPS with FontAwesome Icons */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryChipsContainer}
          >
            {[
              { id: "all", label: "All Modules", icon: "th-large" },
              { id: "tasks", label: "Task Management", icon: "clipboard-list" },
              { id: "inventory", label: "Inventory", icon: "boxes" },
              { id: "purchase", label: "Purchase", icon: "shopping-cart" },
              { id: "operations", label: "Operations", icon: "tasks" },
              { id: "account", label: "Account", icon: "user-cog" },
            ].map((cat) => (
              <TouchableOpacity
                key={cat.id}
                style={[
                  styles.categoryChip,
                  selectedCategory === cat.id && styles.categoryChipActive,
                  isMobile && { paddingHorizontal: 12, paddingVertical: 6 },
                ]}
                onPress={() => setSelectedCategory(cat.id)}
                activeOpacity={0.8}
              >
                <FontAwesome5
                  name={cat.icon}
                  size={12}
                  color={selectedCategory === cat.id ? "#FFFFFF" : "#4B5563"}
                  style={{ marginRight: 6 }}
                />
                <Text
                  style={[
                    styles.categoryChipText,
                    selectedCategory === cat.id &&
                      styles.categoryChipTextActive,
                    isMobile && { fontSize: 12 },
                  ]}
                >
                  {cat.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* 5. MODULES GRID */}
          <Text style={styles.sectionHeader}>
            {selectedCategory === "all"
              ? "All Systems & Workflows"
              : `${selectedCategory.toUpperCase()} Modules`}{" "}
            ({filteredModules.length})
          </Text>

          <View style={[styles.modulesGrid, { gap: gridGap }]}>
            {filteredModules.map((module) => (
              <TouchableOpacity
                key={module.id}
                style={[
                  styles.moduleCard,
                  {
                    width: cardWidth,
                    padding: isMobile ? 12 : 16,
                  },
                ]}
                onPress={() => handleModuleClick(module)}
                activeOpacity={0.85}
              >
                <View style={styles.moduleTopRow}>
                  <View
                    style={[
                      styles.moduleIconBox,
                      isMobile && { width: 34, height: 34, borderRadius: 8 },
                    ]}
                  >
                    <FontAwesome5
                      name={module.faIcon}
                      size={isMobile ? 15 : 18}
                      color="#7A0C2E"
                    />
                  </View>
                  {module.badge && (
                    <View
                      style={[
                        styles.activePill,
                        isMobile && {
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.activePillText,
                          isMobile && { fontSize: 9 },
                        ]}
                      >
                        {module.badge}
                      </Text>
                    </View>
                  )}
                </View>

                <Text
                  style={[
                    styles.moduleTitle,
                    isMobile && { fontSize: 13, marginTop: 8 },
                  ]}
                  numberOfLines={1}
                >
                  {module.title}
                </Text>
                <Text
                  style={[
                    styles.moduleDesc,
                    isMobile && { fontSize: 11, minHeight: 28 },
                  ]}
                  numberOfLines={2}
                >
                  {module.description}
                </Text>

                <View style={styles.moduleCardFooter}>
                  <Text style={[styles.openText, isMobile && { fontSize: 11 }]}>
                    Open
                  </Text>
                  <FontAwesome5
                    name="arrow-right"
                    size={isMobile ? 9 : 11}
                    color="#7A0C2E"
                  />
                </View>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.footerNote}>
            Mahabir IMS, PMS and Task System © 2026
          </Text>
        </View>
      </ScrollView>

      {/* 6. FLOATING MAHABIR AI CHATBOT TRIGGER BUTTON */}
      <TouchableOpacity
        style={styles.floatingAiBtn}
        onPress={() => setShowAiModal(true)}
        activeOpacity={0.85}
      >
        <FontAwesome5 name="robot" size={24} color="#FFFFFF" />
        <View style={styles.aiBadgeDot} />
      </TouchableOpacity>

      {/* 7. SEARCH MODAL */}
      <Modal visible={showSearchModal} transparent animationType="fade">
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.searchModalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalHeading}>Search IMS Modules</Text>
              <TouchableOpacity onPress={() => setShowSearchModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.searchModalInput}
              placeholder="Search stock, purchase, task, attendance..."
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
            />

            <ScrollView style={{ maxHeight: 360 }}>
              {filteredModules.slice(0, 10).map((m) => (
                <TouchableOpacity
                  key={m.id}
                  style={styles.searchResultItem}
                  onPress={() => {
                    setShowSearchModal(false);
                    handleModuleClick(m);
                  }}
                >
                  <View style={styles.searchIconBox}>
                    <FontAwesome5 name={m.faIcon} size={15} color="#7A0C2E" />
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.searchResultTitle}>{m.title}</Text>
                    <Text style={styles.searchResultDesc} numberOfLines={1}>
                      {m.description}
                    </Text>
                  </View>
                  <FontAwesome5
                    name="chevron-right"
                    size={11}
                    color="#9CA3AF"
                  />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </SafeAreaView>
      </Modal>

      {/* 8. MAHABIR AI CHATBOT PANEL MODAL */}
      <Modal visible={showAiModal} transparent animationType="slide">
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.aiChatModalCard}>
            <View style={styles.aiModalHeader}>
              <View style={styles.aiHeaderLeft}>
                <View style={styles.aiAvatarBox}>
                  <FontAwesome5 name="robot" size={16} color="#FFFFFF" />
                </View>
                <View>
                  <Text style={styles.aiHeaderTitle}>Mahabir AI</Text>
                  <Text style={styles.aiHeaderSubtitle}>
                    IMS Intelligent Assistant
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setShowAiModal(false)}>
                <FontAwesome5 name="times" size={16} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.aiChatMessagesArea}>
              {chatMessages.map((msg, index) => (
                <View
                  key={index}
                  style={[
                    styles.chatBubble,
                    msg.role === "user" ? styles.userBubble : styles.aiBubble,
                  ]}
                >
                  <Text
                    style={
                      msg.role === "user"
                        ? styles.userBubbleText
                        : styles.aiBubbleText
                    }
                  >
                    {msg.text}
                  </Text>
                </View>
              ))}
            </ScrollView>

            <View style={styles.aiInputArea}>
              <TextInput
                style={styles.aiTextInput}
                placeholder="Type your message..."
                placeholderTextColor="#9CA3AF"
                value={chatInput}
                onChangeText={setChatInput}
                onSubmitEditing={sendAiMessage}
              />
              <TouchableOpacity
                style={styles.aiSendBtn}
                onPress={sendAiMessage}
              >
                <FontAwesome5 name="paper-plane" size={13} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* 9. FEEDBACK & SUGGESTIONS MODAL */}
      <Modal visible={showFeedbackModal} transparent animationType="fade">
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.feedbackModalCard}>
            <View style={styles.modalHeaderRow}>
              <View>
                <Text style={styles.modalHeading}>Feedback & Suggestions</Text>
                <Text style={styles.feedbackSubtitle}>
                  Share your ideas or report an issue
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowFeedbackModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* Tabs */}
            <View style={styles.feedbackTabsRow}>
              {[
                { id: "feedback", label: "Feedback", icon: "comment-alt" },
                { id: "improvement", label: "Improvement", icon: "lightbulb" },
                { id: "mistake", label: "Mistake", icon: "bug" },
              ].map((tab) => (
                <TouchableOpacity
                  key={tab.id}
                  style={[
                    styles.feedbackTabBtn,
                    feedbackTab === tab.id && styles.feedbackTabBtnActive,
                  ]}
                  onPress={() => setFeedbackTab(tab.id as any)}
                >
                  <FontAwesome5
                    name={tab.icon}
                    size={11}
                    color={feedbackTab === tab.id ? "#7A0C2E" : "#6B7280"}
                    style={{ marginRight: 5 }}
                  />
                  <Text
                    style={[
                      styles.feedbackTabBtnText,
                      feedbackTab === tab.id && styles.feedbackTabBtnTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              style={styles.feedbackTextArea}
              multiline
              numberOfLines={4}
              placeholder={
                feedbackTab === "feedback"
                  ? "Share your overall experience or comments..."
                  : feedbackTab === "improvement"
                    ? "What features or changes would improve your workflow?"
                    : "Describe the mistake or bug encountered..."
              }
              placeholderTextColor="#9CA3AF"
              value={feedbackText}
              onChangeText={setFeedbackText}
            />

            <TouchableOpacity
              style={styles.feedbackSubmitBtn}
              onPress={submitFeedback}
            >
              <FontAwesome5
                name="paper-plane"
                size={13}
                color="#FFFFFF"
                style={{ marginRight: 7 }}
              />
              <Text style={styles.feedbackSubmitText}>Submit</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

      {/* 10. INTERACTIVE MODULE DETAIL MODAL (Perfect Mobile Fit) */}
      <Modal visible={!!activeDetailModule} transparent animationType="slide">
        <SafeAreaView style={styles.modalBackdrop}>
          <View
            style={[
              styles.moduleModalCard,
              isMobile && { width: "94%", padding: 18 },
            ]}
          >
            {/* Modal Header */}
            <View style={styles.moduleModalHeader}>
              <View style={styles.moduleModalTitleRow}>
                <View style={styles.moduleModalIconBox}>
                  <FontAwesome5
                    name={activeDetailModule?.faIcon || "box"}
                    size={20}
                    color="#7A0C2E"
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.moduleModalTitle} numberOfLines={1}>
                    {activeDetailModule?.title}
                  </Text>
                  <Text style={styles.moduleModalCategory}>
                    {activeDetailModule?.category?.toUpperCase()} WORKFLOW
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setActiveDetailModule(null)}
                style={styles.moduleModalCloseBtn}
                accessibilityLabel="Close module details"
              >
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* Description */}
            <Text style={styles.moduleModalDesc}>
              {activeDetailModule?.description}
            </Text>

            {/* Live System Status Pill */}
            <View style={styles.moduleStatusBox}>
              <View style={styles.moduleStatusDot} />
              <Text style={styles.moduleStatusText}>
                Live Connected with Mahabir Cloud Database
              </Text>
            </View>

            {/* Dynamic Action Buttons based on Module */}
            <View style={styles.moduleModalActions}>
              {activeDetailModule?.id === "ims-stock" ? (
                <TouchableOpacity
                  style={styles.modulePrimaryBtn}
                  onPress={() => {
                    setActiveDetailModule(null);
                    router.push("/stock" as any);
                  }}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="exchange-alt"
                    size={13}
                    color="#FFFFFF"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.modulePrimaryBtnText}>
                    Open In/Out Transactions
                  </Text>
                </TouchableOpacity>
              ) : activeDetailModule?.id === "profile" ? (
                <TouchableOpacity
                  style={styles.modulePrimaryBtn}
                  onPress={() => {
                    setActiveDetailModule(null);
                    router.push("/profile" as any);
                  }}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="user"
                    size={13}
                    color="#FFFFFF"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.modulePrimaryBtnText}>
                    View My Profile
                  </Text>
                </TouchableOpacity>
              ) : activeDetailModule?.id === "users" ? (
                <TouchableOpacity
                  style={styles.modulePrimaryBtn}
                  onPress={() => {
                    setActiveDetailModule(null);
                    router.push("/users" as any);
                  }}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="users-cog"
                    size={13}
                    color="#FFFFFF"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.modulePrimaryBtnText}>
                    Manage Users & Permissions
                  </Text>
                </TouchableOpacity>
              ) : activeDetailModule?.category === "tasks" ? (
                <TouchableOpacity
                  style={styles.modulePrimaryBtn}
                  onPress={() => {
                    setActiveDetailModule(null);
                    router.push("/tasks" as any);
                  }}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="tasks"
                    size={13}
                    color="#FFFFFF"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.modulePrimaryBtnText}>
                    Open Task Management System
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.modulePrimaryBtn}
                  onPress={() => {
                    setActiveDetailModule(null);
                    router.push("/stock" as any);
                  }}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="layer-group"
                    size={13}
                    color="#FFFFFF"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.modulePrimaryBtnText}>
                    Launch Inventory Operations
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.moduleSecondaryBtn}
                onPress={() => setActiveDetailModule(null)}
                activeOpacity={0.8}
              >
                <Text style={styles.moduleSecondaryBtnText}>Close</Text>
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
    backgroundColor: "#F9FAFB",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    padding: 20,
  },
  loadingText: {
    marginTop: 12,
    color: "#4B5563",
    fontSize: 15,
  },
  errorText: {
    color: "#7A0C2E",
    fontSize: 15,
    marginBottom: 12,
  },
  loginFallbackBtn: {
    backgroundColor: "#7A0C2E",
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
  },
  loginFallbackText: {
    color: "#FFFFFF",
    fontWeight: "600",
  },

  // Navbar
  navbar: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
    shadowColor: "#000",
    shadowOpacity: 0.03,
    shadowRadius: 5,
    elevation: 2,
    zIndex: 10,
  },
  navLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  navLogo: {
    width: 38,
    height: 38,
  },
  brandContainer: {
    justifyContent: "center",
  },
  navBrand: {
    fontSize: 17,
    fontWeight: "800",
    color: "#7A0C2E",
    letterSpacing: 0.5,
  },
  navSubBrand: {
    fontSize: 10,
    color: "#6B7280",
  },
  navRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  navIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
  },
  activeUsersBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#10B981",
    marginRight: 5,
  },
  activeCountText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#065F46",
  },

  // Navbar Profile Avatar (Replaces Logout Button)
  navAvatarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "#FCE7EB",
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2,
    overflow: "hidden",
  },
  navAvatarImg: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  navAvatarInitials: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.5,
  },

  // SubHeader Breadcrumb
  subHeader: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  breadcrumbBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  breadcrumbTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  breadcrumbDivider: {
    color: "#9CA3AF",
  },
  breadcrumbSubtitle: {
    fontSize: 13,
    color: "#6B7280",
  },
  liveTagBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  liveTag: {
    fontSize: 12,
    fontWeight: "600",
    color: "#059669",
  },

  scrollContent: {
    paddingVertical: 16,
  },
  container: {
    width: "100%",
    maxWidth: 960,
    alignSelf: "center",
  },

  // Welcome Hero Card (Time-based greeting, no raw email)
  welcomeCard: {
    backgroundColor: "#7A0C2E",
    borderRadius: 16,
    padding: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 3,
  },
  welcomeTextGroup: {
    flex: 1,
  },
  welcomeGreeting: {
    fontSize: 21,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  welcomeCompany: {
    fontSize: 14,
    fontWeight: "500",
    color: "#FDE8E8",
    marginTop: 4,
  },
  rolePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  rolePillText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },

  // Category Chips
  categoryChipsContainer: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 18,
    paddingVertical: 4,
  },
  categoryChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  categoryChipActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#4B5563",
  },
  categoryChipTextActive: {
    color: "#FFFFFF",
  },

  sectionHeader: {
    fontSize: 16,
    fontWeight: "700",
    color: "#1F2937",
    marginBottom: 14,
  },

  // Grid
  modulesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-start",
  },
  moduleCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
    marginBottom: 4,
  },
  moduleTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  moduleIconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: "#FDF2F4",
    justifyContent: "center",
    alignItems: "center",
  },
  activePill: {
    backgroundColor: "#D1FAE5",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  activePillText: {
    color: "#065F46",
    fontSize: 10,
    fontWeight: "700",
  },
  moduleTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1F2937",
    marginBottom: 4,
  },
  moduleDesc: {
    fontSize: 12,
    color: "#6B7280",
    lineHeight: 16,
    minHeight: 32,
  },
  moduleCardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  openText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#7A0C2E",
  },

  footerNote: {
    textAlign: "center",
    fontSize: 12,
    color: "#9CA3AF",
    marginTop: 30,
    marginBottom: 20,
  },

  // Floating AI Chatbot Button
  floatingAiBtn: {
    position: "absolute",
    bottom: 24,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  aiBadgeDot: {
    position: "absolute",
    top: 2,
    right: 2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#10B981",
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },

  // Modal Backdrop
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },

  // Search Modal
  searchModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    width: "100%",
    maxWidth: 500,
    padding: 18,
  },
  modalHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  modalHeading: {
    fontSize: 17,
    fontWeight: "700",
    color: "#111827",
  },
  searchModalInput: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 12,
  },
  searchResultItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  searchIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "#FDF2F4",
    justifyContent: "center",
    alignItems: "center",
  },
  searchResultTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#1F2937",
  },
  searchResultDesc: {
    fontSize: 11,
    color: "#6B7280",
  },

  // AI Chat Modal
  aiChatModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    width: "100%",
    maxWidth: 440,
    height: 520,
    overflow: "hidden",
  },
  aiModalHeader: {
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  aiHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  aiAvatarBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  aiHeaderTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  aiHeaderSubtitle: {
    fontSize: 11,
    color: "#FBCFE8",
  },
  aiChatMessagesArea: {
    flex: 1,
    padding: 14,
    backgroundColor: "#F9FAFB",
  },
  chatBubble: {
    padding: 10,
    borderRadius: 12,
    marginBottom: 10,
    maxWidth: "85%",
  },
  aiBubble: {
    backgroundColor: "#FFFFFF",
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  userBubble: {
    backgroundColor: "#7A0C2E",
    alignSelf: "flex-end",
  },
  aiBubbleText: {
    fontSize: 13,
    color: "#1F2937",
    lineHeight: 18,
  },
  userBubbleText: {
    fontSize: 13,
    color: "#FFFFFF",
    lineHeight: 18,
  },
  aiInputArea: {
    flexDirection: "row",
    padding: 10,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    gap: 8,
  },
  aiTextInput: {
    flex: 1,
    backgroundColor: "#F3F4F6",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 13,
  },
  aiSendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
  },

  // Feedback Modal
  feedbackModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    width: "100%",
    maxWidth: 480,
    padding: 20,
  },
  feedbackSubtitle: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
  feedbackTabsRow: {
    flexDirection: "row",
    backgroundColor: "#F3F4F6",
    borderRadius: 10,
    padding: 3,
    marginVertical: 14,
  },
  feedbackTabBtn: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 7,
    borderRadius: 8,
  },
  feedbackTabBtnActive: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  feedbackTabBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#4B5563",
  },
  feedbackTabBtnTextActive: {
    color: "#7A0C2E",
    fontWeight: "700",
  },
  feedbackTextArea: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 10,
    padding: 12,
    fontSize: 13,
    textAlignVertical: "top",
    minHeight: 100,
    marginBottom: 16,
  },
  feedbackSubmitBtn: {
    flexDirection: "row",
    justifyContent: "center",
    backgroundColor: "#7A0C2E",
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  feedbackSubmitText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },

  // Interactive Module Detail Modal (Responsive Mobile-First)
  moduleModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    width: "100%",
    maxWidth: 520,
    padding: 20,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 6,
  },
  moduleModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
  },
  moduleModalTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  moduleModalIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#FDF2F4",
    justifyContent: "center",
    alignItems: "center",
  },
  moduleModalTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#1F2937",
  },
  moduleModalCategory: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7A0C2E",
    marginTop: 2,
    letterSpacing: 0.5,
  },
  moduleModalCloseBtn: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: "#F3F4F6",
    marginLeft: 8,
  },
  moduleModalDesc: {
    fontSize: 13,
    color: "#4B5563",
    lineHeight: 19,
    marginBottom: 16,
  },
  moduleStatusBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: 18,
  },
  moduleStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#10B981",
    marginRight: 8,
  },
  moduleStatusText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#065F46",
  },
  moduleModalActions: {
    gap: 10,
  },
  modulePrimaryBtn: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingVertical: 12,
    borderRadius: 10,
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 3,
  },
  modulePrimaryBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
  moduleSecondaryBtn: {
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F3F4F6",
    paddingVertical: 10,
    borderRadius: 10,
  },
  moduleSecondaryBtnText: {
    color: "#4B5563",
    fontWeight: "600",
    fontSize: 13,
  },
});
