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
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import { supabase } from "../services/supabase";
import { getUserInitials } from "../utils/user";

export type TaskItem = {
  id: string;
  title: string;
  description: string;
  assigned_to: string;
  priority: "High" | "Medium" | "Low";
  status: "Pending" | "In Progress" | "Completed";
  category: "Inventory" | "Purchase" | "Operations" | "General";
  due_date?: string;
  created_at: string;
  created_by?: string;
};

const DEFAULT_INITIAL_TASKS: TaskItem[] = [
  {
    id: "task-1",
    title: "Raw material stock audit & count",
    description: "Verify closing balance of fabrics and accessories in Godown A.",
    assigned_to: "Sumit Paswan",
    priority: "High",
    status: "In Progress",
    category: "Inventory",
    due_date: "Today, 5:00 PM",
    created_at: new Date().toISOString(),
  },
  {
    id: "task-2",
    title: "Supplier invoice verification for roll lot #42",
    description: "Check purchase rates and delivery slip against Purchase FMS.",
    assigned_to: "Accounts Desk",
    priority: "Medium",
    status: "Pending",
    category: "Purchase",
    due_date: "Tomorrow, 2:00 PM",
    created_at: new Date().toISOString(),
  },
  {
    id: "task-3",
    title: "Segregate defective return batch",
    description: "Inspect returned inventory items and record in Segregate IMS.",
    assigned_to: "Ramesh Kumar",
    priority: "Low",
    status: "Completed",
    category: "Operations",
    due_date: "Yesterday",
    created_at: new Date().toISOString(),
  },
];

