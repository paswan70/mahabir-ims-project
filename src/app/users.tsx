import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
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
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import * as Clipboard from "expo-clipboard";
import { supabase, supabaseSecondary } from "../services/supabase";
import { getUserInitials } from "../utils/user";

export type UserItem = {
  id: string;
  email: string | null;
  mobile: string | null;
  company_name: string | null;
  access_role: string;
  full_name?: string | null;
  allowed_pages?: string[];
  created_at?: string;
};

const AVAILABLE_MODULES = [
  { id: "stock", title: "IMS In/Out Entry", category: "Inventory" },
  { id: "ims-stock", title: "IMS Stock", category: "Inventory" },
  { id: "segregate", title: "Segregate Stock", category: "Inventory" },
  { id: "items", title: "Items Master", category: "Inventory" },
  { id: "roll-stock", title: "Roll Stock", category: "Inventory" },
  { id: "out-transit", title: "Out Transit", category: "Inventory" },
  { id: "client-order", title: "Approve Send Order", category: "Inventory" },
  { id: "stock-giver", title: "Stock Giver", category: "Inventory" },
  { id: "return-ims", title: "Return IMS", category: "Inventory" },
  { id: "qr-scaner", title: "QR Scanner", category: "Inventory" },
  { id: "reorder", title: "Reorder Planning", category: "Purchase" },
  { id: "vendor-followup", title: "Vendor Follow-up", category: "Purchase" },
  { id: "approve", title: "Approve Vendor", category: "Purchase" },
  { id: "purchase-fms", title: "Purchase FMS", category: "Purchase" },
  { id: "allbills-upload", title: "All Bills Upload", category: "Purchase" },
  { id: "confirmed-ot", title: "Unconfirm OT", category: "Purchase" },
  { id: "task-manager", title: "Task Management System", category: "Tasks" },
  { id: "task-form", title: "Delegation Form", category: "Tasks" },
  { id: "checklist-form", title: "Checklist Form", category: "Tasks" },
  { id: "attendance", title: "Attendance", category: "Operations" },
  { id: "leave", title: "Leave Requests", category: "Operations" },
  { id: "reports", title: "MIS Reports", category: "Operations" },
  { id: "support", title: "Meeting Desk", category: "Operations" },
  { id: "logs", title: "Activity Logs", category: "Operations" },
  { id: "generate-qr", title: "Generate QR", category: "Operations" },
  { id: "profile", title: "My Profile", category: "Account" },
  { id: "settings", title: "System Settings", category: "Account" },
];

