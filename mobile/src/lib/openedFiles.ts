import { File } from "expo-file-system";
import type { ImportFile } from "@shared/import/importFiles";

/**
 * Ski files sent to Gapr from another app's share sheet ("Export As" in Slopes, or a GPX in Mail). iOS
 * copies the file into the app and opens Gapr with its address; app/+native-intent.tsx hands it over
 * here and the "Past days" screen imports it.
 */
let waiting: string[] = [];

export function fileOpened(uri: string) {
  if (!waiting.includes(uri)) waiting.push(uri);
}

export function takeOpenedFiles(): ImportFile[] {
  const uris = waiting;
  waiting = [];
  return uris.flatMap((uri) => {
    const file = new File(uri);
    if (!file.exists) return []; // imported already
    const read = async () => {
      const bytes = await file.bytes();
      file.delete(); // iOS made this copy for us and never clears it
      return bytes;
    };
    return [{ name: file.name, size: file.size ?? undefined, read }];
  });
}