export default function TasksScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const isMobile = windowWidth < 600;

  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentUserEmail, setCurrentUserEmail] = useState("User");

  // Create Task Modal States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newAssignee, setNewAssignee] = useState("");
  const [newPriority, setNewPriority] = useState<"High" | "Medium" | "Low">("Medium");
  const [newCategory, setNewCategory] = useState<
    "Inventory" | "Purchase" | "Operations" | "General"
  >("Inventory");
  const [newDueDate, setNewDueDate] = useState("Today, 6:00 PM");

  // Delete Task state
  const [taskToDelete, setTaskToDelete] = useState<TaskItem | null>(null);

  function notify(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  async function loadTasksData() {
    try {
      // 1. Get current user
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.email) {
        setCurrentUserEmail(user.email);
      }

      // 2. Try fetching from Supabase table `tasks`
      let loadedTasks: TaskItem[] | null = null;
      try {
        const { data, error } = await supabase
          .from("tasks")
          .select("*")
          .order("created_at", { ascending: false });

        if (!error && data && data.length > 0) {
          loadedTasks = data as TaskItem[];
        }
      } catch {
        // Table might not exist yet
      }

      // 3. Fallback to localStorage if Supabase has no records or no table
      if (!loadedTasks || loadedTasks.length === 0) {
        try {
          const cached = localStorage.getItem("mahabir_tasks_list");
          if (cached) {
            loadedTasks = JSON.parse(cached);
          }
        } catch {
          // ignore
        }
      }

      if (!loadedTasks || loadedTasks.length === 0) {
        loadedTasks = DEFAULT_INITIAL_TASKS;
        try {
          localStorage.setItem(
            "mahabir_tasks_list",
            JSON.stringify(DEFAULT_INITIAL_TASKS)
          );
        } catch {}
      }

      setTasks(loadedTasks);
    } catch (err) {
      console.error("Task load error:", err);
      setTasks(DEFAULT_INITIAL_TASKS);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let isSubscribed = true;
    const timer = setTimeout(() => {
      if (isSubscribed) {
        loadTasksData();
      }
    }, 0);
    return () => {
      isSubscribed = false;
      clearTimeout(timer);
    };
  }, []);

  function saveTasksLocally(newTasks: TaskItem[]) {
    setTasks(newTasks);
    try {
      localStorage.setItem("mahabir_tasks_list", JSON.stringify(newTasks));
    } catch {}
  }

  // Handle status toggle (Pending -> In Progress -> Completed -> Pending)
  async function handleCycleStatus(task: TaskItem) {
    const nextStatus: "Pending" | "In Progress" | "Completed" =
      task.status === "Pending"
        ? "In Progress"
        : task.status === "In Progress"
        ? "Completed"
        : "Pending";

    const updated = tasks.map((t) =>
      t.id === task.id ? { ...t, status: nextStatus } : t
    );
    saveTasksLocally(updated);

    // Sync to Supabase in background
    try {
      await supabase.from("tasks").update({ status: nextStatus }).eq("id", task.id);
    } catch {}
  }

  // Handle Create Task
  async function handleCreateTask() {
    if (!newTitle.trim()) {
      notify("Required", "Task ka title enter karna zaroori hai.");
      return;
    }

    setSubmitting(true);
    const newTask: TaskItem = {
      id: "task-" + Date.now(),
      title: newTitle.trim(),
      description: newDesc.trim() || "No additional notes.",
      assigned_to: newAssignee.trim() || currentUserEmail.split("@")[0],
      priority: newPriority,
      status: "Pending",
      category: newCategory,
      due_date: newDueDate.trim() || "Today",
      created_at: new Date().toISOString(),
      created_by: currentUserEmail,
    };

    const updated = [newTask, ...tasks];
    saveTasksLocally(updated);

    // Sync to Supabase
    try {
      await supabase.from("tasks").insert(newTask);
    } catch {}

    setSubmitting(false);
    setShowCreateModal(false);
    setNewTitle("");
    setNewDesc("");
    setNewAssignee("");
    setNewPriority("Medium");
    setNewCategory("Inventory");

    notify("Success", "Naya task create ho gaya aur team ko assign ho gaya!");
  }

  // Handle Delete Task
  async function handleConfirmDelete() {
    if (!taskToDelete) return;
    const filtered = tasks.filter((t) => t.id !== taskToDelete.id);
    saveTasksLocally(filtered);

    try {
      await supabase.from("tasks").delete().eq("id", taskToDelete.id);
    } catch {}

    setTaskToDelete(null);
  }

  // Stats Counters
  const totalCount = tasks.length;
  const pendingCount = tasks.filter((t) => t.status === "Pending").length;
  const inProgressCount = tasks.filter((t) => t.status === "In Progress").length;
  const completedCount = tasks.filter((t) => t.status === "Completed").length;

  // Filter and search
  const filteredTasks = tasks.filter((task) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      task.title.toLowerCase().includes(q) ||
      task.description.toLowerCase().includes(q) ||
      task.assigned_to.toLowerCase().includes(q) ||
      task.category.toLowerCase().includes(q);

    if (!matchesSearch) return false;

    if (selectedFilter === "All") return true;
    if (selectedFilter === "Pending") return task.status === "Pending";
    if (selectedFilter === "In Progress") return task.status === "In Progress";
    if (selectedFilter === "Completed") return task.status === "Completed";
    if (selectedFilter === "High Priority") return task.priority === "High";
    return true;
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={[styles.container, { paddingHorizontal: isMobile ? 12 : 20 }]}>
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
              style={styles.createTaskBtn}
              onPress={() => setShowCreateModal(true)}
              activeOpacity={0.85}
            >
              <FontAwesome5
                name="plus-circle"
                size={13}
                color="#FFFFFF"
                style={{ marginRight: 6 }}
              />
              <Text style={styles.createTaskBtnText}>New Task</Text>
            </TouchableOpacity>
          </View>

          {/* Title Banner */}
          <View style={styles.titleCard}>
            <View style={{ flex: 1 }}>
              <View style={styles.badgeRow}>
                <View style={styles.systemLivePill}>
                  <View style={styles.greenDot} />
                  <Text style={styles.systemLiveText}>Mahabir Task FMS</Text>
                </View>
              </View>
              <Text style={[styles.pageTitle, isMobile && { fontSize: 20 }]}>
                Task Management System
              </Text>
              <Text style={styles.pageSubtitle}>
                Create daily delegations, monitor team progress & track closing status
              </Text>
            </View>
          </View>

          {/* Stats Bar */}
          <View style={styles.statsRow}>
            <View style={[styles.statBox, { borderLeftColor: "#7A0C2E" }]}>
              <Text style={styles.statNumber}>{totalCount}</Text>
              <Text style={styles.statLabel}>Total Tasks</Text>
            </View>
            <View style={[styles.statBox, { borderLeftColor: "#F59E0B" }]}>
              <Text style={[styles.statNumber, { color: "#D97706" }]}>{pendingCount}</Text>
              <Text style={styles.statLabel}>Pending</Text>
            </View>
            <View style={[styles.statBox, { borderLeftColor: "#2563EB" }]}>
              <Text style={[styles.statNumber, { color: "#2563EB" }]}>
                {inProgressCount}
              </Text>
              <Text style={styles.statLabel}>In Progress</Text>
            </View>
            <View style={[styles.statBox, { borderLeftColor: "#10B981" }]}>
              <Text style={[styles.statNumber, { color: "#059669" }]}>
                {completedCount}
              </Text>
              <Text style={styles.statLabel}>Completed</Text>
            </View>
          </View>

          {/* Search Input */}
          <View style={styles.searchBox}>
            <FontAwesome5
              name="search"
              size={13}
              color="#9CA3AF"
              style={{ marginRight: 10 }}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Search tasks by title, assignee, category..."
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <FontAwesome5 name="times-circle" size={13} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          {/* Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterChipsRow}
          >
            {[
              { id: "All", label: "All Tasks" },
              { id: "Pending", label: "Pending" },
              { id: "In Progress", label: "In Progress" },
              { id: "Completed", label: "Completed" },
              { id: "High Priority", label: "High Priority" },
            ].map((f) => (
              <TouchableOpacity
                key={f.id}
                style={[
                  styles.filterChip,
                  selectedFilter === f.id && styles.filterChipActive,
                ]}
                onPress={() => setSelectedFilter(f.id)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    selectedFilter === f.id && styles.filterChipTextActive,
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Task List */}
          {loading ? (
            <View style={{ paddingVertical: 40, alignItems: "center" }}>
              <ActivityIndicator size="large" color="#7A0C2E" />
              <Text style={{ marginTop: 10, color: "#6B7280", fontSize: 13 }}>
                Loading tasks...
              </Text>
            </View>
          ) : filteredTasks.length === 0 ? (
            <View style={styles.emptyCard}>
              <FontAwesome5 name="clipboard-check" size={36} color="#D1D5DB" />
              <Text style={styles.emptyTitle}>No tasks found</Text>
              <Text style={styles.emptySubtitle}>
                {searchQuery
                  ? "Koi task match nahi hua. Search query check karein."
                  : "Filhal is category me koi task available nahi hai."}
              </Text>
            </View>
          ) : (
            <View style={styles.taskList}>
              {filteredTasks.map((task) => {
                const initials = getUserInitials(task.assigned_to, task.assigned_to);
                const isDone = task.status === "Completed";
                const isInProg = task.status === "In Progress";

                return (
                  <View
                    key={task.id}
                    style={[
                      styles.taskCard,
                      isDone && styles.taskCardCompleted,
                    ]}
                  >
                    {/* Top Row: Category, Priority & Delete */}
                    <View style={styles.taskCardHeader}>
                      <View style={styles.taskBadgesLeft}>
                        <View style={styles.categoryPill}>
                          <Text style={styles.categoryPillText}>{task.category}</Text>
                        </View>
                        <View
                          style={[
                            styles.priorityPill,
                            task.priority === "High"
                              ? styles.priorityHigh
                              : task.priority === "Medium"
                              ? styles.priorityMedium
                              : styles.priorityLow,
                          ]}
                        >
                          <Text
                            style={[
                              styles.priorityPillText,
                              task.priority === "High"
                                ? styles.priorityHighText
                                : task.priority === "Medium"
                                ? styles.priorityMediumText
                                : styles.priorityLowText,
                            ]}
                          >
                            {task.priority}
                          </Text>
                        </View>
                      </View>

                      <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => setTaskToDelete(task)}
                        activeOpacity={0.7}
                        accessibilityLabel="Delete task"
                      >
                        <FontAwesome5 name="trash-alt" size={11} color="#DC2626" />
                      </TouchableOpacity>
                    </View>

                    {/* Task Title & Description */}
                    <Text
                      style={[
                        styles.taskTitle,
                        isDone && styles.taskTitleCompleted,
                      ]}
                    >
                      {task.title}
                    </Text>
                    <Text
                      style={[
                        styles.taskDesc,
                        isDone && styles.taskDescCompleted,
                      ]}
                      numberOfLines={3}
                    >
                      {task.description}
                    </Text>

                    {/* Footer Row: Assignee, Due Date & Interactive Status Button */}
                    <View style={styles.taskCardFooter}>
                      <View style={styles.assigneeBox}>
                        <View style={styles.assigneeAvatar}>
                          <Text style={styles.assigneeAvatarText}>{initials}</Text>
                        </View>
                        <View>
                          <Text style={styles.assigneeName} numberOfLines={1}>
                            {task.assigned_to}
                          </Text>
                          {task.due_date && (
                            <Text style={styles.dueDateText}>
                              🕒 {task.due_date}
                            </Text>
                          )}
                        </View>
                      </View>

                      {/* Tap to cycle status */}
                      <TouchableOpacity
                        style={[
                          styles.statusBtn,
                          isDone
                            ? styles.statusBtnCompleted
                            : isInProg
                            ? styles.statusBtnInProg
                            : styles.statusBtnPending,
                        ]}
                        onPress={() => handleCycleStatus(task)}
                        activeOpacity={0.8}
                        accessibilityLabel="Change status"
                      >
                        <FontAwesome5
                          name={
                            isDone
                              ? "check-circle"
                              : isInProg
                              ? "spinner"
                              : "clock"
                          }
                          size={11}
                          color={
                            isDone ? "#059669" : isInProg ? "#2563EB" : "#D97706"
                          }
                          style={{ marginRight: 5 }}
                        />
                        <Text
                          style={[
                            styles.statusBtnText,
                            isDone
                              ? styles.statusTextCompleted
                              : isInProg
                              ? styles.statusTextInProg
                              : styles.statusTextPending,
                          ]}
                        >
                          {task.status}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* CREATE NEW TASK MODAL */}
      <Modal visible={showCreateModal} transparent animationType="slide">
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={[styles.modalCard, isMobile && { width: "94%", padding: 16 }]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Assign New Task</Text>
                <Text style={styles.modalSubtitle}>
                  Set task details, assignee & deadline
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowCreateModal(false)}>
                <FontAwesome5 name="times" size={16} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }}>
              {/* Task Title */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Task Title *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. Audit closing stock in Godown B"
                  placeholderTextColor="#9CA3AF"
                  value={newTitle}
                  onChangeText={setNewTitle}
                />
              </View>

              {/* Description */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Description / Notes</Text>
                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  multiline
                  numberOfLines={3}
                  placeholder="Specific details, instructions or batch IDs..."
                  placeholderTextColor="#9CA3AF"
                  value={newDesc}
                  onChangeText={setNewDesc}
                />
              </View>

              {/* Assignee */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Assign To (Employee / Desk)</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. Sumit Paswan or Staff"
                  placeholderTextColor="#9CA3AF"
                  value={newAssignee}
                  onChangeText={setNewAssignee}
                />
              </View>

              {/* Priority Selection */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Priority Level</Text>
                <View style={styles.pillsRow}>
                  {(["High", "Medium", "Low"] as const).map((p) => (
                    <TouchableOpacity
                      key={p}
                      style={[
                        styles.prioritySelectPill,
                        newPriority === p && styles.prioritySelectPillActive,
                      ]}
                      onPress={() => setNewPriority(p)}
                    >
                      <Text
                        style={[
                          styles.prioritySelectText,
                          newPriority === p && styles.prioritySelectTextActive,
                        ]}
                      >
                        {p}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Category Selection */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Department / Category</Text>
                <View style={styles.pillsRow}>
                  {(["Inventory", "Purchase", "Operations", "General"] as const).map(
                    (cat) => (
                      <TouchableOpacity
                        key={cat}
                        style={[
                          styles.prioritySelectPill,
                          newCategory === cat && styles.prioritySelectPillActive,
                        ]}
                        onPress={() => setNewCategory(cat)}
                      >
                        <Text
                          style={[
                            styles.prioritySelectText,
                            newCategory === cat && styles.prioritySelectTextActive,
                          ]}
                        >
                          {cat}
                        </Text>
                      </TouchableOpacity>
                    )
                  )}
                </View>
              </View>

              {/* Due Date */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Target Time / Due Date</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. Today 6:00 PM or 31 Oct"
                  placeholderTextColor="#9CA3AF"
                  value={newDueDate}
                  onChangeText={setNewDueDate}
                />
              </View>
            </ScrollView>

            {/* Modal Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setShowCreateModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleCreateTask}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.submitBtnText}>Create Task</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* CONFIRM DELETE MODAL */}
      <Modal visible={!!taskToDelete} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.deleteConfirmCard}>
            <View style={styles.deleteIconBox}>
              <FontAwesome5 name="trash-alt" size={24} color="#DC2626" />
            </View>
            <Text style={styles.deleteConfirmTitle}>Delete Task?</Text>
            <Text style={styles.deleteConfirmDesc}>
              Kya aap sach me &quot;{taskToDelete?.title}&quot; ko delete karna chahte hain?
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setTaskToDelete(null)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmDeleteBtn}
                onPress={handleConfirmDelete}
              >
                <Text style={styles.confirmDeleteBtnText}>Yes, Delete</Text>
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
    backgroundColor: "#F8F5F6",
  },
  scrollContent: {
    paddingVertical: 14,
  },
  container: {
    width: "100%",
    maxWidth: 820,
    alignSelf: "center",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  backBtnText: {
    color: "#7A0C2E",
    fontWeight: "700",
    fontSize: 12,
  },
  createTaskBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7A0C2E",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    shadowColor: "#7A0C2E",
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 3,
  },
  createTaskBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },

  // Title Card
  titleCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  badgeRow: {
    flexDirection: "row",
    marginBottom: 6,
  },
  systemLivePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  greenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#10B981",
    marginRight: 5,
  },
  systemLiveText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#065F46",
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#1F2937",
    letterSpacing: -0.3,
  },
  pageSubtitle: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 3,
  },

  // Stats
  statsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 14,
  },
  statBox: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderLeftWidth: 4,
    alignItems: "center",
  },
  statNumber: {
    fontSize: 18,
    fontWeight: "800",
    color: "#7A0C2E",
  },
  statLabel: {
    fontSize: 10,
    color: "#6B7280",
    fontWeight: "600",
    marginTop: 2,
  },

  // Search
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: "#1F2937",
    padding: 0,
  },

  // Filter Chips
  filterChipsRow: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 6,
    marginBottom: 10,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  filterChipActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#4B5563",
  },
  filterChipTextActive: {
    color: "#FFFFFF",
  },

  // Task List Cards
  taskList: {
    gap: 10,
  },
  taskCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOpacity: 0.03,
    shadowRadius: 5,
    elevation: 2,
  },
  taskCardCompleted: {
    backgroundColor: "#F9FAFB",
    borderColor: "#E5E7EB",
    opacity: 0.85,
  },
  taskCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  taskBadgesLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  categoryPill: {
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  categoryPillText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#4B5563",
  },
  priorityPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  priorityPillText: {
    fontSize: 10,
    fontWeight: "700",
  },
  priorityHigh: {
    backgroundColor: "#FEE2E2",
  },
  priorityHighText: {
    color: "#DC2626",
    fontSize: 10,
    fontWeight: "700",
  },
  priorityMedium: {
    backgroundColor: "#FEF3C7",
  },
  priorityMediumText: {
    color: "#D97706",
    fontSize: 10,
    fontWeight: "700",
  },
  priorityLow: {
    backgroundColor: "#EFF6FF",
  },
  priorityLowText: {
    color: "#2563EB",
    fontSize: 10,
    fontWeight: "700",
  },
  deleteBtn: {
    padding: 5,
  },
  taskTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#1F2937",
    marginBottom: 4,
  },
  taskTitleCompleted: {
    textDecorationLine: "line-through",
    color: "#9CA3AF",
  },
  taskDesc: {
    fontSize: 12,
    color: "#6B7280",
    lineHeight: 17,
    marginBottom: 12,
  },
  taskDescCompleted: {
    color: "#9CA3AF",
  },
  taskCardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
    paddingTop: 10,
  },
  assigneeBox: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  assigneeAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#7A0C2E",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 8,
  },
  assigneeAvatarText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
  assigneeName: {
    fontSize: 12,
    fontWeight: "700",
    color: "#374151",
  },
  dueDateText: {
    fontSize: 10,
    color: "#9CA3AF",
    marginTop: 1,
  },
  statusBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  statusBtnPending: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
  },
  statusBtnInProg: {
    backgroundColor: "#EFF6FF",
    borderColor: "#BFDBFE",
  },
  statusBtnCompleted: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
  },
  statusBtnText: {
    fontSize: 11,
    fontWeight: "700",
  },
  statusTextPending: {
    color: "#D97706",
  },
  statusTextInProg: {
    color: "#2563EB",
  },
  statusTextCompleted: {
    color: "#059669",
  },

  // Empty Card
  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 30,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#374151",
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 12,
    color: "#9CA3AF",
    textAlign: "center",
    marginTop: 4,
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
    width: "100%",
    maxWidth: 520,
    padding: 18,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 5,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#1F2937",
  },
  modalSubtitle: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
  },
  inputGroup: {
    marginBottom: 12,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#374151",
    marginBottom: 5,
  },
  textInput: {
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: "#1F2937",
  },
  textArea: {
    minHeight: 65,
    textAlignVertical: "top",
  },
  pillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  prioritySelectPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    backgroundColor: "#F9FAFB",
  },
  prioritySelectPillActive: {
    borderColor: "#7A0C2E",
    backgroundColor: "#FDF2F4",
  },
  prioritySelectText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#4B5563",
  },
  prioritySelectTextActive: {
    color: "#7A0C2E",
    fontWeight: "700",
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    alignItems: "center",
  },
  cancelBtnText: {
    color: "#4B5563",
    fontWeight: "700",
    fontSize: 13,
  },
  submitBtn: {
    flex: 1,
    backgroundColor: "#7A0C2E",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  submitBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },

  // Delete Confirm
  deleteConfirmCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 22,
    width: "90%",
    maxWidth: 400,
    alignItems: "center",
  },
  deleteIconBox: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#FEE2E2",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  deleteConfirmTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#1F2937",
    marginBottom: 6,
  },
  deleteConfirmDesc: {
    fontSize: 12,
    color: "#4B5563",
    textAlign: "center",
    marginBottom: 16,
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
