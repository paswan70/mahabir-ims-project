import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { File } from "expo-file-system";
import { usePathname, useRouter } from "expo-router";
import * as Speech from "expo-speech";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import {
  type AiChatMessage,
  APP_PAGES,
  askMahabirAi,
  fetchLiveImsSnapshot,
  type LiveImsSnapshot,
} from "../services/mahabir-ai";

const QUICK_PROMPTS = [
  "Aaj kitna IN aur OUT hua?",
  "Low stock items dikhao",
  "QR Scanner open karo",
  "Generate QR kholo",
  "Pending tasks batao",
];

let msgSequence = 0;
function nextMessageId(prefix: string): string {
  msgSequence += 1;
  return `${prefix}-${msgSequence}`;
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/\*\*/g, "")
    .replace(/[`*_#]/g, "")
    .replace(/\n+/g, ". ")
    .trim();
}

export function MahabirAiWidget() {
  const router = useRouter();
  const pathname = usePathname();
  const messagesScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<AiChatMessage[]>([
    {
      id: "welcome",
      role: "ai",
      text: "Namaste! Main Mahabir AI hu (Gemini 3.8). Aap kisi bhi item ka stock, In/Out report, QR bundle, ya tasks pooch sakte hain — ya mic dabakar bolkar kisi bhi page par ja sakte hain!",
      suggestedRoutes: ["/ims-stock", "/stock", "/qr-scaner", "/generate-qr"],
      timestamp: "",
    },
  ]);
  const [inputText, setInputText] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [snapshot, setSnapshot] = useState<LiveImsSnapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);

  // Voice Input & Output States
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isWebListening, setIsWebListening] = useState(false);

  const webRecognitionRef = useRef<any>(null);
  const webMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const webAudioChunksRef = useRef<Blob[]>([]);
  const webTranscriptRef = useRef<string>("");

  // Native audio recorder (SDK 58 expo-audio)
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const isRecording = isWebListening || recorderState.isRecording;

  const isAuthScreen = !pathname || pathname === "/" || pathname === "/index";

  // Auto-scroll to latest message
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        messagesScrollRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages, isThinking, isOpen]);

  if (isAuthScreen) {
    return null;
  }

  function handleOpenModal() {
    setIsOpen(true);
    refreshLiveData();
  }

  function handleCloseModal() {
    Speech.stop();
    setIsSpeaking(false);
    if (webRecognitionRef.current) {
      try {
        webRecognitionRef.current.stop();
      } catch {}
    }
    setIsWebListening(false);
    setIsOpen(false);
  }

  function speakReply(text: string) {
    const clean = stripMarkdownForSpeech(text);
    if (!clean) return;
    Speech.stop();
    setIsSpeaking(true);
    Speech.speak(clean, {
      language: "en-IN",
      rate: 1.0,
      onDone: () => setIsSpeaking(false),
      onStopped: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
    });
  }

  function stopSpeaking() {
    Speech.stop();
    setIsSpeaking(false);
  }

  function canAccessRoute(
    route: string,
    snap: LiveImsSnapshot | null
  ): { allowed: boolean; reason?: string } {
    const page = APP_PAGES.find((p) => p.route === route);
    if (!page) return { allowed: false, reason: "Page route nahi mila." };

    const isAdmin = snap?.user.role?.toLowerCase() === "admin";
    if (page.adminOnly && !isAdmin) {
      return {
        allowed: false,
        reason: "Kewal Administrators hi User Management page open kar sakte hain.",
      };
    }

    if (
      !isAdmin &&
      snap?.user.allowedPages &&
      snap.user.allowedPages.length > 0 &&
      !snap.user.allowedPages.includes(page.id)
    ) {
      return {
        allowed: false,
        reason: `Access Restricted: Aapko "${page.title}" ka access nahi mila hai.`,
      };
    }

    return { allowed: true };
  }

  function navigateToPage(route: string, snap: LiveImsSnapshot | null) {
    const check = canAccessRoute(route, snap);
    if (!check.allowed) {
      const msg = check.reason || "Permission required.";
      if (Platform.OS === "web") window.alert(msg);
      else Alert.alert("Access Denied", msg);
      return false;
    }
    setIsOpen(false);
    router.push(route as any);
    return true;
  }

  async function refreshLiveData() {
    setLoadingSnapshot(true);
    try {
      const fresh = await fetchLiveImsSnapshot();
      setSnapshot(fresh);
    } catch (e) {
      console.warn("Refresh snapshot error:", e);
    } finally {
      setLoadingSnapshot(false);
    }
  }

  async function handleSendQuery(options?: {
    textOverride?: string;
    audioBase64?: string;
    audioMimeType?: string;
    fromVoice?: boolean;
  }) {
    const queryText = (options?.textOverride ?? inputText).trim();
    const hasAudio = Boolean(options?.audioBase64 && options?.audioMimeType);

    if (!queryText && !hasAudio) return;
    if (isThinking) return;

    const userDisplayText = queryText || "🎤 Voice message sent...";
    const userMsg: AiChatMessage = {
      id: nextMessageId("u"),
      role: "user",
      text: userDisplayText,
      timestamp: nowTimeLabel(),
    };

    if (!options?.textOverride) {
      setInputText("");
    }
    setMessages((prev) => [...prev, userMsg]);
    setIsThinking(true);

    try {
      const liveSnap = await fetchLiveImsSnapshot();
      setSnapshot(liveSnap);

      const res = await askMahabirAi({
        question: queryText,
        audioBase64: options?.audioBase64,
        audioMimeType: options?.audioMimeType,
        history: messages,
        snapshot: liveSnap,
        currentRoute: pathname || "/dashboard",
      });

      let finalReply = res.reply;
      let navigatedTo: string | null = null;

      if (res.navigateTo) {
        const check = canAccessRoute(res.navigateTo, liveSnap);
        if (check.allowed) {
          navigatedTo = res.navigateTo;
        } else {
          finalReply = check.reason || finalReply;
        }
      }

      const aiMsg: AiChatMessage = {
        id: nextMessageId("a"),
        role: "ai",
        text: finalReply,
        suggestedRoutes: res.suggestedRoutes,
        navigatedTo,
        timestamp: nowTimeLabel(),
      };

      setMessages((prev) => [...prev, aiMsg]);

      if (autoSpeak || options?.fromVoice) {
        speakReply(finalReply);
      }

      if (navigatedTo) {
        setTimeout(() => {
          handleCloseModal();
          router.push(navigatedTo as any);
        }, 700);
      }
    } catch (err: any) {
      const errText =
        err?.message || "Gemini AI se connect hone me problem aayi.";
      setMessages((prev) => [
        ...prev,
        {
          id: nextMessageId("e"),
          role: "ai",
          text: `⚠️ ${errText}`,
          timestamp: nowTimeLabel(),
        },
      ]);
    } finally {
      setIsThinking(false);
    }
  }

  // Mic toggle handler (Web SpeechRecognition -> Web MediaRecorder -> Native expo-audio)
  async function handleMicPress() {
    if (isThinking) return;
    stopSpeaking();

    if (Platform.OS === "web" && typeof window !== "undefined") {
      // Stop if currently listening
      if (isWebListening) {
        if (webRecognitionRef.current) {
          try {
            webRecognitionRef.current.stop();
          } catch {}
        }
        if (
          webMediaRecorderRef.current &&
          webMediaRecorderRef.current.state !== "inactive"
        ) {
          webMediaRecorderRef.current.stop();
        }
        setIsWebListening(false);
        return;
      }

      const SpeechRec =
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition;

      if (SpeechRec) {
        try {
          const recognition = new SpeechRec();
          recognition.lang = "en-IN";
          recognition.interimResults = true;
          recognition.maxAlternatives = 1;
          webTranscriptRef.current = "";

          recognition.onresult = (event: any) => {
            let transcript = "";
            for (let i = 0; i < event.results.length; i++) {
              transcript += event.results[i][0].transcript;
            }
            webTranscriptRef.current = transcript.trim();
            setInputText(transcript);
          };

          recognition.onerror = (event: any) => {
            console.warn("Web SpeechRecognition error:", event?.error);
            setIsWebListening(false);
            if (event?.error === "not-allowed") {
              window.alert(
                "Microphone permission allow karein browser address bar se."
              );
            }
          };

          recognition.onend = () => {
            setIsWebListening(false);
            const spoken = webTranscriptRef.current.trim();
            if (spoken) {
              setInputText("");
              handleSendQuery({ textOverride: spoken, fromVoice: true });
            }
          };

          webRecognitionRef.current = recognition;
          setIsWebListening(true);
          recognition.start();
          return;
        } catch (e) {
          console.warn("SpeechRecognition init fallback:", e);
        }
      }

      // Fallback Web MediaRecorder -> sends audio directly to Gemini
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        webAudioChunksRef.current = [];
        mediaRecorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) webAudioChunksRef.current.push(ev.data);
        };
        mediaRecorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(webAudioChunksRef.current, {
            type: "audio/webm",
          });
          const reader = new FileReader();
          reader.onloadend = () => {
            const dataUrl = String(reader.result || "");
            const base64 = dataUrl.split(",")[1] || "";
            if (base64) {
              handleSendQuery({
                textOverride: "🎤 Voice Question",
                audioBase64: base64,
                audioMimeType: "audio/webm",
                fromVoice: true,
              });
            }
          };
          reader.readAsDataURL(blob);
        };
        webMediaRecorderRef.current = mediaRecorder;
        setIsWebListening(true);
        mediaRecorder.start();
      } catch {
        window.alert(
          "Microphone access nahi mil paya. Browser settings me mic allow karein."
        );
      }
      return;
    }

    // Native Mobile (Android / iOS) via expo-audio
    try {
      if (recorderState.isRecording) {
        await recorder.stop();
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
        const uri = recorder.uri;
        if (uri) {
          const audioFile = new File(uri);
          const base64 = await audioFile.base64();
          if (base64) {
            await handleSendQuery({
              textOverride: "🎤 Voice Question",
              audioBase64: base64,
              audioMimeType: "audio/mp4",
              fromVoice: true,
            });
          }
        }
        return;
      }

      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Mic Permission Required",
          "Bolkar poochne ke liye microphone permission allow karein."
        );
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (err: any) {
      console.warn("Native mic error:", err);
      Alert.alert("Mic Error", err?.message || "Voice record nahi ho saka.");
    }
  }

  return (
    <>
      {/* FLOATING GLOBAL MAHABIR AI BUTTON */}
      <TouchableOpacity
        style={styles.floatingAiBtn}
        onPress={handleOpenModal}
        activeOpacity={0.85}
        accessibilityLabel="Open Mahabir AI Assistant"
      >
        <FontAwesome5 name="robot" size={22} color="#FFFFFF" />
        <View style={styles.aiBadgeDot} />
      </TouchableOpacity>

      {/* MAHABIR AI CHAT & VOICE MODAL */}
      <Modal visible={isOpen} transparent animationType="slide">
        <SafeAreaView style={styles.modalBackdrop}>
          <KeyboardAvoidingView
            style={styles.modalContainer}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View style={styles.aiModalCard}>
              {/* Header */}
              <View style={styles.aiModalHeader}>
                <View style={styles.aiHeaderLeft}>
                  <View style={styles.aiAvatarBox}>
                    <FontAwesome5 name="robot" size={16} color="#FFFFFF" />
                  </View>
                  <View style={{ flexShrink: 1 }}>
                    <Text style={styles.aiHeaderTitle}>Mahabir AI</Text>
                    <Text style={styles.aiHeaderSubtitle} numberOfLines={1}>
                      {loadingSnapshot
                        ? "Syncing live IMS data..."
                        : snapshot
                          ? `Gemini 3.8 • ${snapshot.items.length} Items • ${snapshot.transactions.length} Logs`
                          : "Gemini 3.8 • All Pages & Voice"}
                    </Text>
                  </View>
                </View>

                <View style={styles.aiHeaderActions}>
                  <TouchableOpacity
                    style={[
                      styles.headerIconPill,
                      autoSpeak && styles.headerIconPillActive,
                    ]}
                    onPress={() => {
                      if (autoSpeak) stopSpeaking();
                      setAutoSpeak((v) => !v);
                    }}
                  >
                    <FontAwesome5
                      name={autoSpeak ? "volume-up" : "volume-mute"}
                      size={12}
                      color="#FFFFFF"
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.headerIconPill}
                    onPress={refreshLiveData}
                    disabled={loadingSnapshot}
                  >
                    {loadingSnapshot ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <FontAwesome5 name="sync-alt" size={12} color="#FFFFFF" />
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.headerCloseBtn}
                    onPress={handleCloseModal}
                  >
                    <FontAwesome5 name="times" size={15} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Messages Feed */}
              <ScrollView
                ref={messagesScrollRef}
                style={styles.messagesArea}
                contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
              >
                {messages.map((msg) => {
                  const isUser = msg.role === "user";
                  return (
                    <View
                      key={msg.id}
                      style={[
                        styles.bubbleWrap,
                        isUser ? styles.bubbleWrapUser : styles.bubbleWrapAi,
                      ]}
                    >
                      <View
                        style={[
                          styles.chatBubble,
                          isUser ? styles.userBubble : styles.aiBubble,
                        ]}
                      >
                        <Text
                          style={
                            isUser ? styles.userBubbleText : styles.aiBubbleText
                          }
                        >
                          {msg.text}
                        </Text>

                        {!isUser ? (
                          <View style={styles.aiBubbleFooter}>
                            <TouchableOpacity
                              style={styles.speakMiniBtn}
                              onPress={() =>
                                isSpeaking
                                  ? stopSpeaking()
                                  : speakReply(msg.text)
                              }
                            >
                              <FontAwesome5
                                name={isSpeaking ? "stop" : "volume-up"}
                                size={10}
                                color="#7A0C2E"
                                style={{ marginRight: 4 }}
                              />
                              <Text style={styles.speakMiniText}>
                                {isSpeaking ? "Stop" : "Listen"}
                              </Text>
                            </TouchableOpacity>

                            {msg.navigatedTo ? (
                              <View style={styles.navDonePill}>
                                <FontAwesome5
                                  name="external-link-alt"
                                  size={9}
                                  color="#065F46"
                                  style={{ marginRight: 4 }}
                                />
                                <Text style={styles.navDoneText}>
                                  Opening{" "}
                                  {APP_PAGES.find(
                                    (p) => p.route === msg.navigatedTo
                                  )?.title || msg.navigatedTo}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        ) : null}
                      </View>

                      {/* Suggested Page Open Pills */}
                      {!isUser &&
                      msg.suggestedRoutes &&
                      msg.suggestedRoutes.length > 0 ? (
                        <View style={styles.routeChipsRow}>
                          {msg.suggestedRoutes.map((route) => {
                            const page = APP_PAGES.find(
                              (p) => p.route === route
                            );
                            if (!page) return null;
                            return (
                              <TouchableOpacity
                                key={route}
                                style={styles.routeChipBtn}
                                onPress={() => navigateToPage(route, snapshot)}
                              >
                                <FontAwesome5
                                  name="arrow-right"
                                  size={9}
                                  color="#7A0C2E"
                                  style={{ marginRight: 5 }}
                                />
                                <Text style={styles.routeChipText}>
                                  Open {page.title}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  );
                })}

                {isThinking ? (
                  <View style={[styles.chatBubble, styles.aiBubble]}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <ActivityIndicator size="small" color="#7A0C2E" />
                      <Text style={styles.thinkingText}>
                        Mahabir AI live data check kar raha hai...
                      </Text>
                    </View>
                  </View>
                ) : null}
              </ScrollView>

              {/* Quick Suggestion Chips */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.quickPromptsBar}
                contentContainerStyle={styles.quickPromptsContent}
              >
                {QUICK_PROMPTS.map((prompt) => (
                  <TouchableOpacity
                    key={prompt}
                    style={styles.quickPromptChip}
                    onPress={() => handleSendQuery({ textOverride: prompt })}
                    disabled={isThinking}
                  >
                    <Text style={styles.quickPromptText}>{prompt}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Listening Banner */}
              {isRecording ? (
                <View style={styles.listeningBar}>
                  <View style={styles.listeningDot} />
                  <Text style={styles.listeningText}>
                    {Platform.OS === "web"
                      ? "Sun raha hu... Boliye (tap Mic to stop)"
                      : "Recording voice... Tap Mic again to send"}
                  </Text>
                </View>
              ) : null}

              {/* Input Bar with Mic + Send */}
              <View style={styles.aiInputArea}>
                <TouchableOpacity
                  style={[styles.micBtn, isRecording && styles.micBtnActive]}
                  onPress={handleMicPress}
                  disabled={isThinking}
                  activeOpacity={0.8}
                  accessibilityLabel="Voice Input Microphone"
                >
                  <FontAwesome5
                    name={isRecording ? "stop" : "microphone"}
                    size={15}
                    color="#FFFFFF"
                  />
                </TouchableOpacity>

                <TextInput
                  style={styles.aiTextInput}
                  placeholder="Poochhein ya bolein: 'QR scanner kholo'..."
                  placeholderTextColor="#9CA3AF"
                  value={inputText}
                  onChangeText={setInputText}
                  onSubmitEditing={() => handleSendQuery()}
                  editable={!isThinking}
                />

                <TouchableOpacity
                  style={[
                    styles.aiSendBtn,
                    (!inputText.trim() || isThinking) && { opacity: 0.6 },
                  ]}
                  onPress={() => handleSendQuery()}
                  disabled={!inputText.trim() || isThinking}
                >
                  <FontAwesome5 name="paper-plane" size={14} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  floatingAiBtn: {
    position: "absolute",
    bottom: 22,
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
    elevation: 8,
    zIndex: 999,
  },
  aiBadgeDot: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: "#10B981",
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(17, 24, 39, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 12,
  },
  modalContainer: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "90%",
    flex: 1,
    justifyContent: "center",
  },
  aiModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    overflow: "hidden",
    flex: 1,
    maxHeight: 680,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 18,
    elevation: 10,
  },
  aiModalHeader: {
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  aiHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  aiAvatarBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.18)",
    justifyContent: "center",
    alignItems: "center",
  },
  aiHeaderTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  aiHeaderSubtitle: {
    fontSize: 11,
    color: "#FCE7EB",
    marginTop: 1,
  },
  aiHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  headerIconPill: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(255,255,255,0.16)",
    justifyContent: "center",
    alignItems: "center",
  },
  headerIconPillActive: {
    backgroundColor: "#10B981",
  },
  headerCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: "center",
    alignItems: "center",
  },
  messagesArea: {
    flex: 1,
    padding: 12,
    backgroundColor: "#F9FAFB",
  },
  bubbleWrap: {
    maxWidth: "88%",
    gap: 5,
  },
  bubbleWrapUser: {
    alignSelf: "flex-end",
    alignItems: "flex-end",
  },
  bubbleWrapAi: {
    alignSelf: "flex-start",
    alignItems: "flex-start",
  },
  chatBubble: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  userBubble: {
    backgroundColor: "#7A0C2E",
    borderBottomRightRadius: 3,
  },
  aiBubble: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderBottomLeftRadius: 3,
  },
  userBubbleText: {
    fontSize: 13,
    color: "#FFFFFF",
    lineHeight: 19,
  },
  aiBubbleText: {
    fontSize: 13,
    color: "#111827",
    lineHeight: 19,
  },
  aiBubbleFooter: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 6,
    paddingTop: 5,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  speakMiniBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  speakMiniText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  navDonePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  navDoneText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#065F46",
  },
  routeChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  routeChipBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#FBCFE8",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  routeChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#7A0C2E",
  },
  thinkingText: {
    fontSize: 12,
    color: "#6B7280",
    fontWeight: "600",
  },
  quickPromptsBar: {
    maxHeight: 42,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
  },
  quickPromptsContent: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
    alignItems: "center",
  },
  quickPromptChip: {
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  quickPromptText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#374151",
  },
  listeningBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderTopWidth: 1,
    borderTopColor: "#FECACA",
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  listeningDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#DC2626",
  },
  listeningText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#991B1B",
  },
  aiInputArea: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
  },
  micBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#1F2937",
    justifyContent: "center",
    alignItems: "center",
  },
  micBtnActive: {
    backgroundColor: "#DC2626",
  },
  aiTextInput: {
    flex: 1,
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 13,
    color: "#111827",
    minHeight: 40,
  },
  aiSendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
  },
});
