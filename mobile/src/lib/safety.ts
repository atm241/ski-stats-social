import { ActionSheetIOS, Alert, Linking, Platform } from "react-native";
import { REPORT_REASON_LABEL, REPORT_REASONS, REPORT_TARGET_LABEL, type ReportReason, type ReportTargetType } from "@shared/safetyShared";
import { api, API_URL } from "./api";

/** Reporting and blocking from the app: the same choices as the website, in native sheets. */

const failed = (title: string) => (e: unknown) => Alert.alert(title, e instanceof Error ? e.message : String(e));

/** Asks why, then sends the report. */
export function reportContent(token: string | null, targetType: ReportTargetType, targetId: string) {
  const send = (reason: ReportReason) =>
    api("/api/safety/report", { method: "POST", token, body: JSON.stringify({ targetType, targetId, reason }) })
      .then(() => Alert.alert("Thanks for telling us", "We'll review it. They aren't told who reported them."))
      .catch(failed("Couldn't send the report"));
  const title = `Report this ${REPORT_TARGET_LABEL[targetType]}`;
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options: [...REPORT_REASONS.map((r) => REPORT_REASON_LABEL[r]), "Cancel"], cancelButtonIndex: REPORT_REASONS.length },
      (i) => void (REPORT_REASONS[i] && send(REPORT_REASONS[i])),
    );
    return;
  }
  // Android alerts hold three buttons at most
  Alert.alert(title, "Why are you reporting it?", [
    { text: "Cancel", style: "cancel" },
    { text: "Spam or fake", onPress: () => void send("spam") },
    { text: "Abusive or offensive", onPress: () => void send("inappropriate") },
  ]);
}

/** Confirms, blocks, then calls `onBlocked`. */
export function blockPerson(token: string | null, username: string, onBlocked: () => void) {
  const block = () => api("/api/safety/block", { method: "POST", token, body: JSON.stringify({ username }) }).then(onBlocked).catch(failed("Couldn't block them"));
  Alert.alert(`Block @${username}?`, "You won't see each other's profile, days, comments or location, and you'll stop following each other. They aren't told. You can undo it on the You tab.", [
    { text: "Cancel", style: "cancel" },
    { text: "Block", style: "destructive", onPress: () => void block() },
  ]);
}

/** Opens one of the website's legal or help pages. */
export const openPage = (path: "/privacy" | "/terms" | "/guidelines" | "/support") => void Linking.openURL(`${API_URL}${path}`);
