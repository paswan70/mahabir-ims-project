import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import { Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import type { DateFilterPreset } from "../utils/stock-db";

type DateFilterBarProps = {
  preset: DateFilterPreset;
  onChangePreset: (next: DateFilterPreset) => void;
  customFrom: string;
  customTo: string;
  onChangeCustomFrom: (val: string) => void;
  onChangeCustomTo: (val: string) => void;
};

const PRESET_OPTIONS: { key: DateFilterPreset; label: string }[] = [
  { key: "all", label: "All Dates" },
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7days", label: "Last 7 Days" },
  { key: "month", label: "This Month" },
  { key: "custom", label: "Custom Date" },
];

export function DateFilterBar({
  preset,
  onChangePreset,
  customFrom,
  customTo,
  onChangeCustomFrom,
  onChangeCustomTo,
}: DateFilterBarProps) {
  return (
    <View style={styles.wrapper}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        <View style={styles.iconLabel}>
          <FontAwesome5 name="calendar-alt" size={11} color="#6B7280" />
          <Text style={styles.labelText}>Date:</Text>
        </View>
        {PRESET_OPTIONS.map((opt) => {
          const active = preset === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => onChangePreset(opt.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {preset === "custom" ? (
        <View style={styles.customRangeRow}>
          <View style={styles.dateInputGroup}>
            <Text style={styles.dateFieldLabel}>From:</Text>
            {Platform.OS === "web" ? (
              <input
                type="date"
                value={customFrom}
                onChange={(e) => onChangeCustomFrom(e.target.value)}
                style={{
                  border: "1px solid #D1D5DB",
                  borderRadius: 6,
                  padding: "4px 8px",
                  fontSize: 12,
                  color: "#111827",
                  backgroundColor: "#FFFFFF",
                }}
              />
            ) : (
              <TextInput
                style={styles.dateInput}
                placeholder="YYYY-MM-DD"
                placeholderTextColor="#9CA3AF"
                value={customFrom}
                onChangeText={onChangeCustomFrom}
              />
            )}
          </View>

          <View style={styles.dateInputGroup}>
            <Text style={styles.dateFieldLabel}>To:</Text>
            {Platform.OS === "web" ? (
              <input
                type="date"
                value={customTo}
                onChange={(e) => onChangeCustomTo(e.target.value)}
                style={{
                  border: "1px solid #D1D5DB",
                  borderRadius: 6,
                  padding: "4px 8px",
                  fontSize: 12,
                  color: "#111827",
                  backgroundColor: "#FFFFFF",
                }}
              />
            ) : (
              <TextInput
                style={styles.dateInput}
                placeholder="YYYY-MM-DD"
                placeholderTextColor="#9CA3AF"
                value={customTo}
                onChangeText={onChangeCustomTo}
              />
            )}
          </View>

          {customFrom || customTo ? (
            <TouchableOpacity
              style={styles.clearDateBtn}
              onPress={() => {
                onChangeCustomFrom("");
                onChangeCustomTo("");
              }}
            >
              <Text style={styles.clearDateText}>Clear</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 8,
  },
  chipsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 2,
  },
  iconLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginRight: 2,
  },
  labelText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#6B7280",
  },
  chip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  chipActive: {
    backgroundColor: "#7A0C2E",
    borderColor: "#7A0C2E",
  },
  chipText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#374151",
  },
  chipTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  customRangeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    backgroundColor: "#F9FAFB",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  dateInputGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  dateFieldLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#4B5563",
  },
  dateInput: {
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
    color: "#111827",
    backgroundColor: "#FFFFFF",
    minWidth: 105,
  },
  clearDateBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: "#FEE2E2",
  },
  clearDateText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#991B1B",
  },
});
