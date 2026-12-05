import { Stack, useLocalSearchParams } from "expo-router";
import { Web3DView } from "@/components/Web3DView";
import { API_URL } from "@/lib/api";

/** Full-screen interactive 3D surface inside mobile (3D Mountains, Global Atlas, Tour Planner, 3D Fit). */
export default function Web3DScreen() {
  const { path, title } = useLocalSearchParams<{ path?: string; title?: string }>();
  const safePath = typeof path === "string" && path.startsWith("/") ? path : "/mountains";
  return (
    <>
      <Stack.Screen options={{ title: title || "3D Map" }} />
      <Web3DView url={`${API_URL}${safePath}`} title={title || "Gapr 3D"} />
    </>
  );
}
