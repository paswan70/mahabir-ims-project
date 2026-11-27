import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";

type QrMatrixProps = {
  value: string;
  size?: number;
};

/**
 * Renders a crisp scannable QR code across Web (fast PNG data URL) and
 * iOS/Android (zero-native-dependency View matrix).
 */
export function QrMatrix({ value, size = 104 }: QrMatrixProps) {
  const [webDataUrl, setWebDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (Platform.OS === "web") {
      QRCode.toDataURL(value || " ", {
        width: size * 2,
        margin: 1,
        errorCorrectionLevel: "M",
        color: {
          dark: "#000000",
          light: "#FFFFFF",
        },
      })
        .then((url) => {
          if (active) setWebDataUrl(url);
        })
        .catch(() => {
          if (active) setWebDataUrl(null);
        });
    }
    return () => {
      active = false;
    };
  }, [value, size]);

  const matrix = useMemo(() => {
    if (Platform.OS === "web" && webDataUrl) return null;
    try {
      const qr = QRCode.create(value || " ", { errorCorrectionLevel: "M" });
      const count = qr.modules.size;
      const rows: boolean[][] = [];
      for (let r = 0; r < count; r++) {
        const row: boolean[] = [];
        for (let c = 0; c < count; c++) {
          row.push(Boolean(qr.modules.get(r, c)));
        }
        rows.push(row);
      }
      return { count, rows };
    } catch {
      return null;
    }
  }, [value, webDataUrl]);

  if (Platform.OS === "web" && webDataUrl) {
    return (
      <Image
        source={{ uri: webDataUrl }}
        style={{ width: size, height: size, backgroundColor: "#FFFFFF" }}
        resizeMode="contain"
      />
    );
  }

  if (!matrix) {
    return <View style={[styles.fallbackBox, { width: size, height: size }]} />;
  }

  const quietModules = 2;
  const cellSize = size / (matrix.count + quietModules * 2);
  const padding = cellSize * quietModules;

  return (
    <View
      style={[
        styles.matrixWrapper,
        {
          width: size,
          height: size,
          padding,
        },
      ]}
    >
      {matrix.rows.map((row, rIdx) => (
        <View key={rIdx} style={{ flexDirection: "row" }}>
          {row.map((dark, cIdx) => (
            <View
              key={cIdx}
              style={{
                width: cellSize,
                height: cellSize,
                backgroundColor: dark ? "#000000" : "#FFFFFF",
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  matrixWrapper: {
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  fallbackBox: {
    backgroundColor: "#F3F4F6",
    borderRadius: 4,
  },
});
