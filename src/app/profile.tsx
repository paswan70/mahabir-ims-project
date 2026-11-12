import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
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
import { supabase, supabaseSecondary } from "../services/supabase";
import { getUserInitials } from "../utils/user";

type UserItem = {
  id: string;
  email: string | null;
  mobile: string | null;
  company_name: string | null;
  access_role: string;
  full_name?: string | null;
  avatar_url?: string | null;
  allowed_pages?: string[];
};

const AVAILABLE_MODULES = [
  { id: "stock", title: "IMS In/Out Entry" },
  { id: "ims-stock", title: "IMS Stock" },
  { id: "segregate", title: "Segregate Stock" },
  { id: "items", title: "Items Master" },
  { id: "purchase-fms", title: "Purchase FMS" },
  { id: "allbills-upload", title: "All Bills Upload" },
  { id: "task-manager", title: "Task Manager" },
  { id: "reports", title: "MIS Reports" },
  { id: "profile", title: "My Profile" },
  { id: "users", title: "User Management" },
];

export default function ProfileScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const zoomImageSize = Math.min(windowWidth * 0.82, 320);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  // Profile Form States
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [accessRole, setAccessRole] = useState("User");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [showZoomModal, setShowZoomModal] = useState(false);

  // Admin User Management States
  const [usersList, setUsersList] = useState<UserItem[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState("");

  // Create User Modal States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newMobile, setNewMobile] = useState("");
  const [newRole, setNewRole] = useState("Staff");
  const [selectedAllowedPages, setSelectedAllowedPages] = useState<string[]>([
    "stock",
    "ims-stock",
    "items",
  ]);

  // Delete User Confirmation Modal States
  const [userToDelete, setUserToDelete] = useState<UserItem | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  useEffect(() => {
    loadUserProfile();
  }, []);

  async function loadUserProfile() {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace("/");
        return;
      }

      setCurrentUserId(user.id);
      setEmail(user.email || "");

      // 1. Check local cache first for instant display
      let localAvatar: string | null = null;
      let localName: string | null = null;
      try {
        localAvatar = localStorage.getItem("mahabir_user_avatar_" + user.id);
        localName = localStorage.getItem("mahabir_user_name_" + user.id);
      } catch {}

      if (localAvatar) setAvatarUrl(localAvatar);
      if (localName) setFullName(localName);

      // 2. Metadata from Auth
      const meta = user.user_metadata || {};
      if (meta.full_name) setFullName(meta.full_name);
      if (meta.avatar_url) setAvatarUrl(meta.avatar_url);
      if (meta.mobile) setMobile(meta.mobile);
      if (meta.company_name) setCompanyName(meta.company_name);

      // 3. Fetch from profiles table
      try {
        const { data: profile } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();

        if (profile) {
          if (profile.full_name) setFullName(profile.full_name);
          if (profile.avatar_url) setAvatarUrl(profile.avatar_url);
          if (profile.company_name) setCompanyName(profile.company_name);
          if (profile.mobile) setMobile(profile.mobile);
          if (profile.access_role) setAccessRole(profile.access_role);

          // If Admin, load all users
          if (
            profile.access_role?.toLowerCase() === "admin" ||
            meta.access_role?.toLowerCase() === "admin"
          ) {
            setAccessRole("Admin");
            fetchUsersList();
          }
        }
      } catch (e) {
        console.warn("Profiles fetch fallback:", e);
      }
    } catch (err) {
      console.error("Profile load error:", err);
    } finally {
      setLoading(false);
    }
  }

  async function fetchUsersList() {
    setLoadingUsers(true);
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
      console.error("Fetch users error:", err);
    } finally {
      setLoadingUsers(false);
    }
  }

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  // --- Photo Pick & Remove ---
  async function handlePickImage() {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        notify(
          "Permission Denied",
          "Photo gallery access karne ke liye permission allow karein.",
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.6,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        const asset = result.assets[0];

        // Resize & compress to ~15KB square avatar using expo-image-manipulator
        const manipResult = await ImageManipulator.manipulateAsync(
          asset.uri,
          [{ resize: { width: 300, height: 300 } }],
          {
            compress: 0.6,
            format: ImageManipulator.SaveFormat.JPEG,
            base64: true,
          },
        );

        const base64Data = manipResult.base64
          ? `data:image/jpeg;base64,${manipResult.base64}`
          : manipResult.uri;

        setAvatarUrl(base64Data);

        // Immediate persistence in localStorage
        if (currentUserId) {
          try {
            localStorage.setItem(
              "mahabir_user_avatar_" + currentUserId,
              base64Data,
            );
          } catch {}
        }
      }
    } catch (err: any) {
      console.error("Image pick error:", err);
      notify("Error", "Photo select nahi ho payi.");
    }
  }

  function handleRemovePhoto() {
    setAvatarUrl(null);
    if (currentUserId) {
      try {
        localStorage.removeItem("mahabir_user_avatar_" + currentUserId);
      } catch {}
    }
    setShowZoomModal(false);
  }

  // --- Save Profile Changes ---
  async function handleSaveProfile() {
    if (!currentUserId) return;
    setSaving(true);

    try {
      // 1. Cache in local storage for instant sync
      try {
        if (avatarUrl) {
          localStorage.setItem(
            "mahabir_user_avatar_" + currentUserId,
            avatarUrl,
          );
        } else {
          localStorage.removeItem("mahabir_user_avatar_" + currentUserId);
        }
        localStorage.setItem(
          "mahabir_user_name_" + currentUserId,
          fullName.trim(),
        );
      } catch {}

      // 2. Update Supabase Auth user metadata
      const { error: authError } = await supabase.auth.updateUser({
        data: {
          full_name: fullName.trim(),
          avatar_url: avatarUrl,
          mobile: mobile.trim(),
          company_name: companyName.trim(),
        },
      });

      if (authError) {
        console.warn("Auth metadata warning:", authError.message);
      }

      // 3. Update profiles table in Supabase
      try {
        await supabase
          .from("profiles")
          .update({
            company_name: companyName.trim(),
            mobile: mobile.trim(),
            full_name: fullName.trim(),
            avatar_url: avatarUrl,
          })
          .eq("id", currentUserId);
      } catch {
        // Fallback if full_name/avatar_url columns are not yet in profiles table
        await supabase
          .from("profiles")
          .update({
            company_name: companyName.trim(),
            mobile: mobile.trim(),
          })
          .eq("id", currentUserId);
      }

      notify(
        "Success",
        "Profile photo aur details Supabase me update ho gayi!",
      );
    } catch (err: any) {
      console.error("Save error:", err);
      notify("Save Error", err.message || "Profile update nahi ho saki.");
    } finally {
      setSaving(false);
    }
  }

  // --- Admin: Create User ---
  async function handleCreateUser() {
    if (!newEmail.trim() || !newPassword.trim()) {
      notify("Required", "Email aur Temporary Password dono zaroori hain.");
      return;
    }

    setCreatingUser(true);
    try {
      // 1. Create account via Supabase Auth (using secondary client to protect admin session)
      const { data, error } = await supabaseSecondary.auth.signUp({
        email: newEmail.trim(),
        password: newPassword,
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
        notify("Create Failed", error.message);
        return;
      }

      // 2. Insert into profiles table
      if (data.user) {
        const { error: insErr } = await supabase.from("profiles").upsert({
          id: data.user.id,
          email: newEmail.trim(),
          mobile: newMobile.trim(),
          access_role: newRole,
          company_name: "Mahabir Group",
          full_name: newFullName.trim(),
          allowed_pages: selectedAllowedPages,
        });

        if (insErr) {
          console.warn("Profiles upsert fallback:", insErr.message);
          await supabase.from("profiles").upsert({
            id: data.user.id,
            email: newEmail.trim(),
            mobile: newMobile.trim(),
            access_role: newRole,
            company_name: "Mahabir Group",
          });
        }
      }

      // 3. Immediately add user to local list for instant screen update
      const createdItem: UserItem = {
        id: data.user?.id || ("user-" + Date.now()),
        email: newEmail.trim(),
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

      notify(
        "User Created!",
        `${newFullName || newEmail} ka account successfully create ho gaya hai aur users list me add ho gaya hai.`
      );

      // Reset form
      setNewFullName("");
      setNewEmail("");
      setNewPassword("");
      setNewMobile("");
      setNewRole("Staff");
      setSelectedAllowedPages(["stock", "ims-stock", "items"]);
      setShowCreateModal(false);

      // Refresh list
      fetchUsersList();
    } catch (err: any) {
      console.error("Create user error:", err);
      notify("Error", err.message || "User create nahi ho saka.");
    } finally {
      setCreatingUser(false);
    }
  }

  // --- Admin: Delete User ---
  async function handleConfirmDeleteUser() {
    if (!userToDelete) return;

    if (userToDelete.id === currentUserId) {
      notify(
        "Action Blocked",
        "Aap apna khud ka admin account delete nahi kar sakte.",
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

      notify(
        "User Deleted",
        `${userToDelete.full_name || userToDelete.email} ko successfully delete kar diya gaya hai aur access revoke ho gaya hai.`,
      );

      // Remove from local list and update cache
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

  function toggleAllowedPage(pageId: string) {
    setSelectedAllowedPages((prev) =>
      prev.includes(pageId)
        ? prev.filter((p) => p !== pageId)
        : [...prev, pageId],
    );
  }

  async function handleLogout() {
    const { error } = await supabase.auth.signOut();
    if (error) {
      notify("Logout Error", error.message);
      return;
    }
    router.replace("/");
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#7A0C2E" />
        <Text style={styles.loadingText}>Loading profile...</Text>
      </View>
    );
  }

  const initials = getUserInitials(fullName, email);
  const isAdmin = accessRole?.toLowerCase() === "admin";

  const filteredUsers = usersList.filter((u) => {
    const q = userSearchQuery.toLowerCase();
    return (
      (u.full_name && u.full_name.toLowerCase().includes(q)) ||
      (u.email && u.email.toLowerCase().includes(q)) ||
      (u.access_role && u.access_role.toLowerCase().includes(q))
    );
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.container}>
            {/* Header */}
            <View style={styles.header}>
              <TouchableOpacity
                style={styles.backBtn}
                onPress={() => router.replace("/dashboard" as any)}
                activeOpacity={0.8}
              >
                <FontAwesome5
                  name="arrow-left"
                  size={13}
                  color="#7A0C2E"
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.backBtnText}>Dashboard</Text>
              </TouchableOpacity>
              <Text style={styles.headerTitle}>My Profile</Text>
              <View style={{ width: 80 }} />
            </View>

            {/* Avatar & Photo Upload Card */}
            <View style={styles.avatarCard}>
              <View style={styles.avatarWrapper}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    if (avatarUrl) {
                      setShowZoomModal(true);
                    } else {
                      handlePickImage();
                    }
                  }}
                  accessibilityLabel={
                    avatarUrl
                      ? "View zoomed profile photo"
                      : "Upload profile photo"
                  }
                >
                  {avatarUrl ? (
                    <Image
                      source={{ uri: avatarUrl }}
                      style={styles.avatarImg}
                      resizeMode="cover"
                    />
                  ) : (
                    <View style={styles.initialsBox}>
                      <Text style={styles.initialsText}>{initials}</Text>
                    </View>
                  )}
                </TouchableOpacity>

                {/* Edit Photo Button */}
                <TouchableOpacity
                  style={styles.cameraBtn}
                  onPress={handlePickImage}
                  activeOpacity={0.85}
                  accessibilityLabel="Upload profile photo"
                >
                  <FontAwesome5 name="camera" size={13} color="#FFFFFF" />
                </TouchableOpacity>

                {/* Remove Photo Button (Only if photo is uploaded) */}
                {avatarUrl && (
                  <TouchableOpacity
                    style={styles.removePhotoBtn}
                    onPress={handleRemovePhoto}
                    activeOpacity={0.85}
                    accessibilityLabel="Remove photo"
                  >
                    <FontAwesome5 name="trash" size={11} color="#FFFFFF" />
                  </TouchableOpacity>
                )}
              </View>

              {/* Tap to zoom hint */}
              {avatarUrl && (
                <TouchableOpacity
                  style={styles.zoomHintBadge}
                  onPress={() => setShowZoomModal(true)}
                  activeOpacity={0.7}
                >
                  <FontAwesome5
                    name="search-plus"
                    size={10}
                    color="#7A0C2E"
                    style={{ marginRight: 5 }}
                  />
                  <Text style={styles.zoomHintText}>Tap photo to zoom</Text>
                </TouchableOpacity>
              )}

              <Text style={styles.profileDisplayName}>
                {fullName || "User Name"}
              </Text>
              <Text style={styles.profileEmailText}>{email}</Text>

              <View style={styles.roleBadge}>
                <FontAwesome5
                  name="shield-alt"
                  size={11}
                  color={isAdmin ? "#7A0C2E" : "#1E40AF"}
                  style={{ marginRight: 5 }}
                />
                <Text
                  style={[
                    styles.roleBadgeText,
                    isAdmin ? { color: "#7A0C2E" } : { color: "#1E40AF" },
                  ]}
                >
                  {accessRole}
                </Text>
              </View>
            </View>

            {/* Profile Edit Form Card */}
            <View style={styles.formCard}>
              <Text style={styles.cardSectionTitle}>Personal Information</Text>

              {/* Full Name */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Sumit Paswan"
                  placeholderTextColor="#9CA3AF"
                  value={fullName}
                  onChangeText={setFullName}
                />
              </View>

              {/* Mobile Number */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Mobile Number</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 9876543210"
                  placeholderTextColor="#9CA3AF"
                  value={mobile}
                  onChangeText={setMobile}
                  keyboardType="phone-pad"
                />
              </View>

              {/* Company Name */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Company / Department</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Mahabir Group"
                  placeholderTextColor="#9CA3AF"
                  value={companyName}
                  onChangeText={setCompanyName}
                />
              </View>

              {/* Email (Read Only) */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Email Address (Read Only)</Text>
                <TextInput
                  style={[styles.input, styles.inputDisabled]}
                  value={email}
                  editable={false}
                />
              </View>

              {/* Save Button */}
              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleSaveProfile}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <FontAwesome5
                      name="save"
                      size={14}
                      color="#FFFFFF"
                      style={{ marginRight: 8 }}
                    />
                    <Text style={styles.saveBtnText}>Save Profile Changes</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* ADMIN USER MANAGEMENT SECTION */}
            {isAdmin && (
              <View style={styles.adminCard}>
                <View style={styles.adminCardHeader}>
                  <View style={styles.adminTitleRow}>
                    <FontAwesome5
                      name="users-cog"
                      size={18}
                      color="#7A0C2E"
                      style={{ marginRight: 8 }}
                    />
                    <Text style={styles.adminCardTitle}>User Management</Text>
                  </View>
                  <View style={styles.adminBadge}>
                    <Text style={styles.adminBadgeText}>Admin Privilege</Text>
                  </View>
                </View>

                <Text style={styles.adminCardDesc}>
                  Create new user accounts, assign initial module access, or
                  delete existing users.
                </Text>

                {/* Admin Quick Action Buttons */}
                <View style={styles.adminActionRow}>
                  <TouchableOpacity
                    style={styles.adminCreateBtn}
                    onPress={() => setShowCreateModal(true)}
                    activeOpacity={0.85}
                  >
                    <FontAwesome5
                      name="user-plus"
                      size={13}
                      color="#FFFFFF"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.adminCreateBtnText}>Create User</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.adminMatrixBtn}
                    onPress={() => router.push("/users" as any)}
                    activeOpacity={0.85}
                  >
                    <FontAwesome5
                      name="key"
                      size={13}
                      color="#7A0C2E"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.adminMatrixBtnText}>
                      Module Permissions
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Users List with Delete Action */}
                <View style={styles.usersListHeader}>
                  <Text style={styles.usersListTitle}>
                    Registered Users ({usersList.length})
                  </Text>
                  <TouchableOpacity
                    onPress={fetchUsersList}
                    style={styles.refreshBtn}
                    activeOpacity={0.7}
                  >
                    <FontAwesome5 name="sync-alt" size={11} color="#6B7280" />
                  </TouchableOpacity>
                </View>

                {/* Search Box */}
                <View style={styles.adminSearchBox}>
                  <FontAwesome5
                    name="search"
                    size={12}
                    color="#9CA3AF"
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    style={styles.adminSearchInput}
                    placeholder="Search by name, email, role..."
                    placeholderTextColor="#9CA3AF"
                    value={userSearchQuery}
                    onChangeText={setUserSearchQuery}
                  />
                </View>

                {loadingUsers ? (
                  <View style={{ paddingVertical: 18, alignItems: "center" }}>
                    <ActivityIndicator size="small" color="#7A0C2E" />
                    <Text
                      style={{ marginTop: 6, color: "#6B7280", fontSize: 12 }}
                    >
                      Loading users list...
                    </Text>
                  </View>
                ) : filteredUsers.length === 0 ? (
                  <View style={styles.emptyUsersBox}>
                    <Text style={styles.emptyUsersText}>No users found.</Text>
                  </View>
                ) : (
                  <View style={styles.usersContainer}>
                    {filteredUsers.map((item) => {
                      const userInit = getUserInitials(
                        item.full_name,
                        item.email,
                      );
                      const isCurrent = item.id === currentUserId;

                      return (
                        <View key={item.id} style={styles.userRow}>
                          <View style={styles.userRowLeft}>
                            {item.avatar_url ? (
                              <Image
                                source={{ uri: item.avatar_url }}
                                style={styles.userRowAvatar}
                              />
                            ) : (
                              <View style={styles.userRowInitials}>
                                <Text style={styles.userRowInitialsText}>
                                  {userInit}
                                </Text>
                              </View>
                            )}

                            <View style={styles.userRowDetails}>
                              <Text style={styles.userRowName}>
                                {item.full_name || item.email?.split("@")[0]}
                                {isCurrent ? " (You)" : ""}
                              </Text>
                              <Text style={styles.userRowEmail}>
                                {item.email}
                              </Text>
                              <View style={styles.userRowSub}>
                                <Text
                                  style={[
                                    styles.userRowRole,
                                    item.access_role?.toLowerCase() === "admin"
                                      ? styles.userRowRoleAdmin
                                      : styles.userRowRoleStaff,
                                  ]}
                                >
                                  {item.access_role}
                                </Text>
                                {item.mobile && (
                                  <Text style={styles.userRowMobile}>
                                    • {item.mobile}
                                  </Text>
                                )}
                              </View>
                            </View>
                          </View>

                          {/* Delete Button (Disabled for own account) */}
                          {!isCurrent && (
                            <TouchableOpacity
                              style={styles.userDeleteBtn}
                              onPress={() => setUserToDelete(item)}
                              activeOpacity={0.8}
                              accessibilityLabel={`Delete user ${item.email}`}
                            >
                              <FontAwesome5
                                name="trash-alt"
                                size={12}
                                color="#DC2626"
                              />
                            </TouchableOpacity>
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            )}

            {/* Logout Card */}
            <View style={styles.dangerCard}>
              <Text style={styles.dangerTitle}>Session</Text>
              <Text style={styles.dangerDesc}>
                Sign out from Mahabir IMS on this device.
              </Text>
              <TouchableOpacity
                style={styles.logoutBtn}
                onPress={handleLogout}
                activeOpacity={0.85}
              >
                <FontAwesome5
                  name="sign-out-alt"
                  size={14}
                  color="#DC2626"
                  style={{ marginRight: 8 }}
                />
                <Text style={styles.logoutBtnText}>Logout from Account</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* CREATE NEW USER MODAL */}
      <Modal visible={showCreateModal} transparent animationType="slide">
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Create New User</Text>
                <Text style={styles.modalSub}>
                  Credentials & initial module access
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowCreateModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }}>
              {/* Full Name */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Ramesh Kumar"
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
                  placeholder="user@mahabir.com"
                  placeholderTextColor="#9CA3AF"
                  value={newEmail}
                  onChangeText={setNewEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                />
              </View>

              {/* Temporary Password */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Temporary Password *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Min 6 characters"
                  placeholderTextColor="#9CA3AF"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                />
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

              {/* Allowed Pages Checkboxes */}
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Assigned Pages / Modules</Text>
                <View style={styles.checkboxGrid}>
                  {AVAILABLE_MODULES.map((mod) => {
                    const isChecked = selectedAllowedPages.includes(mod.id);
                    return (
                      <TouchableOpacity
                        key={mod.id}
                        style={[
                          styles.checkboxRow,
                          isChecked && styles.checkboxRowChecked,
                        ]}
                        onPress={() => toggleAllowedPage(mod.id)}
                        activeOpacity={0.7}
                      >
                        <FontAwesome5
                          name={isChecked ? "check-square" : "square"}
                          size={14}
                          color={isChecked ? "#7A0C2E" : "#9CA3AF"}
                          style={{ marginRight: 8 }}
                        />
                        <Text
                          style={[
                            styles.checkboxLabel,
                            isChecked && styles.checkboxLabelChecked,
                          ]}
                        >
                          {mod.title}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            {/* Modal Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelModalBtn}
                onPress={() => setShowCreateModal(false)}
              >
                <Text style={styles.cancelModalBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitModalBtn}
                onPress={handleCreateUser}
                disabled={creatingUser}
              >
                {creatingUser ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitModalBtnText}>Create Account</Text>
                )}
              </TouchableOpacity>
            </View>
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
              ko delete karna chahte hain? Unka system access turant band ho
              jayega.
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

      {/* ZOOM / ENLARGE PROFILE PHOTO MODAL */}
      <Modal visible={showZoomModal} transparent animationType="fade">
        <SafeAreaView style={styles.zoomModalBackdrop}>
          <View style={styles.zoomCard}>
            {/* Modal Header */}
            <View style={styles.zoomHeader}>
              <View>
                <Text style={styles.zoomTitle}>Profile Photo</Text>
                <Text style={styles.zoomSubtitle}>{fullName || email}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowZoomModal(false)}
                style={styles.zoomCloseBtn}
                accessibilityLabel="Close photo zoom"
              >
                <FontAwesome5 name="times" size={16} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Big Zoomed Image */}
            <View style={styles.zoomImageContainer}>
              {avatarUrl ? (
                <Image
                  source={{ uri: avatarUrl }}
                  style={[
                    styles.zoomImage,
                    { width: zoomImageSize, height: zoomImageSize },
                  ]}
                  resizeMode="cover"
                />
              ) : (
                <View
                  style={[
                    styles.zoomInitialsBox,
                    { width: zoomImageSize, height: zoomImageSize },
                  ]}
                >
                  <Text style={styles.zoomInitialsText}>{initials}</Text>
                </View>
              )}
            </View>

            {/* User Info Under Image */}
            <View style={styles.zoomUserInfo}>
              <Text style={styles.zoomUserName}>{fullName || "User Name"}</Text>
              <Text style={styles.zoomUserEmail}>{email}</Text>
              <View style={styles.zoomRolePill}>
                <Text style={styles.zoomRoleText}>{accessRole}</Text>
              </View>
            </View>

            {/* Action Buttons inside Zoom Modal */}
            <View style={styles.zoomActionsRow}>
              <TouchableOpacity
                style={styles.zoomChangePhotoBtn}
                onPress={() => {
                  setShowZoomModal(false);
                  handlePickImage();
                }}
                activeOpacity={0.85}
              >
                <FontAwesome5
                  name="camera"
                  size={12}
                  color="#FFFFFF"
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.zoomChangePhotoText}>Change Photo</Text>
              </TouchableOpacity>

              {avatarUrl && (
                <TouchableOpacity
                  style={styles.zoomDeletePhotoBtn}
                  onPress={handleRemovePhoto}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="trash-alt"
                    size={12}
                    color="#DC2626"
                    style={{ marginRight: 6 }}
                  />
                  <Text style={styles.zoomDeletePhotoText}>Remove</Text>
                </TouchableOpacity>
              )}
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
  },
  loadingText: {
    marginTop: 12,
    color: "#6B7280",
    fontSize: 14,
  },
  scrollContent: {
    paddingVertical: 16,
  },
  container: {
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    paddingHorizontal: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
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
  headerTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#1F2937",
  },

  // Avatar Card
  avatarCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 24,
    alignItems: "center",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  avatarWrapper: {
    position: "relative",
    marginBottom: 14,
  },
  avatarImg: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 3,
    borderColor: "#7A0C2E",
  },
  initialsBox: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  initialsText: {
    fontSize: 34,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: 1.5,
  },
  cameraBtn: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  removePhotoBtn: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#DC2626",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  profileDisplayName: {
    fontSize: 19,
    fontWeight: "800",
    color: "#1F2937",
    marginBottom: 4,
  },
  profileEmailText: {
    fontSize: 13,
    color: "#6B7280",
    marginBottom: 10,
  },
  roleBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#FCE7EB",
  },
  roleBadgeText: {
    fontSize: 12,
    fontWeight: "700",
  },

  // Personal Info Form
  formCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  cardSectionTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#1F2937",
    marginBottom: 16,
  },
  inputGroup: {
    marginBottom: 14,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 6,
  },
  input: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#1F2937",
  },
  inputDisabled: {
    backgroundColor: "#F3F4F6",
    color: "#6B7280",
  },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#7A0C2E",
    borderRadius: 8,
    paddingVertical: 12,
    marginTop: 8,
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },

  // Admin Section
  adminCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  adminCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  adminTitleRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  adminCardTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#1F2937",
  },
  adminBadge: {
    backgroundColor: "#FEF2F2",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  adminBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#DC2626",
  },
  adminCardDesc: {
    fontSize: 12,
    color: "#6B7280",
    marginBottom: 14,
    lineHeight: 17,
  },
  adminActionRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 16,
  },
  adminCreateBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#7A0C2E",
    paddingVertical: 10,
    borderRadius: 8,
  },
  adminCreateBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },
  adminMatrixBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#FCE7EB",
    paddingVertical: 10,
    borderRadius: 8,
  },
  adminMatrixBtnText: {
    color: "#7A0C2E",
    fontWeight: "700",
    fontSize: 13,
  },
  usersListHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 8,
    marginBottom: 10,
  },
  usersListTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#374151",
  },
  refreshBtn: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: "#F3F4F6",
  },
  adminSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },
  adminSearchInput: {
    flex: 1,
    fontSize: 13,
    color: "#1F2937",
    padding: 0,
  },
  emptyUsersBox: {
    paddingVertical: 20,
    alignItems: "center",
  },
  emptyUsersText: {
    color: "#9CA3AF",
    fontSize: 13,
  },
  usersContainer: {
    gap: 10,
  },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#F9FAFB",
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#F3F4F6",
  },
  userRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  userRowAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    marginRight: 10,
  },
  userRowInitials: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  userRowInitialsText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },
  userRowDetails: {
    flex: 1,
  },
  userRowName: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1F2937",
  },
  userRowEmail: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 1,
  },
  userRowSub: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 3,
    gap: 6,
  },
  userRowRole: {
    fontSize: 10,
    fontWeight: "700",
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  userRowRoleAdmin: {
    backgroundColor: "#FEF2F2",
    color: "#DC2626",
  },
  userRowRoleStaff: {
    backgroundColor: "#EFF6FF",
    color: "#2563EB",
  },
  userRowMobile: {
    fontSize: 11,
    color: "#9CA3AF",
  },
  userDeleteBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "#FEE2E2",
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 8,
  },

  // Danger / Logout
  dangerCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: "#FEE2E2",
  },
  dangerTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#DC2626",
    marginBottom: 4,
  },
  dangerDesc: {
    fontSize: 13,
    color: "#6B7280",
    marginBottom: 14,
  },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 8,
    paddingVertical: 10,
  },
  logoutBtnText: {
    color: "#DC2626",
    fontWeight: "700",
    fontSize: 13,
  },

  // Modal Common
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    width: "94%",
    maxWidth: 520,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 5,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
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
    borderColor: "#7A0C2E",
    backgroundColor: "#FDF2F4",
  },
  roleSelectText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#4B5563",
  },
  roleSelectTextActive: {
    color: "#7A0C2E",
    fontWeight: "700",
  },
  checkboxGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  checkboxRowChecked: {
    backgroundColor: "#FDF2F4",
    borderColor: "#FCE7EB",
  },
  checkboxLabel: {
    fontSize: 12,
    color: "#4B5563",
  },
  checkboxLabelChecked: {
    color: "#7A0C2E",
    fontWeight: "600",
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  cancelModalBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    alignItems: "center",
  },
  cancelModalBtnText: {
    color: "#4B5563",
    fontWeight: "600",
    fontSize: 13,
  },
  submitModalBtn: {
    flex: 1,
    backgroundColor: "#7A0C2E",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  submitModalBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },

  // Confirm Delete Modal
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

  // Zoom Hint & Modal
  zoomHintBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#FCE7EB",
    marginTop: 6,
    marginBottom: 6,
  },
  zoomHintText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  zoomModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.85)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  zoomCard: {
    backgroundColor: "#1F2937",
    borderRadius: 20,
    padding: 20,
    width: "100%",
    maxWidth: 380,
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 15,
    elevation: 8,
  },
  zoomHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    marginBottom: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#374151",
  },
  zoomTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  zoomSubtitle: {
    fontSize: 12,
    color: "#9CA3AF",
    marginTop: 2,
  },
  zoomCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#374151",
    justifyContent: "center",
    alignItems: "center",
  },
  zoomImageContainer: {
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "#4B5563",
    backgroundColor: "#111827",
    marginBottom: 16,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 5,
  },
  zoomImage: {
    borderRadius: 14,
  },
  zoomInitialsBox: {
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
  },
  zoomInitialsText: {
    fontSize: 64,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  zoomUserInfo: {
    alignItems: "center",
    marginBottom: 16,
  },
  zoomUserName: {
    fontSize: 16,
    fontWeight: "800",
    color: "#FFFFFF",
    marginBottom: 3,
  },
  zoomUserEmail: {
    fontSize: 12,
    color: "#9CA3AF",
    marginBottom: 8,
  },
  zoomRolePill: {
    backgroundColor: "#374151",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
  },
  zoomRoleText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#E5E7EB",
  },
  zoomActionsRow: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  zoomChangePhotoBtn: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingVertical: 10,
    borderRadius: 8,
  },
  zoomChangePhotoText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 12,
  },
  zoomDeletePhotoBtn: {
    paddingHorizontal: 16,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#FEE2E2",
    borderRadius: 8,
  },
  zoomDeletePhotoText: {
    color: "#DC2626",
    fontWeight: "700",
    fontSize: 12,
  },
});
