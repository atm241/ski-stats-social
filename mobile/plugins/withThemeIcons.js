const { IOSConfig, withDangerousMod, withXcodeProject } = require("expo/config-plugins");
const fs = require("fs");
const path = require("path");

/**
 * Adds alternate iPhone icons, which src/lib/appIcon.ts switches between.
 * @param {Record<string, string>} icons icon name → 1024 px PNG without transparency
 */
module.exports = function withThemeIcons(config, icons) {
  config = withDangerousMod(config, [
    "ios",
    (config) => {
      const { projectRoot, platformProjectRoot } = config.modRequest;
      const catalog = path.join(platformProjectRoot, IOSConfig.XcodeUtils.getProjectName(projectRoot), "Images.xcassets");
      for (const [name, file] of Object.entries(icons)) {
        const dir = path.join(catalog, `${name}.appiconset`);
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(path.join(projectRoot, file), path.join(dir, "icon.png"));
        const images = [{ filename: "icon.png", idiom: "universal", platform: "ios", size: "1024x1024" }];
        fs.writeFileSync(path.join(dir, "Contents.json"), JSON.stringify({ images, info: { author: "expo", version: 1 } }, null, 2));
      }
      return config;
    },
  ]);
  return withXcodeProject(config, (config) => {
    config.modResults.updateBuildProperty("ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES", `"${Object.keys(icons).join(" ")}"`);
    return config;
  });
};
