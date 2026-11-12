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
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import { supabase } from "../services/supabase";

export default function HomeScreen() {
  const router = useRouter();

  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Forgot Password Modal State
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState<string | null>(null);
  const [forgotErrorMsg, setForgotErrorMsg] = useState<string | null>(null);

  // Set New Password Modal State (from recovery link)
  const [showResetModal, setShowResetModal] = useState(false);
  const [newResetPassword, setNewResetPassword] = useState("");
  const [confirmResetPassword, setConfirmResetPassword] = useState("");
  const [showNewResetPassword, setShowNewResetPassword] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);
  const [resetErrorMsg, setResetErrorMsg] = useState<string | null>(null);

  // Check if user is already logged in & listen for password recovery events
  useEffect(() => {
    let isMounted = true;
    async function checkAuth() {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.user && isMounted) {
          router.replace("/dashboard" as any);
          return;
        }
      } catch (err) {
        console.error("Session check error:", err);
      } finally {
        if (isMounted) {
          setCheckingSession(false);
        }
      }
    }

    checkAuth();

    // Listen for auth events like PASSWORD_RECOVERY
    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event) => {
        if (event === "PASSWORD_RECOVERY") {
          setShowResetModal(true);
        }
      }
    );

    return () => {
      isMounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  const showAlert = (title: string, message: string) => {
    setErrorMessage(message);
    if (Platform.OS !== "web") {
      Alert.alert(title, message);
    }
  };

  const handleLogin = async () => {
    setErrorMessage(null);
    const identifier = loginId.trim();

    if (!identifier || !password) {
      showAlert("Required", "Please enter your email/username and password.");
      return;
    }

    setLoading(true);

    try {
      let emailToUse = identifier;

      // If entered value does not contain @, try looking up email by mobile or username
      if (!identifier.includes("@")) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("email")
          .eq("mobile", identifier)
          .maybeSingle();

        if (profile?.email) {
          emailToUse = profile.email;
        }
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailToUse,
        password: password,
      });

      if (error) {
        showAlert("Login Failed", error.message);
        return;
      }

      if (!data.user) {
        showAlert("Login Failed", "User account nahi mila.");
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("access_role")
        .eq("id", data.user.id)
        .maybeSingle();

      if (profileError || !profile) {
        // Self-healing fallback: Check if user has role in Auth user_metadata
        const metaRole = data.user.user_metadata?.access_role || "Staff";
        try {
          await supabase.from("profiles").upsert({
            id: data.user.id,
            email: data.user.email,
            access_role: metaRole,
            company_name:
              data.user.user_metadata?.company_name || "Mahabir Group",
          });
        } catch {}

        router.replace("/dashboard" as any);
        return;
      }

      router.replace("/dashboard" as any);
    } catch (error: any) {
      console.error("Login error:", error);
      showAlert(
        "Error",
        error?.message || "Login nahi ho paya. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  // Handle Send Reset Email Link
  const handleSendResetEmail = async () => {
    const email = forgotEmail.trim();
    if (!email) {
      setForgotErrorMsg("Please enter your registered email address.");
      return;
    }

    setForgotLoading(true);
    setForgotErrorMsg(null);
    setForgotSuccessMsg(null);

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) {
        setForgotErrorMsg(error.message);
        return;
      }
      setForgotSuccessMsg(
        `Password reset link has been sent to ${email}. Please check your inbox or spam folder.`
      );
    } catch (err: any) {
      setForgotErrorMsg(err?.message || "Failed to send reset link.");
    } finally {
      setForgotLoading(false);
    }
  };

  // Handle Set New Password
  const handleSetNewPassword = async () => {
    if (!newResetPassword || newResetPassword.length < 6) {
      setResetErrorMsg("Password must be at least 6 characters.");
      return;
    }
    if (newResetPassword !== confirmResetPassword) {
      setResetErrorMsg("Passwords do not match.");
      return;
    }

    setResetLoading(true);
    setResetErrorMsg(null);

    try {
      const { error } = await supabase.auth.updateUser({
        password: newResetPassword,
      });

      if (error) {
        setResetErrorMsg(error.message);
        return;
      }

      setResetSuccessMsg(
        "Password has been updated successfully! You can now log in."
      );
      setTimeout(() => {
        setShowResetModal(false);
        setPassword(newResetPassword);
        setNewResetPassword("");
        setConfirmResetPassword("");
        setResetSuccessMsg(null);
      }, 2000);
    } catch (err: any) {
      setResetErrorMsg(err?.message || "Failed to update password.");
    } finally {
      setResetLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#7A0C2E" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Background Decorative Blur Shapes matching Apps Script design */}
      <View style={styles.blurCircleTop} />
      <View style={styles.blurCircleBottom} />

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.loginCard}>
            {/* Logo Image */}
            <View style={styles.logoWrapper}>
              <Image
                source={require("@/assets/images/mahabir-logo.png")}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>

            {/* Title & Subtitle */}
            <Text style={styles.heading}>IMS, PMS and Task System</Text>
            <Text style={styles.description}>Please login to continue</Text>

            {/* Error Message Box */}
            {errorMessage && (
              <View style={styles.errorBox}>
                <Text style={styles.errorBoxText}>{errorMessage}</Text>
              </View>
            )}

            {/* Email / Username Input */}
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Email / Username</Text>
              <TextInput
                style={styles.input}
                placeholder="you@example.com"
                placeholderTextColor="#A0AEC0"
                value={loginId}
                onChangeText={(text) => {
                  setLoginId(text);
                  if (errorMessage) setErrorMessage(null);
                }}
                autoCapitalize="none"
                keyboardType="email-address"
                autoCorrect={false}
                returnKeyType="next"
              />
            </View>

            {/* Password Input with Show/Hide Eye */}
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Password</Text>
              <View style={styles.passwordContainer}>
                <TextInput
                  style={styles.passwordInput}
                  placeholder="••••••••"
                  placeholderTextColor="#A0AEC0"
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  returnKeyType="done"
                  onSubmitEditing={handleLogin}
                />
                <TouchableOpacity
                  style={styles.eyeButton}
                  onPress={() => setShowPassword(!showPassword)}
                  activeOpacity={0.7}
                >
                  <FontAwesome5
                    name={showPassword ? "eye-slash" : "eye"}
                    size={16}
                    color="#6B7280"
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Options Row: Remember Me & Forgot Password */}
            <View style={styles.optionsRow}>
              <TouchableOpacity
                style={styles.checkboxRow}
                onPress={() => setRememberMe(!rememberMe)}
                activeOpacity={0.8}
              >
                <View
                  style={[
                    styles.checkbox,
                    rememberMe && styles.checkboxActive,
                  ]}
                >
                  {rememberMe && (
                    <FontAwesome5 name="check" size={10} color="#FFFFFF" />
                  )}
                </View>
                <Text style={styles.rememberText}>Remember me</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setForgotEmail(loginId.includes("@") ? loginId : "");
                  setForgotErrorMsg(null);
                  setForgotSuccessMsg(null);
                  setShowForgotModal(true);
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.forgotText}>Forgot Password?</Text>
              </TouchableOpacity>
            </View>

            {/* Login Button */}
            <TouchableOpacity
              style={styles.loginButton}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.9}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.loginButtonText}>Login</Text>
              )}
            </TouchableOpacity>

            <Text style={styles.securityText}>
              Authorized personnel only • Mahabir IMS
            </Text>
          </View>

          <Text style={styles.footer}>Mahabir IMS © 2026</Text>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* FORGOT PASSWORD MODAL */}
      <Modal visible={showForgotModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <View style={styles.modalIconWrap}>
                  <FontAwesome5 name="key" size={16} color="#7A0C2E" />
                </View>
                <View>
                  <Text style={styles.modalTitle}>Forgot Password</Text>
                  <Text style={styles.modalSubtitle}>
                    Reset your Mahabir IMS password
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setShowForgotModal(false)}
                style={styles.modalCloseBtn}
              >
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {forgotErrorMsg && (
              <View style={styles.errorBox}>
                <Text style={styles.errorBoxText}>{forgotErrorMsg}</Text>
              </View>
            )}

            {forgotSuccessMsg && (
              <View style={styles.successBox}>
                <FontAwesome5
                  name="check-circle"
                  size={14}
                  color="#15803D"
                  style={{ marginRight: 8, marginTop: 2 }}
                />
                <Text style={styles.successBoxText}>{forgotSuccessMsg}</Text>
              </View>
            )}

            {!forgotSuccessMsg ? (
              <View style={styles.modalBody}>
                <Text style={styles.modalHelpText}>
                  Apna registered email address enter karein. Hum aapko password
                  reset karne ka secure link send karenge:
                </Text>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Registered Email</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="you@example.com"
                    placeholderTextColor="#A0AEC0"
                    value={forgotEmail}
                    onChangeText={setForgotEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>

                <TouchableOpacity
                  style={styles.modalSubmitBtn}
                  onPress={handleSendResetEmail}
                  disabled={forgotLoading}
                  activeOpacity={0.85}
                >
                  {forgotLoading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSubmitBtnText}>
                      Send Reset Link
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.modalBody}>
                <TouchableOpacity
                  style={styles.modalDoneBtn}
                  onPress={() => setShowForgotModal(false)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.modalDoneBtnText}>Back to Login</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* SET NEW PASSWORD MODAL (From reset link) */}
      <Modal visible={showResetModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <View style={styles.modalIconWrap}>
                  <FontAwesome5 name="lock" size={16} color="#7A0C2E" />
                </View>
                <View>
                  <Text style={styles.modalTitle}>Set New Password</Text>
                  <Text style={styles.modalSubtitle}>
                    Enter your new secure password
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setShowResetModal(false)}
                style={styles.modalCloseBtn}
              >
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {resetErrorMsg && (
              <View style={styles.errorBox}>
                <Text style={styles.errorBoxText}>{resetErrorMsg}</Text>
              </View>
            )}

            {resetSuccessMsg && (
              <View style={styles.successBox}>
                <FontAwesome5
                  name="check-circle"
                  size={14}
                  color="#15803D"
                  style={{ marginRight: 8, marginTop: 2 }}
                />
                <Text style={styles.successBoxText}>{resetSuccessMsg}</Text>
              </View>
            )}

            {!resetSuccessMsg && (
              <View style={styles.modalBody}>
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>New Password</Text>
                  <View style={styles.passwordContainer}>
                    <TextInput
                      style={styles.passwordInput}
                      placeholder="Minimum 6 characters"
                      placeholderTextColor="#A0AEC0"
                      value={newResetPassword}
                      onChangeText={setNewResetPassword}
                      secureTextEntry={!showNewResetPassword}
                      autoCapitalize="none"
                    />
                    <TouchableOpacity
                      style={styles.eyeButton}
                      onPress={() =>
                        setShowNewResetPassword(!showNewResetPassword)
                      }
                      activeOpacity={0.7}
                    >
                      <FontAwesome5
                        name={showNewResetPassword ? "eye-slash" : "eye"}
                        size={16}
                        color="#6B7280"
                      />
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Confirm Password</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Re-enter new password"
                    placeholderTextColor="#A0AEC0"
                    value={confirmResetPassword}
                    onChangeText={setConfirmResetPassword}
                    secureTextEntry={!showNewResetPassword}
                    autoCapitalize="none"
                  />
                </View>

                <TouchableOpacity
                  style={styles.modalSubmitBtn}
                  onPress={handleSetNewPassword}
                  disabled={resetLoading}
                  activeOpacity={0.85}
                >
                  {resetLoading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSubmitBtnText}>Save Password</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FBF7F9",
    position: "relative",
  },
  centerContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#FBF7F9",
  },
  blurCircleTop: {
    position: "absolute",
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: "rgba(122, 12, 46, 0.08)",
    top: -100,
    right: -80,
  },
  blurCircleBottom: {
    position: "absolute",
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: "rgba(189, 75, 75, 0.06)",
    bottom: -60,
    left: -80,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  loginCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    paddingHorizontal: 28,
    paddingVertical: 32,
    width: "100%",
    maxWidth: 420,
    borderWidth: 1,
    borderColor: "#F0E1E7",
    ...Platform.select({
      ios: {
        shadowColor: "#7A0C2E",
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.1,
        shadowRadius: 20,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: "0 10px 25px -5px rgba(122, 12, 46, 0.08)",
      },
    }),
  },
  logoWrapper: {
    alignItems: "center",
    marginBottom: 16,
  },
  logoImage: {
    width: 130,
    height: 60,
  },
  heading: {
    fontSize: 20,
    fontWeight: "700",
    color: "#7A0C2E",
    textAlign: "center",
    marginBottom: 4,
    letterSpacing: -0.3,
  },
  description: {
    fontSize: 13,
    color: "#6B7280",
    textAlign: "center",
    marginBottom: 20,
  },
  errorBox: {
    backgroundColor: "#FEF2F2",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#FECACA",
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 16,
  },
  errorBoxText: {
    color: "#DC2626",
    fontSize: 12,
    fontWeight: "500",
    textAlign: "center",
  },
  successBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#F0FDF4",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#BBF7D0",
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
  },
  successBoxText: {
    flex: 1,
    color: "#166534",
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 18,
  },
  inputGroup: {
    marginBottom: 16,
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
    borderColor: "#E5E7EB",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: "#1F2937",
  },
  passwordContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 12,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: "#1F2937",
  },
  eyeButton: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  optionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
    marginTop: 2,
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: "#D1D5DB",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 8,
    backgroundColor: "#FFFFFF",
  },
  checkboxActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  rememberText: {
    fontSize: 13,
    color: "#4B5563",
    fontWeight: "500",
  },
  forgotText: {
    fontSize: 13,
    color: "#7A0C2E",
    fontWeight: "600",
  },
  loginButton: {
    backgroundColor: "#7A0C2E",
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  loginButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  securityText: {
    fontSize: 11,
    color: "#9CA3AF",
    textAlign: "center",
  },
  footer: {
    fontSize: 12,
    color: "#9CA3AF",
    textAlign: "center",
    marginTop: 20,
  },

  // Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 22,
    width: "100%",
    maxWidth: 420,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.15,
        shadowRadius: 16,
      },
      android: {
        elevation: 10,
      },
    }),
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  modalTitleRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  modalIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FDF2F4",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#1F2937",
  },
  modalSubtitle: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 1,
  },
  modalCloseBtn: {
    padding: 6,
  },
  modalBody: {
    marginTop: 4,
  },
  modalHelpText: {
    fontSize: 13,
    color: "#4B5563",
    lineHeight: 19,
    marginBottom: 16,
  },
  modalSubmitBtn: {
    backgroundColor: "#7A0C2E",
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  modalSubmitBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  modalDoneBtn: {
    backgroundColor: "#F3F4F6",
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalDoneBtnText: {
    color: "#374151",
    fontSize: 14,
    fontWeight: "600",
  },
});
