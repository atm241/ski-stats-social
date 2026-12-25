import { router } from "expo-router";

/** Opens a mountain's page. */
export const openMountain = (slug: string, title = "Mountain") => router.push({ pathname: "/web3d", params: { path: `/mountains/${slug}`, title } });

/** Opens a mountain's page at its forecast. */
export const openForecast = (slug: string, title = "Forecast") => router.push({ pathname: "/web3d", params: { path: `/mountains/${slug}#forecast`, title } });
