import { type Href, router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect } from "react";
import { Loading } from "@/components/ui";
import { useAuth } from "@/lib/auth";

const YOU: Href = "/you";

/** Deep link target: gapr://auth?token=pp_… (the end of the emailed sign-in link). */
export default function AuthCallback() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { signIn } = useAuth();
  const navigation = useNavigation();
  useEffect(() => {
    let live = true;
    void (async () => {
      if (token?.startsWith("pp_")) await signIn(token).catch(() => {});
      if (!live) return;
      // Back to whatever asked them to sign in; from a cold start there's nothing behind this screen.
      const routes = navigation.getState()?.routes ?? [];
      if (routes.length > 2 && routes[routes.length - 2].name === "sign-in") router.dismiss(2);
      else router.dismissTo(YOU);
    })();
    return () => {
      live = false;
    };
  }, [token, signIn, navigation]);
  return <Loading />;
}
