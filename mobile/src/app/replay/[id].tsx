import { useLocalSearchParams } from "expo-router";
import { Web3DView } from "@/components/Web3DView";
import { API_URL } from "@/lib/api";

/** Interactive Three.js 3D Day Replay inside mobile (iOS/Android WebView & Expo Web). */
export default function ReplayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Web3DView url={`${API_URL}/days/${id}/replay?embed=1`} title="Gapr 3D Replay" />;
}
