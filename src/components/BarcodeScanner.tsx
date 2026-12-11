/**
 * Full-screen camera that reads bundle barcodes (PDF417 labels, plus the common 1D/QR kinds)
 * and hands each new code to `onScan`. It stays open for scanning bundle after bundle.
 */
import React, { useEffect, useRef, useState } from "react";
import { Linking, Modal, Pressable, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Flashlight, FlashlightOff, X } from "lucide-react-native";
import { Button } from "./Button";
import { Txt } from "./Txt";

interface Props {
  visible: boolean;
  title?: string;
  onClose: () => void;
  /** Called once per distinct code (the same label held in view isn't re-read for a few seconds). */
  onScan: (data: string) => void;
  /** Shown above the Done button, e.g. details of the last scanned bundle. */
  children?: React.ReactNode;
}

const REPEAT_MS = 2500;

export function BarcodeScanner({ visible, title = "Scan bundle barcode", onClose, onScan, children }: Props) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const last = useRef<{ data: string; at: number }>({ data: "", at: 0 });

  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) requestPermission();
    if (!visible) {
      setTorch(false);
      last.current = { data: "", at: 0 };
    }
  }, [visible, permission, requestPermission]);

  const handle = ({ data }: BarcodeScanningResult) => {
    const now = Date.now();
    if (!data || (data === last.current.data && now - last.current.at < REPEAT_MS)) return;
    last.current = { data, at: now };
    onScan(data);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ["pdf417", "qr", "code128", "code39", "ean13", "datamatrix"] }}
            onBarcodeScanned={visible ? handle : undefined}
          />
        ) : (
          <View style={styles.center}>
            <Txt size={16} weight="bold" color="#fff" style={{ textAlign: "center" }}>
              Camera access needed
            </Txt>
            <Txt size={13.5} color="#ccc" style={{ textAlign: "center", marginTop: 6, marginBottom: 18 }}>
              Allow the camera to scan the barcodes on the bundles.
            </Txt>
            {permission && !permission.canAskAgain ? (
              <Button title="Open settings" onPress={() => Linking.openSettings()} />
            ) : (
              <Button title="Allow camera" onPress={requestPermission} />
            )}
          </View>
        )}

        {permission?.granted && (
          <View pointerEvents="none" style={styles.frameWrap}>
            <View style={styles.frame} />
            <Txt size={13} color="#fff" style={styles.hint}>
              Hold the label inside the frame
            </Txt>
          </View>
        )}

        <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
          <Pressable onPress={onClose} hitSlop={10} style={styles.round} accessibilityLabel="Close scanner">
            <X size={20} color="#fff" />
          </Pressable>
          <Txt size={16} weight="bold" color="#fff">
            {title}
          </Txt>
          {permission?.granted ? (
            <Pressable onPress={() => setTorch((v) => !v)} hitSlop={10} style={styles.round} accessibilityLabel={torch ? "Turn torch off" : "Turn torch on"}>
              {torch ? <FlashlightOff size={19} color="#fff" /> : <Flashlight size={19} color="#fff" />}
            </Pressable>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>

        <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
          {children}
          <Button title="Done" variant="secondary" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  center: { flex: 1, justifyContent: "center", paddingHorizontal: 32 },
  frameWrap: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  frame: { width: "82%", aspectRatio: 2.2, borderWidth: 2.5, borderColor: "#fff", borderRadius: 14 },
  hint: { marginTop: 14, textShadowColor: "#000", textShadowRadius: 4 },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  round: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  bottom: { position: "absolute", left: 20, right: 20, bottom: 0, gap: 12 },
});
