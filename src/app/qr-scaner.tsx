import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  KeyboardAvoidingView,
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
import {
  CameraView,
  useCameraPermissions,
  scanFromURLAsync,
  type BarcodeScanningResult,
} from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { supabase } from "../services/supabase";
import {
  fetchAllStockTransactions,
  insertStockTransactionSchemaSafe,
  normalizeTxType,
  updateItemStockSchemaSafe,
} from "../utils/stock-db";

export type ScannedPayload = {
  raw: string;
  itemName: string;
  quantity: number;
  serialNo?: string;
  type: "In" | "Out";
};

export type RecentScanItem = {
  id: string;
  itemName: string;
  type: "In" | "Out";
  quantity: number;
  serialNo?: string;
  timestamp: string;
  success: boolean;
};

// Parser to support the user's specific QR formats
export function parseQrData(
  rawData: string,
  defaultType: "In" | "Out" = "In"
): ScannedPayload {
  const text = (rawData || "").trim();
  let itemName = "";
  let quantity = 1;
  let serialNo = "";

  // 1. Check if payload is JSON
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      const obj = JSON.parse(text);
      itemName = obj.item || obj.itemName || obj.name || "";
      quantity = Number(obj.qty || obj.quantity) || 1;
      serialNo = obj.sn || obj.serial || obj.serialNo || "";
      return {
        raw: text,
        itemName,
        quantity,
        serialNo,
        type: obj.type === "Out" ? "Out" : defaultType,
      };
    } catch {}
  }

  // 2. Check if payload is Pipe or Newline delimited (User's QR format)
  // Format 1: "Item: CC-10-RAW\nQty: 50\nS/N: 101"
  // Format 2: "Item: CC-10-RAW|Qty: 50|S/N: 101"
  const tokens = text.split(/[\r\n|]+/);
  tokens.forEach((token) => {
    const trimmed = token.trim();
    if (/^item\s*:/i.test(trimmed)) {
      itemName = trimmed.replace(/^item\s*:/i, "").trim();
    } else if (/^qty\s*:/i.test(trimmed)) {
      const qtyStr = trimmed.replace(/^qty\s*:/i, "").trim();
      quantity = parseFloat(qtyStr) || 1;
    } else if (
      /^s\/n\s*:/i.test(trimmed) ||
      /^sn\s*:/i.test(trimmed) ||
      /^serial\s*:/i.test(trimmed)
    ) {
      serialNo = trimmed.replace(/^(s\/n|sn|serial)\s*:/i, "").trim();
    }
  });

  // 3. Fallback: If no "Item:" prefix found, treat whole text as item name
  if (!itemName) {
    itemName = text;
  }

  return {
    raw: text,
    itemName,
    quantity,
    serialNo,
    type: defaultType,
  };
}