export default function UsersScreen() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [usersList, setUsersList] = useState<UserItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [currentAdminId, setCurrentAdminId] = useState<string | null>(null);

  // Create User States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(true);
  const [newMobile, setNewMobile] = useState("");
  const [newRole, setNewRole] = useState("Staff");
  const [selectedAllowedPages, setSelectedAllowedPages] = useState<string[]>([
    "stock",
    "ims-stock",
    "items",
  ]);

  // Newly Created User Credentials Success Modal
  const [createdCreds, setCreatedCreds] = useState<{
    fullName: string;
    email: string;
    password: string;
    role: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Edit User States
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editMobile, setEditMobile] = useState("");
  const [editCompany, setEditCompany] = useState("");
  const [editRole, setEditRole] = useState("Staff");
  const [editAllowedPages, setEditAllowedPages] = useState<string[]>([]);
  const [editNewPassword, setEditNewPassword] = useState("");
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [updatingUser, setUpdatingUser] = useState(false);
  const [sendingResetLink, setSendingResetLink] = useState(false);

  // Delete User Confirmation Modal States
  const [userToDelete, setUserToDelete] = useState<UserItem | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  useEffect(() => {
    checkAdminAndFetchUsers();
  }, []);

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  function generateRandomPassword() {
    const randomDigits = Math.floor(1000 + Math.random() * 9000);
    const pass = `Mahabir@${randomDigits}`;
    setNewPassword(pass);
    setShowNewPassword(true);
  }

  async function checkAdminAndFetchUsers() {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace("/");
        return;
      }

      setCurrentAdminId(user.id);

      // Check access_role
      const { data: currentProfile } = await supabase
        .from("profiles")
        .select("access_role")
        .eq("id", user.id)
        .maybeSingle();

      const userRole = currentProfile?.access_role || "User";
      if (userRole.toLowerCase() !== "admin") {
        setIsAdmin(false);
        setLoading(false);
        return;
      }

      setIsAdmin(true);
      fetchUsers();
    } catch (err) {
      console.error("Auth check error:", err);
      setLoading(false);
    }
  }

  async function fetchUsers() {
    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .order("created_at", { ascending: false });

      if (!error && data && data.length > 0) {
        setUsersList(data as UserItem[]);
        try {
          localStorage.setItem("mahabir_cached_users", JSON.stringify(data));
        } catch {}
      } else {
        // Fallback to cached users if database RLS is restricting full view
        try {
          const cached = localStorage.getItem("mahabir_cached_users");
          if (cached) {
            setUsersList(JSON.parse(cached));
          }
        } catch {}
      }
    } catch (err) {
      console.error("Load users error:", err);
    } finally {
      setLoading(false);
    }
  }

  function toggleAllowedPage(pageId: string, isEdit: boolean = false) {
    if (isEdit) {
      setEditAllowedPages((prev) =>
        prev.includes(pageId)
          ? prev.filter((p) => p !== pageId)
          : [...prev, pageId]
      );
    } else {
      setSelectedAllowedPages((prev) =>
        prev.includes(pageId)
          ? prev.filter((p) => p !== pageId)
          : [...prev, pageId]
      );
    }
  }

  function selectAllPages(isEdit: boolean = false) {
    const allIds = AVAILABLE_MODULES.map((m) => m.id);
    if (isEdit) {
      setEditAllowedPages(allIds);
    } else {
      setSelectedAllowedPages(allIds);
    }
  }

  function deselectAllPages(isEdit: boolean = false) {
    if (isEdit) {
      setEditAllowedPages([]);
    } else {
      setSelectedAllowedPages([]);
    }
  }

  // --- Create User Handler ---
  async function handleCreateUser() {
    const email = newEmail.trim();
    const pass = newPassword.trim();

    if (!email || !pass) {
      notify("Required", "Email aur Password dono zaroori hain.");
      return;
    }

    if (pass.length < 6) {
      notify("Validation", "Password kam se kam 6 characters ka hona chahiye.");
      return;
    }

    setCreating(true);
    try {
      // 1. Sign up user using secondary client without altering admin session
      const { data, error } = await supabaseSecondary.auth.signUp({
        email: email,
        password: pass,
        options: {
          data: {
            full_name: newFullName.trim(),
            mobile: newMobile.trim(),
            access_role: newRole,
            allowed_pages: selectedAllowedPages,
          },
        },
      });

      if (error) {
        notify("Create User Error", error.message);
        return;
      }

      // 2. Insert or ensure profiles entry
      const newUserId = data.user?.id || ("user-" + Date.now());
      try {
        await supabase.from("profiles").upsert({
          id: newUserId,
          email: email,
          mobile: newMobile.trim(),
          access_role: newRole,
          company_name: "Mahabir Group",
          full_name: newFullName.trim(),
          allowed_pages: selectedAllowedPages,
        });
      } catch (insErr: any) {
        console.warn("Profiles upsert fallback:", insErr.message);
        await supabase.from("profiles").upsert({
          id: newUserId,
          email: email,
          mobile: newMobile.trim(),
          access_role: newRole,
          company_name: "Mahabir Group",
        });
      }

      // 3. Immediately add user to local list for instant screen update
      const createdItem: UserItem = {
        id: newUserId,
        email: email,
        mobile: newMobile.trim(),
        company_name: "Mahabir Group",
        access_role: newRole,
        full_name: newFullName.trim(),
        allowed_pages: selectedAllowedPages,
      };

      setUsersList((prev) => {
        const updated = [
          createdItem,
          ...prev.filter((u) => u.email !== createdItem.email),
        ];
        try {
          localStorage.setItem("mahabir_cached_users", JSON.stringify(updated));
        } catch {}
        return updated;
      });

      // Save credentials for the success modal so Admin can copy & hand over
      setCreatedCreds({
        fullName: newFullName.trim(),
        email: email,
        password: pass,
        role: newRole,
      });

      // Reset Create Form
      setNewFullName("");
      setNewEmail("");
      setNewPassword("");
      setNewMobile("");
      setNewRole("Staff");
      setSelectedAllowedPages(["stock", "ims-stock", "items"]);
      setShowCreateModal(false);

      fetchUsers();
    } catch (err: any) {
      console.error("Create user error:", err);
      notify("Error", err.message || "User create nahi ho saka.");
    } finally {
      setCreating(false);
    }
  }

  // --- Copy Credentials to Clipboard ---
  async function handleCopyCredentials() {
    if (!createdCreds) return;
    const credsText = `*Mahabir IMS Login Credentials*\n👤 Name: ${
      createdCreds.fullName || "User"
    }\n📧 Email: ${createdCreds.email}\n🔑 Password: ${
      createdCreds.password
    }\n🛡️ Role: ${createdCreds.role}\n\nLogin directly in Mahabir IMS App!`;

    try {
      await Clipboard.setStringAsync(credsText);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2500);
    } catch (e) {
      console.warn("Clipboard copy fallback:", e);
    }
  }

  // --- Open Edit User Modal ---
  function openEditUser(user: UserItem) {
    setEditingUser(user);
    setEditFullName(user.full_name || "");
    setEditMobile(user.mobile || "");
    setEditCompany(user.company_name || "Mahabir Group");
    setEditRole(user.access_role || "Staff");
    setEditAllowedPages(
      user.allowed_pages || ["stock", "ims-stock", "items"]
    );
    setEditNewPassword("");
    setShowEditPassword(false);
  }

  // --- Save Edited User Details & Permissions ---
  async function handleSaveEditedUser() {
    if (!editingUser) return;
    setUpdatingUser(true);

    try {
      // 1. Update profiles table
      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: editFullName.trim(),
          mobile: editMobile.trim(),
          company_name: editCompany.trim(),
          access_role: editRole,
          allowed_pages: editAllowedPages,
        })
        .eq("id", editingUser.id);

      if (error) {
        notify("Update Error", error.message);
        return;
      }

      // 2. If Admin entered a new password, attempt password reset via RPC or notice
      if (editNewPassword.trim()) {
        try {
          const { error: rpcErr } = await supabase.rpc(
            "admin_reset_user_password",
            {
              target_user_id: editingUser.id,
              new_plain_password: editNewPassword.trim(),
            }
          );
          if (rpcErr) {
            // Fallback: send password reset email
            await supabase.auth.resetPasswordForEmail(
              editingUser.email || ""
            );
            notify(
              "Password Notice",
              `Direct database password reset RPC not configured yet. Humne ${editingUser.email} par password reset link send kar diya hai!`
            );
          } else {
            notify(
              "Password Updated",
              `${editingUser.email} ka password successfully update ho gaya!`
            );
          }
        } catch {
          // If RPC not present, send reset email
          if (editingUser.email) {
            await supabase.auth.resetPasswordForEmail(editingUser.email);
          }
        }
      }

      // 3. Update local state
      setUsersList((prev) =>
        prev.map((u) =>
          u.id === editingUser.id
            ? {
                ...u,
                full_name: editFullName.trim(),
                mobile: editMobile.trim(),
                company_name: editCompany.trim(),
                access_role: editRole,
                allowed_pages: editAllowedPages,
              }
            : u
        )
      );

      notify(
        "User Updated",
        `${editFullName || editingUser.email} ke details update ho gaye hain.`
      );
      setEditingUser(null);
      fetchUsers();
    } catch (err: any) {
      console.error("Save edit user error:", err);
      notify("Error", err.message || "User update nahi ho saka.");
    } finally {
      setUpdatingUser(false);
    }
  }

  // --- Send Password Reset Email directly for a user ---
  async function handleSendResetEmailForUser() {
    if (!editingUser?.email) return;
    setSendingResetLink(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        editingUser.email
      );
      if (error) {
        notify("Error", error.message);
      } else {
        notify(
          "Link Sent!",
          `Password reset link has been sent to ${editingUser.email}. User inbox ya spam folder check karein.`
        );
      }
    } catch (err: any) {
      notify("Error", err.message || "Reset link nahi send ho paya.");
    } finally {
      setSendingResetLink(false);
    }
  }

  // --- Delete User ---
  async function handleConfirmDeleteUser() {
    if (!userToDelete) return;

    if (userToDelete.id === currentAdminId) {
      notify(
        "Action Blocked",
        "Aap apna khud ka admin account delete nahi kar sakte."
      );
      setUserToDelete(null);
      return;
    }

    setDeletingUser(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .delete()
        .eq("id", userToDelete.id);

      if (error) {
        notify("Delete Failed", error.message);
        return;
      }

      // Also try calling optional admin delete RPC if it exists
      try {
        await supabase.rpc("admin_delete_user", {
          target_user_id: userToDelete.id,
        });
      } catch {}

      notify(
        "User Deleted",
        `${
          userToDelete.full_name || userToDelete.email
        } ko delete kar diya gaya hai.`
      );

      setUsersList((prev) => {
        const updated = prev.filter((u) => u.id !== userToDelete.id);
        try {
          localStorage.setItem("mahabir_cached_users", JSON.stringify(updated));
        } catch {}
        return updated;
      });
      setUserToDelete(null);
    } catch (err: any) {
      console.error("Delete user error:", err);
      notify("Error", err.message || "User delete nahi ho saka.");
    } finally {
      setDeletingUser(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#7A0C2E" />
        <Text style={styles.loadingText}>Checking admin privileges...</Text>
      </View>
    );
  }

  if (!isAdmin) {
    return (
      <View style={styles.center}>
        <FontAwesome5 name="lock" size={40} color="#DC2626" />
        <Text style={styles.deniedTitle}>Access Restricted</Text>
        <Text style={styles.deniedSubtitle}>
          Kewal Administrators hi User Management access kar sakte hain.
        </Text>
        <TouchableOpacity
          style={styles.backHomeBtn}
          onPress={() => router.replace("/dashboard" as any)}
        >
          <Text style={styles.backHomeBtnText}>Back to Dashboard</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const filteredUsers = usersList.filter((u) => {
    const q = searchQuery.toLowerCase();
    return (
      (u.full_name && u.full_name.toLowerCase().includes(q)) ||
      (u.email && u.email.toLowerCase().includes(q)) ||
      (u.mobile && u.mobile.toLowerCase().includes(q)) ||
      (u.access_role && u.access_role.toLowerCase().includes(q))
    );
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.container}>
          {/* Header Row */}
          <View style={styles.headerRow}>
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

            <TouchableOpacity
              style={styles.createBtn}
              onPress={() => {
                generateRandomPassword();
                setShowCreateModal(true);
              }}
              activeOpacity={0.85}
            >
              <FontAwesome5
                name="user-plus"
                size={13}
                color="#FFFFFF"
                style={{ marginRight: 7 }}
              />
              <Text style={styles.createBtnText}>Create User</Text>
            </TouchableOpacity>
          </View>

          {/* Title Card */}
          <View style={styles.titleCard}>
            <View>
              <Text style={styles.pageTitle}>User Management</Text>
              <Text style={styles.pageSubtitle}>
                Manage users, edit profiles, reset passwords & permissions
              </Text>
            </View>
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>
                {usersList.length} Users
              </Text>
            </View>
          </View>

          {/* Search Box */}
          <View style={styles.searchBox}>
            <FontAwesome5
              name="search"
              size={13}
              color="#9CA3AF"
              style={{ marginRight: 10 }}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by name, email, mobile, role..."
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          {/* User Cards List */}
          {filteredUsers.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>No users found.</Text>
            </View>
          ) : (
            filteredUsers.map((user) => {
              const initials = getUserInitials(user.full_name, user.email);
              const allowedCount = user.allowed_pages
                ? user.allowed_pages.length
                : 3;

              return (
                <View key={user.id} style={styles.userCard}>
                  <View style={styles.userCardLeft}>
                    <View style={styles.userAvatar}>
                      <Text style={styles.userAvatarText}>{initials}</Text>
                    </View>
                    <View style={styles.userInfo}>
                      <Text style={styles.userName}>
                        {user.full_name || user.email?.split("@")[0]}
                      </Text>
                      <Text style={styles.userEmail}>{user.email}</Text>
                      {user.mobile && (
                        <Text style={styles.userMobile}>
                          📞 {user.mobile}
                        </Text>
                      )}
                      <View style={styles.moduleCountPill}>
                        <FontAwesome5
                          name="th-large"
                          size={10}
                          color="#7A0C2E"
                          style={{ marginRight: 4 }}
                        />
                        <Text style={styles.moduleCountText}>
                          {allowedCount} Modules Access
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.userCardRight}>
                    <View
                      style={[
                        styles.rolePill,
                        user.access_role?.toLowerCase() === "admin"
                          ? styles.roleAdmin
                          : styles.roleStaff,
                      ]}
                    >
                      <Text
                        style={[
                          styles.rolePillText,
                          user.access_role?.toLowerCase() === "admin"
                            ? styles.roleAdminText
                            : styles.roleStaffText,
                        ]}
                      >
                        {user.access_role}
                      </Text>
                    </View>

                    <View style={styles.userActionBtns}>
                      {/* Edit Button */}
                      <TouchableOpacity
                        style={styles.editBtn}
                        onPress={() => openEditUser(user)}
                        activeOpacity={0.8}
                      >
                        <FontAwesome5
                          name="edit"
                          size={11}
                          color="#7A0C2E"
                          style={{ marginRight: 5 }}
                        />
                        <Text style={styles.editBtnText}>Edit</Text>
                      </TouchableOpacity>

                      {/* Delete Button (disabled for current admin) */}
                      {user.id !== currentAdminId && (
                        <TouchableOpacity
                          style={styles.deleteUserBtn}
                          onPress={() => setUserToDelete(user)}
                          activeOpacity={0.8}
                          accessibilityLabel={`Delete user ${user.email}`}
                        >
                          <FontAwesome5
                            name="trash-alt"
                            size={11}
                            color="#DC2626"
                          />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* CREATE NEW USER MODAL */}
      <Modal visible={showCreateModal} transparent animationType="slide">
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Create New User</Text>
                <Text style={styles.modalSub}>
                  Set credentials and assign page access
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowCreateModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }}>
              {/* Full Name */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Rahul Sharma"
                  placeholderTextColor="#9CA3AF"
                  value={newFullName}
                  onChangeText={setNewFullName}
                />
              </View>

              {/* Email */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Email Address *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="rahul@mahabir.com"
                  placeholderTextColor="#9CA3AF"
                  value={newEmail}
                  onChangeText={setNewEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                />
              </View>

              {/* Password with Eye & Generate Random */}
              <View style={styles.inputGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>Temporary Password *</Text>
                  <TouchableOpacity
                    onPress={generateRandomPassword}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.generatePassText}>
                      🎲 Generate Password
                    </Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.passwordInputWrap}>
                  <TextInput
                    style={styles.passwordInputField}
                    placeholder="Min 6 characters"
                    placeholderTextColor="#9CA3AF"
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry={!showNewPassword}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    style={styles.eyeBtn}
                    onPress={() => setShowNewPassword(!showNewPassword)}
                    activeOpacity={0.7}
                  >
                    <FontAwesome5
                      name={showNewPassword ? "eye-slash" : "eye"}
                      size={14}
                      color="#6B7280"
                    />
                  </TouchableOpacity>
                </View>
                <Text style={styles.passHint}>
                  User is password se login kar sakega. Account create hone ke
                  baad ye password copy karne ka option aayega.
                </Text>
              </View>

              {/* Mobile */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Mobile Number</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 9876543210"
                  placeholderTextColor="#9CA3AF"
                  value={newMobile}
                  onChangeText={setNewMobile}
                  keyboardType="phone-pad"
                />
              </View>

              {/* Role Selection */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Access Role</Text>
                <View style={styles.roleSelectionRow}>
                  {["Staff", "Manager", "Admin"].map((r) => (
                    <TouchableOpacity
                      key={r}
                      style={[
                        styles.roleSelectBtn,
                        newRole === r && styles.roleSelectBtnActive,
                      ]}
                      onPress={() => setNewRole(r)}
                    >
                      <Text
                        style={[
                          styles.roleSelectText,
                          newRole === r && styles.roleSelectTextActive,
                        ]}
                      >
                        {r}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Page Permissions Checklist */}
              <View style={styles.inputGroup}>
                <View style={styles.permHeaderRow}>
                  <Text style={styles.label}>Allowed Modules</Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TouchableOpacity onPress={() => selectAllPages(false)}>
                      <Text style={styles.permActionText}>All</Text>
                    </TouchableOpacity>
                    <Text style={{ color: "#D1D5DB" }}>|</Text>
                    <TouchableOpacity onPress={() => deselectAllPages(false)}>
                      <Text style={styles.permActionText}>None</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.modulesCheckboxGrid}>
                  {AVAILABLE_MODULES.map((mod) => {
                    const isChecked = selectedAllowedPages.includes(mod.id);
                    return (
                      <TouchableOpacity
                        key={mod.id}
                        style={[
                          styles.checkboxItem,
                          isChecked && styles.checkboxItemActive,
                        ]}
                        onPress={() => toggleAllowedPage(mod.id, false)}
                      >
                        <View
                          style={[
                            styles.miniBox,
                            isChecked && styles.miniBoxChecked,
                          ]}
                        >
                          {isChecked && (
                            <FontAwesome5
                              name="check"
                              size={9}
                              color="#FFFFFF"
                            />
                          )}
                        </View>
                        <Text
                          style={[
                            styles.checkboxItemText,
                            isChecked && styles.checkboxItemTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {mod.title}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            <TouchableOpacity
              style={styles.modalSubmitBtn}
              onPress={handleCreateUser}
              disabled={creating}
            >
              {creating ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.modalSubmitText}>Create User Account</Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

      {/* NEW USER CREDENTIALS SUCCESS MODAL */}
      <Modal visible={!!createdCreds} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.credsSuccessCard}>
            <View style={styles.successIconBadge}>
              <FontAwesome5 name="check" size={24} color="#15803D" />
            </View>

            <Text style={styles.credsSuccessTitle}>
              User Created Successfully!
            </Text>
            <Text style={styles.credsSuccessSub}>
              Naye user ke credentials niche diye gaye hain. Inhe copy karke
              user ke saath share karein taaki wo login kar sakein:
            </Text>

            {createdCreds && (
              <View style={styles.credsBox}>
                <View style={styles.credsRow}>
                  <Text style={styles.credsLabel}>Name:</Text>
                  <Text style={styles.credsValue}>
                    {createdCreds.fullName || "User"}
                  </Text>
                </View>

                <View style={styles.credsRow}>
                  <Text style={styles.credsLabel}>Email:</Text>
                  <Text style={styles.credsValue}>{createdCreds.email}</Text>
                </View>

                <View style={styles.credsRow}>
                  <Text style={styles.credsLabel}>Password:</Text>
                  <Text style={styles.credsPassword}>
                    {createdCreds.password}
                  </Text>
                </View>

                <View style={styles.credsRow}>
                  <Text style={styles.credsLabel}>Role:</Text>
                  <Text style={styles.credsValue}>{createdCreds.role}</Text>
                </View>
              </View>
            )}

            <TouchableOpacity
              style={[
                styles.copyCredsBtn,
                copiedCreds && styles.copyCredsBtnActive,
              ]}
              onPress={handleCopyCredentials}
              activeOpacity={0.85}
            >
              <FontAwesome5
                name={copiedCreds ? "check" : "copy"}
                size={14}
                color="#FFFFFF"
                style={{ marginRight: 8 }}
              />
              <Text style={styles.copyCredsBtnText}>
                {copiedCreds ? "Credentials Copied!" : "Copy Login Details"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.doneCredsBtn}
              onPress={() => setCreatedCreds(null)}
              activeOpacity={0.85}
            >
              <Text style={styles.doneCredsBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* EDIT USER COMPREHENSIVE MODAL */}
      <Modal visible={editingUser !== null} transparent animationType="slide">
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Edit User Profile</Text>
                <Text style={styles.modalSub}>{editingUser?.email}</Text>
              </View>
              <TouchableOpacity onPress={() => setEditingUser(null)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }}>
              {/* Full Name */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Full name"
                  placeholderTextColor="#9CA3AF"
                  value={editFullName}
                  onChangeText={setEditFullName}
                />
              </View>

              {/* Mobile Number */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Mobile Number</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Mobile number"
                  placeholderTextColor="#9CA3AF"
                  value={editMobile}
                  onChangeText={setEditMobile}
                  keyboardType="phone-pad"
                />
              </View>

              {/* Company Name */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Company Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Mahabir Group"
                  placeholderTextColor="#9CA3AF"
                  value={editCompany}
                  onChangeText={setEditCompany}
                />
              </View>

              {/* Access Role */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Access Role</Text>
                <View style={styles.roleSelectionRow}>
                  {["Staff", "Manager", "Admin"].map((r) => (
                    <TouchableOpacity
                      key={r}
                      style={[
                        styles.roleSelectBtn,
                        editRole === r && styles.roleSelectBtnActive,
                      ]}
                      onPress={() => setEditRole(r)}
                    >
                      <Text
                        style={[
                          styles.roleSelectText,
                          editRole === r && styles.roleSelectTextActive,
                        ]}
                      >
                        {r}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Reset Password Section for this User */}
              <View style={styles.passwordManagementCard}>
                <View style={styles.passHeaderRow}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <FontAwesome5
                      name="key"
                      size={13}
                      color="#7A0C2E"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.passManagementTitle}>
                      User Password Management
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={handleSendResetEmailForUser}
                    disabled={sendingResetLink}
                    style={styles.sendResetEmailBtn}
                  >
                    {sendingResetLink ? (
                      <ActivityIndicator size="small" color="#7A0C2E" />
                    ) : (
                      <Text style={styles.sendResetEmailText}>
                        Send Reset Link
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>

                <Text style={styles.passManagementSub}>
                  Aap naya password set kar sakte hain ya upar link bhej sakte
                  hain:
                </Text>

                <View style={styles.passwordInputWrap}>
                  <TextInput
                    style={styles.passwordInputField}
                    placeholder="Enter new password (optional)"
                    placeholderTextColor="#9CA3AF"
                    value={editNewPassword}
                    onChangeText={setEditNewPassword}
                    secureTextEntry={!showEditPassword}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    style={styles.eyeBtn}
                    onPress={() => setShowEditPassword(!showEditPassword)}
                    activeOpacity={0.7}
                  >
                    <FontAwesome5
                      name={showEditPassword ? "eye-slash" : "eye"}
                      size={14}
                      color="#6B7280"
                    />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Page Permissions Checklist */}
              <View style={styles.inputGroup}>
                <View style={styles.permHeaderRow}>
                  <Text style={styles.label}>Allowed Modules</Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TouchableOpacity onPress={() => selectAllPages(true)}>
                      <Text style={styles.permActionText}>All</Text>
                    </TouchableOpacity>
                    <Text style={{ color: "#D1D5DB" }}>|</Text>
                    <TouchableOpacity onPress={() => deselectAllPages(true)}>
                      <Text style={styles.permActionText}>None</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.modulesCheckboxGrid}>
                  {AVAILABLE_MODULES.map((mod) => {
                    const isChecked = editAllowedPages.includes(mod.id);
                    return (
                      <TouchableOpacity
                        key={mod.id}
                        style={[
                          styles.checkboxItem,
                          isChecked && styles.checkboxItemActive,
                        ]}
                        onPress={() => toggleAllowedPage(mod.id, true)}
                      >
                        <View
                          style={[
                            styles.miniBox,
                            isChecked && styles.miniBoxChecked,
                          ]}
                        >
                          {isChecked && (
                            <FontAwesome5
                              name="check"
                              size={9}
                              color="#FFFFFF"
                            />
                          )}
                        </View>
                        <Text
                          style={[
                            styles.checkboxItemText,
                            isChecked && styles.checkboxItemTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {mod.title}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            <TouchableOpacity
              style={styles.modalSubmitBtn}
              onPress={handleSaveEditedUser}
              disabled={updatingUser}
            >
              {updatingUser ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.modalSubmitText}>Save Changes</Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

      {/* DELETE CONFIRMATION MODAL */}
      <Modal visible={!!userToDelete} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.confirmDeleteCard}>
            <View style={styles.deleteIconWrap}>
              <FontAwesome5
                name="exclamation-triangle"
                size={26}
                color="#DC2626"
              />
            </View>
            <Text style={styles.confirmDeleteTitle}>Delete User Account?</Text>
            <Text style={styles.confirmDeleteDesc}>
              Kya aap sach me{" "}
              <Text style={{ fontWeight: "700", color: "#1F2937" }}>
                {userToDelete?.full_name || userToDelete?.email}
              </Text>{" "}
              ko delete karna chahte hain? Unka access turant band ho jayega.
            </Text>

            <View style={styles.confirmDeleteActions}>
              <TouchableOpacity
                style={styles.cancelDeleteBtn}
                onPress={() => setUserToDelete(null)}
                disabled={deletingUser}
              >
                <Text style={styles.cancelDeleteBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmDeleteBtn}
                onPress={handleConfirmDeleteUser}
                disabled={deletingUser}
              >
                {deletingUser ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.confirmDeleteBtnText}>Yes, Delete</Text>
                )}
              </TouchableOpacity>
            </View>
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
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    color: "#4B5563",
    fontSize: 14,
  },
  deniedTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#1F2937",
    marginTop: 14,
  },
  deniedSubtitle: {
    fontSize: 13,
    color: "#6B7280",
    textAlign: "center",
    marginTop: 6,
    marginBottom: 20,
  },
  backHomeBtn: {
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
  },
  backHomeBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
  scrollContent: {
    paddingVertical: 16,
  },
  container: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: 12,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  backBtnText: {
    color: "#7A0C2E",
    fontWeight: "700",
    fontSize: 13,
  },
  createBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 2,
  },
  createBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },
  titleCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 18,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  pageTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#1F2937",
  },
  pageSubtitle: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
  countBadge: {
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: "#111827",
  },
  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 24,
    alignItems: "center",
  },
  emptyText: {
    color: "#9CA3AF",
    fontSize: 13,
  },
  userCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  userCardLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  userAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  userAvatarText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 16,
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1F2937",
  },
  userEmail: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 1,
  },
  userMobile: {
    fontSize: 11,
    color: "#4B5563",
    marginTop: 2,
  },
  moduleCountPill: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  moduleCountText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#7A0C2E",
  },
  userCardRight: {
    alignItems: "flex-end",
    gap: 8,
  },
  rolePill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 12,
  },
  roleAdmin: {
    backgroundColor: "#FEE2E2",
  },
  roleAdminText: {
    color: "#991B1B",
    fontSize: 11,
    fontWeight: "700",
  },
  roleStaff: {
    backgroundColor: "#E0E7FF",
  },
  roleStaffText: {
    color: "#3730A3",
    fontSize: 11,
    fontWeight: "700",
  },
  rolePillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  userActionBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  editBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  editBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  deleteUserBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: "#FEE2E2",
    justifyContent: "center",
    alignItems: "center",
  },

  // Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    width: "94%",
    maxWidth: 520,
    padding: 16,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#1F2937",
  },
  modalSub: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
  inputGroup: {
    marginBottom: 14,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 6,
  },
  generatePassText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  passHint: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 4,
    lineHeight: 15,
  },
  input: {
    height: 44,
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 13,
    color: "#111827",
  },
  passwordInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
  },
  passwordInputField: {
    flex: 1,
    height: 44,
    paddingHorizontal: 12,
    fontSize: 13,
    color: "#111827",
  },
  eyeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  roleSelectionRow: {
    flexDirection: "row",
    gap: 8,
  },
  roleSelectBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
  },
  roleSelectBtnActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  roleSelectText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#4B5563",
  },
  roleSelectTextActive: {
    color: "#FFFFFF",
  },
  permHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  permActionText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  modulesCheckboxGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  checkboxItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    width: "48%",
  },
  checkboxItemActive: {
    backgroundColor: "#FDF2F4",
    borderColor: "#FCE7EB",
  },
  miniBox: {
    width: 14,
    height: 14,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: "#9CA3AF",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 6,
  },
  miniBoxChecked: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  checkboxItemText: {
    fontSize: 11,
    color: "#4B5563",
    flex: 1,
  },
  checkboxItemTextActive: {
    color: "#7A0C2E",
    fontWeight: "700",
  },
  passwordManagementCard: {
    backgroundColor: "#FDF2F4",
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  passHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  passManagementTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  sendResetEmailBtn: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  sendResetEmailText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  passManagementSub: {
    fontSize: 11,
    color: "#6B7280",
    marginBottom: 8,
  },
  modalSubmitBtn: {
    backgroundColor: "#7A0C2E",
    height: 46,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
  },
  modalSubmitText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },

  // Credentials Success Modal
  credsSuccessCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 24,
    width: "100%",
    maxWidth: 420,
    alignItems: "center",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.15,
        shadowRadius: 16,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  successIconBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#DCFCE7",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  credsSuccessTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#1F2937",
    marginBottom: 6,
  },
  credsSuccessSub: {
    fontSize: 12,
    color: "#4B5563",
    textAlign: "center",
    lineHeight: 18,
    marginBottom: 16,
  },
  credsBox: {
    width: "100%",
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    marginBottom: 16,
    gap: 8,
  },
  credsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  credsLabel: {
    fontSize: 12,
    color: "#6B7280",
    fontWeight: "600",
  },
  credsValue: {
    fontSize: 13,
    color: "#1F2937",
    fontWeight: "600",
  },
  credsPassword: {
    fontSize: 14,
    color: "#7A0C2E",
    fontWeight: "800",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  copyCredsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#7A0C2E",
    width: "100%",
    paddingVertical: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  copyCredsBtnActive: {
    backgroundColor: "#166534",
  },
  copyCredsBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  doneCredsBtn: {
    width: "100%",
    paddingVertical: 10,
    alignItems: "center",
    backgroundColor: "#F3F4F6",
    borderRadius: 10,
  },
  doneCredsBtnText: {
    color: "#4B5563",
    fontSize: 13,
    fontWeight: "600",
  },

  // Confirm Delete
  confirmDeleteCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 24,
    width: "100%",
    maxWidth: 420,
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 6,
  },
  deleteIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#FEE2E2",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },
  confirmDeleteTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#1F2937",
    marginBottom: 8,
  },
  confirmDeleteDesc: {
    fontSize: 13,
    color: "#4B5563",
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 20,
  },
  confirmDeleteActions: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  cancelDeleteBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    alignItems: "center",
  },
  cancelDeleteBtnText: {
    color: "#4B5563",
    fontWeight: "600",
    fontSize: 13,
  },
  confirmDeleteBtn: {
    flex: 1,
    backgroundColor: "#DC2626",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  confirmDeleteBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },
});
