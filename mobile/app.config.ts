import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * app.json plus HealthKit. Store builds (APP_VARIANT=production, set in eas.json) only read from
 * Health; development builds may also write, for the "add a test ski day" button. The store build
 * still needs the write description: the HealthKit library contains write calls, and App Store
 * Connect rejects an upload that has them without it. iOS never shows it unless we ask to write.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const production = process.env.APP_VARIANT === "production";
  return {
    ...config,
    name: config.name ?? "Gapr",
    slug: config.slug ?? "gapr",
    // TestFlight needs a new number for every upload; CI passes one in
    ios: { ...config.ios, buildNumber: process.env.IOS_BUILD_NUMBER ?? config.ios?.buildNumber },
    plugins: [
      ...(config.plugins ?? []),
      [
        "@kingstinct/react-native-healthkit",
        {
          NSHealthShareUsageDescription: "Gapr reads your skiing and snowboarding workouts and their GPS routes to log your days, vertical and top speed. Nothing else from Health is read.",
          NSHealthUpdateUsageDescription: production ? "Gapr on Apple Watch saves the ski days you record there to Health. The iPhone app doesn't save anything." : "Development builds can add a test ski workout to Health.",
          background: true,
        },
      ],
    ],
  };
};
