import { type Href, router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect } from "react";
import { Alert } from "react-native";
import { Loading } from "@/components/ui";
import { useAuth } from "@/lib/auth";

const YOU: Href = "/you";

/** Deep link target: gapr://auth?token=pp_… (the end of the emailed sign-in link). A new account has &new=1 and picks a name first. */
export default function AuthCallback() {
  const { token, new: isNew } = useLocalSearchParams<{ token?: string; new?: string }>();
  const { signIn } = useAuth();
  const navigation = useNavigation();
  useEffect(() => {
    let live = true;
    void (async () => {
      if (token?.startsWith("pp_")) {
        await signIn(token).catch((e) => {
          console.warn("Couldn't save the sign-in", e);
          Alert.alert("Couldn't sign you in", "This phone couldn't save your sign-in. Update Gapr, then ask for a new link.");
        });
      }
      if (!live) return;
      if (isNew === "1") {
        router.dismissTo(YOU);
        router.push({ pathname: "/names", params: { welcome: "1" } });
        return;
      }
      // Back to whatever asked them to sign in; from a cold start there's nothing behind this screen.
      const routes = navigation.getState()?.routes ?? [];
      if (routes.length > 2 && routes[routes.length - 2].name === "sign-in") router.dismiss(2);
      else router.dismissTo(YOU);
    })();
    return () => {
      live = false;
    };
  }, [token, isNew, signIn, navigation]);
  return <Loading />;
}