export default function QrScannerScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const isMobile = windowWidth < 600;

  // Camera permissions & settings
  const [permission, requestPermission] = useCameraPermissions();
  const [torchActive, setTorchActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<"back" | "front">(
    Platform.OS === "web" ? "front" : "back"
  );
  const [hasCameraHardware, setHasCameraHardware] = useState<boolean | null>(
    Platform.OS !== "web" ? true : null
  );
  const [cameraMountError, setCameraMountError] = useState<string | null>(null);
  const [permissionRequesting, setPermissionRequesting] = useState(false);

  const isInsecureOrigin =
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    window.location.protocol === "http:" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1";

  // Scanner Operational Settings
  const [autoSubmit, setAutoSubmit] = useState(true); // Direct auto-submit on scan
  const [defaultMovementType, setDefaultMovementType] = useState<"In" | "Out">("In");
  const [isScanningActive, setIsScanningActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // User details
  const [currentUserEmail, setCurrentUserEmail] = useState("Unknown");

  // Last Scanned Item (for Review modal if auto-submit is OFF)
  const [reviewPayload, setReviewPayload] = useState<ScannedPayload | null>(null);
  const [reviewQty, setReviewQty] = useState("1");
  const [reviewType, setReviewType] = useState<"In" | "Out">("In");
  const [reviewEstCode, setReviewEstCode] = useState("");

  // Recent Scans List
  const [recentScans, setRecentScans] = useState<RecentScanItem[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Manual Test Input (for web/emulator without physical camera)
  const [manualCodeInput, setManualCodeInput] = useState("");

  // Laser line animation
  const [laserAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(laserAnim, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(laserAnim, {
          toValue: 0,
          duration: 1800,
          useNativeDriver: true,
        }),
      ])
    ).start();
  }, [laserAnim]);

  // Check hardware & environment on mount
  useEffect(() => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      // Check available cameras
      if (navigator.mediaDevices?.enumerateDevices) {
        navigator.mediaDevices
          .enumerateDevices()
          .then((devices) => {
            const videoDevs = devices.filter((d) => d.kind === "videoinput");
            setHasCameraHardware(videoDevs.length > 0);
          })
          .catch(() => {
            setHasCameraHardware(false);
          });
      }
    }

    // Auto-prompt permission on native mobile on initial mount
    if (Platform.OS !== "web") {
      requestPermission().catch((e) => {
        console.warn("Mobile camera permission auto request:", e);
      });
    }
  }, [requestPermission]);

  // Explicit user permission click handler
  const handleRequestCameraPermission = async () => {
    try {
      setPermissionRequesting(true);
      setCameraMountError(null);

      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: true,
          });
          stream.getTracks().forEach((track) => track.stop());
        } catch (e: any) {
          if (e?.name === "NotFoundError" || e?.name === "DevicesNotFoundError") {
            setHasCameraHardware(false);
            notify("No Camera", "Aapke device me koi camera/webcam connected nahi hai.");
            return;
          }
          if (e?.name === "NotAllowedError" || e?.name === "PermissionDeniedError") {
            notify(
              "Permission Blocked",
              "Browser me camera blocked hai. Browser URL bar me Camera icon (📷) par click karein aur 'Always allow' select karein."
            );
            return;
          }
        }
      }

      const res = await requestPermission();
      if (!res.granted) {
        notify(
          "Permission Required",
          Platform.OS === "web"
            ? "Browser URL address bar me Camera icon par click karke 'Allow' karein aur page reload karein."
            : "Camera permission allow karein ya Settings me jaakar enable karein."
        );
      }
    } catch (err: any) {
      console.warn("Request permission error:", err);
      notify("Notice", err?.message || "Camera open karne me issue aaya.");
    } finally {
      setPermissionRequesting(false);
    }
  };

  // Load Current User
  useEffect(() => {
    async function loadUser() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user?.email) setCurrentUserEmail(user.email);
      } catch (e) {
        console.warn("User load error:", e);
      }
    }
    loadUser();
  }, []);

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  // Show temporary toast feedback
  const showFeedbackToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  }, []);

  // Submit parsed item to Supabase and update stock
  const submitTransactionToSupabase = async (payload: ScannedPayload) => {
    setIsSubmitting(true);
    const nowIso = new Date().toISOString();
    const qty = payload.quantity;
    const estCode = payload.serialNo ? `S/N: ${payload.serialNo}` : "QR-SCAN";
    const cleanPayloadName = payload.itemName.trim();

    try {
      // 1. Fetch item from items table to get canonical name & closing stock
      let canonicalItemName = cleanPayloadName;
      let currentStock = 0;
      let matchedItemCode = "";

      try {
        const { data: itemData } = await supabase
          .from("items")
          .select("item_name, vendor_item_name, closing_stock")
          .ilike("item_name", cleanPayloadName)
          .maybeSingle();

        if (itemData) {
          canonicalItemName = itemData.item_name || cleanPayloadName;
          matchedItemCode = itemData.vendor_item_name || "";
          currentStock = Number(itemData.closing_stock || 0);
        }

        // Calculate live sum across ALL matching transactions (paginated, supports type & in_out)
        const { data: txs } = await fetchAllStockTransactions(
          supabase,
          canonicalItemName
        );

        if (txs && txs.length > 0) {
          let sumIn = 0;
          let sumOut = 0;
          txs.forEach((t) => {
            const norm = normalizeTxType(t);
            const q = Number(t.quantity || 0);
            if (norm === "In") sumIn += q;
            else sumOut += q;
          });
          currentStock = Math.max(0, sumIn - sumOut);
        }
      } catch (e) {
        console.warn("Item lookup fallback:", e);
      }

      // Check stock sufficiency for OUT
      if (payload.type === "Out" && currentStock < qty) {
        notify(
          "Insufficient Stock",
          `Available stock is only ${currentStock}, but you are trying to scan OUT ${qty} units.`
        );
        return false;
      }

      // 2. Calculate new stock
      const stockDelta = payload.type === "In" ? qty : -qty;
      const newStock = Math.max(0, currentStock + stockDelta);

      // 3. Append transaction record into stock_transactions (schema-safe across App & Sheet columns)
      const todayDate = nowIso.split("T")[0];
      const { error: txError } = await insertStockTransactionSchemaSafe(
        supabase,
        {
          item_name: canonicalItemName,
          item_code: matchedItemCode,
          type: payload.type,
          in_out: payload.type,
          quantity: qty,
          user_email: currentUserEmail,
          user_name: currentUserEmail,
          est_code: estCode,
          est_no: estCode,
          client_name: "",
          previous_stock: currentStock,
          new_stock: newStock,
          created_at: nowIso,
          timestamp: nowIso,
          entry_date: todayDate,
          date: todayDate,
        }
      );

      if (txError) {
        notify("Save Failed", `Supabase me entry save nahi hui: ${txError}`);
        return false;
      }

      // 4. Update closing_stock in items table (schema-safe)
      await updateItemStockSchemaSafe(
        supabase,
        canonicalItemName,
        newStock,
        currentUserEmail
      );

      // 5. Update Recent Scans State
      const newRecent: RecentScanItem = {
        id: "scan-" + Date.now(),
        itemName: canonicalItemName,
        type: payload.type,
        quantity: qty,
        serialNo: payload.serialNo,
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        success: true,
      };

      setRecentScans((prev) => [newRecent, ...prev.slice(0, 19)]);
      showFeedbackToast(
        `✅ [${payload.type}] ${canonicalItemName} (Qty: ${qty}) saved to IMS!`
      );
      return true;
    } catch (err: any) {
      console.error("Submit transaction error:", err);
      notify("Submit Error", err.message || "Entry submit nahi ho saki.");
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  // Barcode scanned callback from camera
  const handleBarcodeScanned = async (result: BarcodeScanningResult) => {
    if (!isScanningActive || isSubmitting) return;

    // Temporarily pause scanner to prevent multiple rapid reads of same QR
    setIsScanningActive(false);

    const parsed = parseQrData(result.data, defaultMovementType);

    if (autoSubmit) {
      // Direct auto-submit mode
      await submitTransactionToSupabase(parsed);
      // Re-arm camera after 1.8 seconds cooldown
      setTimeout(() => {
        setIsScanningActive(true);
      }, 1800);
    } else {
      // Manual review mode
      setReviewPayload(parsed);
      setReviewQty(String(parsed.quantity));
      setReviewType(parsed.type);
      setReviewEstCode(parsed.serialNo ? `S/N: ${parsed.serialNo}` : "");
    }
  };

  // Pick QR image from device gallery / files
  const handlePickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 1,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        const asset = result.assets[0];
        try {
          const barcodes = await scanFromURLAsync(asset.uri, [
            "qr",
            "code128",
            "code39",
            "ean13",
          ]);
          if (barcodes && barcodes.length > 0) {
            handleBarcodeScanned(barcodes[0]);
          } else {
            notify(
              "No QR Found",
              "Chuni gayi image me koi QR code detect nahi hua. Clear photo select karein."
            );
          }
        } catch {
          notify(
            "Scan Notice",
            "Direct image decode is platform par available nahi hai. Aap camera ya niche diye gaye Test input ka use kar sakte hain."
          );
        }
      }
    } catch (err: any) {
      notify("Error", err?.message || "Gallery open nahi ho saki.");
    }
  };

  // Submit from Manual Review Modal
  const handleConfirmReviewSubmit = async () => {
    if (!reviewPayload) return;
    const finalQty = parseFloat(reviewQty) || 1;

    const payloadToSubmit: ScannedPayload = {
      ...reviewPayload,
      quantity: finalQty,
      type: reviewType,
      serialNo:
        reviewEstCode.replace(/^s\/n:\s*/i, "").trim() || reviewPayload.serialNo,
    };

    const success = await submitTransactionToSupabase(payloadToSubmit);
    if (success) {
      setReviewPayload(null);
      setTimeout(() => {
        setIsScanningActive(true);
      }, 800);
    }
  };

  // Manual Test Submit (for Web or Testing without physical camera)
  const handleManualTestSubmit = async () => {
    if (!manualCodeInput.trim()) {
      notify("Required", "Kripya QR text ya item name enter karein.");
      return;
    }

    const parsed = parseQrData(manualCodeInput.trim(), defaultMovementType);
    if (autoSubmit) {
      await submitTransactionToSupabase(parsed);
      setManualCodeInput("");
    } else {
      setReviewPayload(parsed);
      setReviewQty(String(parsed.quantity));
      setReviewType(parsed.type);
      setReviewEstCode(parsed.serialNo ? `S/N: ${parsed.serialNo}` : "");
      setManualCodeInput("");
    }
  };

  const laserTranslateY = laserAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 210],
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Header Bar */}
        <View style={styles.header}>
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

          <View style={{ flex: 1, alignItems: "center" }}>
            <Text style={styles.headerTitle}>QR Scanner</Text>
            <Text style={styles.headerSub}>Auto-Append to IMS In/Out</Text>
          </View>

          {/* Quick jump to IMS In/Out screen */}
          <TouchableOpacity
            style={styles.imsPageBtn}
            onPress={() => router.push("/stock" as any)}
            activeOpacity={0.85}
          >
            <FontAwesome5
              name="exchange-alt"
              size={11}
              color="#FFFFFF"
              style={{ marginRight: 5 }}
            />
            <Text style={styles.imsPageBtnText}>IMS In/Out</Text>
          </TouchableOpacity>
        </View>

        {/* Feedback Toast Banner */}
        {toastMessage && (
          <View style={styles.feedbackToast}>
            <Text style={styles.feedbackToastText}>{toastMessage}</Text>
          </View>
        )}

        {/* Camera / Viewport Container */}
        <View style={styles.cameraContainer}>
          {!permission ? (
            <View style={styles.permissionCard}>
              <ActivityIndicator size="large" color="#7A0C2E" />
              <Text style={styles.loadingCameraText}>Starting Camera...</Text>
            </View>
          ) : !permission.granted ? (
            <View style={styles.permissionCard}>
              <View style={styles.permissionIconCircle}>
                <FontAwesome5 name="camera" size={32} color="#7A0C2E" />
              </View>
              <Text style={styles.permissionTitle}>Camera Permission Required</Text>
              <Text style={styles.permissionDesc}>
                QR code scan karke IMS In/Out me live data submit karne ke liye
                camera access allow karein.
              </Text>

              {hasCameraHardware === false && (
                <View style={styles.warningNoticeBox}>
                  <FontAwesome5
                    name="exclamation-triangle"
                    size={12}
                    color="#B45309"
                    style={{ marginRight: 6 }}
                  />
                  <Text style={styles.warningNoticeText}>
                    Aapke computer me koi webcam detect nahi hua. Niche diye gaye
                    Test Bar ya Gallery se QR submit karein, ya mobile phone par
                    app open karein.
                  </Text>
                </View>
              )}

              {isInsecureOrigin && (
                <View style={styles.warningNoticeBox}>
                  <FontAwesome5
                    name="info-circle"
                    size={12}
                    color="#1D4ED8"
                    style={{ marginRight: 6 }}
                  />
                  <Text style={styles.infoNoticeText}>
                    Chrome browser sirf &quot;localhost&quot; ya &quot;https&quot; par camera allow
                    karta hai. Computer par localhost:8081 se open karein.
                  </Text>
                </View>
              )}

              <View style={{ gap: 10, width: "100%", maxWidth: 300 }}>
                <TouchableOpacity
                  style={styles.grantBtn}
                  onPress={handleRequestCameraPermission}
                  disabled={permissionRequesting}
                  activeOpacity={0.85}
                >
                  {permissionRequesting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <FontAwesome5
                        name="camera"
                        size={13}
                        color="#FFFFFF"
                        style={{ marginRight: 8 }}
                      />
                      <Text style={styles.grantBtnText}>Camera On Karein</Text>
                    </>
                  )}
                </TouchableOpacity>

                {Platform.OS !== "web" && !permission.canAskAgain ? (
                  <TouchableOpacity
                    style={styles.settingsBtn}
                    onPress={() => Linking.openSettings()}
                    activeOpacity={0.85}
                  >
                    <FontAwesome5
                      name="cog"
                      size={13}
                      color="#7A0C2E"
                      style={{ marginRight: 8 }}
                    />
                    <Text style={styles.settingsBtnText}>
                      Open Device Settings
                    </Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  style={styles.galleryBtn}
                  onPress={handlePickImage}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="image"
                    size={13}
                    color="#374151"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.galleryBtnText}>Pick QR from Gallery</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : cameraMountError ? (
            <View style={styles.permissionCard}>
              <View style={styles.permissionIconCircle}>
                <FontAwesome5 name="video-slash" size={30} color="#DC2626" />
              </View>
              <Text style={styles.permissionTitle}>Camera Start Nahi Hua</Text>
              <Text style={styles.permissionDesc}>{cameraMountError}</Text>
              <View style={{ gap: 10, width: "100%", maxWidth: 280, marginTop: 12 }}>
                <TouchableOpacity
                  style={styles.grantBtn}
                  onPress={() => {
                    setCameraMountError(null);
                    setCameraFacing((prev) => (prev === "back" ? "front" : "back"));
                  }}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="sync-alt"
                    size={13}
                    color="#FFFFFF"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.grantBtnText}>
                    Switch to {cameraFacing === "back" ? "Front Webcam" : "Back Camera"}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.galleryBtn}
                  onPress={handlePickImage}
                  activeOpacity={0.85}
                >
                  <FontAwesome5
                    name="image"
                    size={13}
                    color="#374151"
                    style={{ marginRight: 8 }}
                  />
                  <Text style={styles.galleryBtnText}>Upload Image Instead</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.cameraWrapper}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing={cameraFacing}
                enableTorch={torchActive}
                barcodeScannerSettings={{
                  barcodeTypes: ["qr", "code128", "code39", "ean13"],
                }}
                onBarcodeScanned={
                  isScanningActive ? handleBarcodeScanned : undefined
                }
                onMountError={(err) => {
                  console.warn("Camera mount error:", err);
                  setCameraMountError(
                    err?.message || "Camera mount error. Please switch camera or check permissions."
                  );
                }}
              />

              {/* Darkened Overlay around target */}
              <View style={styles.overlayTop} />
              <View style={styles.overlayMiddleRow}>
                <View style={styles.overlaySide} />

                {/* Reticle / Target Box */}
                <View style={styles.reticleBox}>
                  {/* Target Corners */}
                  <View style={[styles.corner, styles.cornerTL]} />
                  <View style={[styles.corner, styles.cornerTR]} />
                  <View style={[styles.corner, styles.cornerBL]} />
                  <View style={[styles.corner, styles.cornerBR]} />

                  {/* Animated Red Laser Line */}
                  {isScanningActive && (
                    <Animated.View
                      style={[
                        styles.laserLine,
                        { transform: [{ translateY: laserTranslateY }] },
                      ]}
                    />
                  )}

                  {!isScanningActive && isSubmitting && (
                    <View style={styles.processingBadge}>
                      <ActivityIndicator color="#FFFFFF" size="small" />
                      <Text style={styles.processingText}>Submitting to IMS...</Text>
                    </View>
                  )}
                </View>

                <View style={styles.overlaySide} />
              </View>
              <View style={styles.overlayBottom}>
                <Text style={styles.alignHintText}>
                  Point camera at the printed Mahabir QR Label
                </Text>
              </View>

              {/* Floating Camera Controls */}
              <View style={styles.floatingControls}>
                {/* Torch / Flashlight */}
                <TouchableOpacity
                  style={[
                    styles.controlCircle,
                    torchActive && styles.controlCircleActive,
                  ]}
                  onPress={() => setTorchActive(!torchActive)}
                  activeOpacity={0.8}
                >
                  <FontAwesome5
                    name={torchActive ? "lightbulb" : "bolt"}
                    size={16}
                    color={torchActive ? "#F59E0B" : "#FFFFFF"}
                  />
                </TouchableOpacity>

                {/* Camera Flip (Front/Back) */}
                <TouchableOpacity
                  style={styles.controlCircle}
                  onPress={() =>
                    setCameraFacing(cameraFacing === "back" ? "front" : "back")
                  }
                  activeOpacity={0.8}
                >
                  <FontAwesome5 name="sync-alt" size={15} color="#FFFFFF" />
                </TouchableOpacity>

                {/* Gallery Photo Pick */}
                <TouchableOpacity
                  style={styles.controlCircle}
                  onPress={handlePickImage}
                  activeOpacity={0.8}
                >
                  <FontAwesome5 name="image" size={15} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* Mode Switcher Toolbar */}
        <View style={styles.modeToolbar}>
          {/* Movement Type Toggle: In vs Out */}
          <View style={styles.typeToggleWrapper}>
            <TouchableOpacity
              style={[
                styles.typeBtn,
                defaultMovementType === "In" && styles.typeBtnInActive,
              ]}
              onPress={() => setDefaultMovementType("In")}
              activeOpacity={0.85}
            >
              <FontAwesome5
                name="arrow-down"
                size={11}
                color={defaultMovementType === "In" ? "#FFFFFF" : "#166534"}
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.typeBtnText,
                  defaultMovementType === "In" && styles.typeBtnTextActive,
                ]}
              >
                Scan IN
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.typeBtn,
                defaultMovementType === "Out" && styles.typeBtnOutActive,
              ]}
              onPress={() => setDefaultMovementType("Out")}
              activeOpacity={0.85}
            >
              <FontAwesome5
                name="arrow-up"
                size={11}
                color={defaultMovementType === "Out" ? "#FFFFFF" : "#991B1B"}
                style={{ marginRight: 5 }}
              />
              <Text
                style={[
                  styles.typeBtnText,
                  defaultMovementType === "Out" && styles.typeBtnTextActive,
                ]}
              >
                Scan OUT
              </Text>
            </TouchableOpacity>
          </View>

          {/* Auto-Submit Switch */}
          <TouchableOpacity
            style={[
              styles.autoSubmitToggle,
              autoSubmit && styles.autoSubmitToggleActive,
            ]}
            onPress={() => setAutoSubmit(!autoSubmit)}
            activeOpacity={0.8}
          >
            <FontAwesome5
              name={autoSubmit ? "bolt" : "pause"}
              size={11}
              color={autoSubmit ? "#15803D" : "#6B7280"}
              style={{ marginRight: 5 }}
            />
            <Text
              style={[
                styles.autoSubmitText,
                autoSubmit && styles.autoSubmitTextActive,
              ]}
            >
              {autoSubmit ? "Auto-Submit: ON" : "Auto-Submit: OFF"}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Quick Simulator / Manual Entry Bar */}
        <View style={styles.manualEntryBar}>
          <TextInput
            style={styles.manualInput}
            placeholder="Test QR: Item: COTTON CANVAS 10 OZ|Qty: 50|S/N: 101"
            placeholderTextColor="#9CA3AF"
            value={manualCodeInput}
            onChangeText={setManualCodeInput}
          />
          <TouchableOpacity
            style={styles.manualSubmitBtn}
            onPress={handleManualTestSubmit}
            disabled={isSubmitting}
            activeOpacity={0.85}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.manualSubmitBtnText}>Test Scan</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Recent Scans Feed (Session History) */}
        <View style={styles.recentFeedCard}>
          <View style={styles.recentHeader}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <FontAwesome5
                name="history"
                size={12}
                color="#7A0C2E"
                style={{ marginRight: 6 }}
              />
              <Text style={styles.recentTitle}>
                Recent Scans ({recentScans.length})
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => router.push("/stock" as any)}
              style={styles.viewInImsBtn}
            >
              <Text style={styles.viewInImsText}>Open IMS Page ➔</Text>
            </TouchableOpacity>
          </View>

          {recentScans.length === 0 ? (
            <View style={styles.emptyRecentBox}>
              <Text style={styles.emptyRecentText}>
                Abhi tak koi QR scan nahi hua. Camera ko printed label par point
                karein.
              </Text>
            </View>
          ) : (
            <ScrollView
              style={{ maxHeight: isMobile ? 140 : 180 }}
              nestedScrollEnabled
            >
              {recentScans.map((scan) => (
                <View key={scan.id} style={styles.recentRow}>
                  <View
                    style={[
                      styles.recentBadge,
                      scan.type === "In"
                        ? styles.recentBadgeIn
                        : styles.recentBadgeOut,
                    ]}
                  >
                    <Text
                      style={[
                        styles.recentBadgeText,
                        scan.type === "In"
                          ? styles.recentBadgeTextIn
                          : styles.recentBadgeTextOut,
                      ]}
                    >
                      {scan.type}
                    </Text>
                  </View>

                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.recentItemName} numberOfLines={1}>
                      {scan.itemName}
                    </Text>
                    {scan.serialNo ? (
                      <Text style={styles.recentSerial}>
                        S/N: {scan.serialNo}
                      </Text>
                    ) : null}
                  </View>

                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={styles.recentQty}>Qty: {scan.quantity}</Text>
                    <Text style={styles.recentTime}>{scan.timestamp}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>

      {/* MANUAL REVIEW & CONFIRMATION MODAL (If Auto-Submit is OFF) */}
      <Modal visible={!!reviewPayload} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Confirm Stock Entry</Text>
                <Text style={styles.modalSub}>
                  QR Data scanned successfully
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setReviewPayload(null);
                  setIsScanningActive(true);
                }}
              >
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 380 }}>
              <View style={styles.modalBody}>
                {/* Item Name */}
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Item Name</Text>
                  <Text style={styles.scannedItemDisplay}>
                    {reviewPayload?.itemName}
                  </Text>
                </View>

                {/* Movement Type Toggle */}
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Movement Type</Text>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <TouchableOpacity
                      style={[
                        styles.reviewTypeBtn,
                        reviewType === "In" && styles.reviewTypeBtnInActive,
                      ]}
                      onPress={() => setReviewType("In")}
                    >
                      <FontAwesome5
                        name="arrow-down"
                        size={12}
                        color={reviewType === "In" ? "#FFFFFF" : "#166534"}
                        style={{ marginRight: 6 }}
                      />
                      <Text
                        style={[
                          styles.reviewTypeBtnText,
                          reviewType === "In" && styles.reviewTypeBtnTextActive,
                        ]}
                      >
                        Stock In
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.reviewTypeBtn,
                        reviewType === "Out" && styles.reviewTypeBtnOutActive,
                      ]}
                      onPress={() => setReviewType("Out")}
                    >
                      <FontAwesome5
                        name="arrow-up"
                        size={12}
                        color={reviewType === "Out" ? "#FFFFFF" : "#991B1B"}
                        style={{ marginRight: 6 }}
                      />
                      <Text
                        style={[
                          styles.reviewTypeBtnText,
                          reviewType === "Out" && styles.reviewTypeBtnTextActive,
                        ]}
                      >
                        Stock Out
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Quantity */}
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Quantity (Qty × Bundle)</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={reviewQty}
                    onChangeText={setReviewQty}
                    keyboardType="numeric"
                  />
                </View>

                {/* S/N or Est Code */}
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Serial / Est Code</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={reviewEstCode}
                    onChangeText={setReviewEstCode}
                    placeholder="e.g. S/N: 101"
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.cancelModalBtn}
                    onPress={() => {
                      setReviewPayload(null);
                      setIsScanningActive(true);
                    }}
                  >
                    <Text style={styles.cancelModalBtnText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.submitModalBtn}
                    onPress={handleConfirmReviewSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Text style={styles.submitModalBtnText}>
                        Submit to IMS
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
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
    backgroundColor: "#111827",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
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
    fontWeight: "700",
    fontSize: 12,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#1F2937",
  },
  headerSub: {
    fontSize: 10,
    color: "#6B7280",
  },
  imsPageBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  imsPageBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 12,
  },

  feedbackToast: {
    backgroundColor: "#15803D",
    paddingVertical: 8,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  feedbackToastText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 12,
  },

  // Camera Container
  cameraContainer: {
    flex: 1,
    position: "relative",
    backgroundColor: "#000000",
    overflow: "hidden",
  },
  cameraWrapper: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },

  // Overlays
  overlayTop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  overlayMiddleRow: {
    height: 230,
    flexDirection: "row",
  },
  overlaySide: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  overlayBottom: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    alignItems: "center",
    paddingTop: 16,
  },
  alignHintText: {
    color: "#E5E7EB",
    fontSize: 12,
    fontWeight: "600",
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },

  // Reticle / Target Box
  reticleBox: {
    width: 230,
    height: 230,
    position: "relative",
    justifyContent: "center",
    alignItems: "center",
  },
  corner: {
    position: "absolute",
    width: 28,
    height: 28,
    borderColor: "#7A0C2E",
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 3.5,
    borderLeftWidth: 3.5,
    borderTopLeftRadius: 8,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 3.5,
    borderRightWidth: 3.5,
    borderTopRightRadius: 8,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3.5,
    borderLeftWidth: 3.5,
    borderBottomLeftRadius: 8,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3.5,
    borderRightWidth: 3.5,
    borderBottomRightRadius: 8,
  },
  laserLine: {
    position: "absolute",
    top: 10,
    left: 10,
    right: 10,
    height: 2.5,
    backgroundColor: "#EF4444",
    shadowColor: "#EF4444",
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  processingBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(122, 12, 46, 0.9)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 8,
  },
  processingText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },

  // Floating Controls
  floatingControls: {
    position: "absolute",
    right: 16,
    top: 16,
    gap: 12,
  },
  controlCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  controlCircleActive: {
    backgroundColor: "rgba(245, 158, 11, 0.3)",
    borderColor: "#F59E0B",
  },

  // Mode Toolbar
  modeToolbar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  typeToggleWrapper: {
    flexDirection: "row",
    backgroundColor: "#F3F4F6",
    borderRadius: 8,
    padding: 2,
    gap: 4,
  },
  typeBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  typeBtnInActive: {
    backgroundColor: "#166534",
  },
  typeBtnOutActive: {
    backgroundColor: "#7A0C2E",
  },
  typeBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#4B5563",
  },
  typeBtnTextActive: {
    color: "#FFFFFF",
  },
  autoSubmitToggle: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  autoSubmitToggleActive: {
    backgroundColor: "#DCFCE7",
    borderColor: "#BBF7D0",
  },
  autoSubmitText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#6B7280",
  },
  autoSubmitTextActive: {
    color: "#166534",
  },

  // Manual Entry Bar (Simulator / Fallback)
  manualEntryBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    gap: 8,
  },
  manualInput: {
    flex: 1,
    height: 38,
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 12,
    color: "#1F2937",
  },
  manualSubmitBtn: {
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 12,
    height: 38,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 8,
  },
  manualSubmitBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 12,
  },

  // Recent Scans Feed
  recentFeedCard: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 10,
    maxHeight: 220,
  },
  recentHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  recentTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#1F2937",
  },
  viewInImsBtn: {
    paddingVertical: 2,
  },
  viewInImsText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  emptyRecentBox: {
    paddingVertical: 12,
    alignItems: "center",
  },
  emptyRecentText: {
    fontSize: 11,
    color: "#9CA3AF",
    textAlign: "center",
  },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#F9FAFB",
  },
  recentBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  recentBadgeIn: {
    backgroundColor: "#DCFCE7",
  },
  recentBadgeOut: {
    backgroundColor: "#FEE2E2",
  },
  recentBadgeText: {
    fontSize: 10,
    fontWeight: "800",
  },
  recentBadgeTextIn: {
    color: "#166534",
  },
  recentBadgeTextOut: {
    color: "#991B1B",
  },
  recentItemName: {
    fontSize: 12,
    fontWeight: "700",
    color: "#1F2937",
  },
  recentSerial: {
    fontSize: 10,
    color: "#6B7280",
  },
  recentQty: {
    fontSize: 11,
    fontWeight: "700",
    color: "#1F2937",
  },
  recentTime: {
    fontSize: 10,
    color: "#9CA3AF",
  },

  // Permission Card
  permissionCard: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  loadingCameraText: {
    marginTop: 12,
    fontSize: 14,
    color: "#4B5563",
    fontWeight: "600",
  },
  permissionIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#FDF2F4",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  permissionTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#1F2937",
    marginBottom: 6,
  },
  permissionDesc: {
    fontSize: 12,
    color: "#6B7280",
    textAlign: "center",
    lineHeight: 18,
    marginBottom: 18,
    maxWidth: 280,
  },
  grantBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
  },
  grantBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },
  settingsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#FCE7EB",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 8,
  },
  settingsBtnText: {
    color: "#7A0C2E",
    fontWeight: "700",
    fontSize: 13,
  },
  galleryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 8,
  },
  galleryBtnText: {
    color: "#374151",
    fontWeight: "600",
    fontSize: 13,
  },
  warningNoticeBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 16,
    maxWidth: 320,
  },
  warningNoticeText: {
    color: "#92400E",
    fontSize: 11,
    lineHeight: 16,
    flex: 1,
    fontWeight: "600",
  },
  infoNoticeText: {
    color: "#1E40AF",
    fontSize: 11,
    lineHeight: 16,
    flex: 1,
    fontWeight: "600",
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
    borderRadius: 16,
    padding: 20,
    width: "100%",
    maxWidth: 420,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    paddingBottom: 8,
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
    marginTop: 1,
  },
  modalBody: {
    marginTop: 4,
  },
  inputGroup: {
    marginBottom: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 4,
  },
  scannedItemDisplay: {
    fontSize: 14,
    fontWeight: "800",
    color: "#7A0C2E",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 6,
  },
  reviewTypeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    backgroundColor: "#F9FAFB",
  },
  reviewTypeBtnInActive: {
    backgroundColor: "#166534",
    borderColor: "#166534",
  },
  reviewTypeBtnOutActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  reviewTypeBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#4B5563",
  },
  reviewTypeBtnTextActive: {
    color: "#FFFFFF",
  },
  modalInput: {
    height: 40,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 13,
    backgroundColor: "#F9FAFB",
    color: "#1F2937",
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
});
