import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { ActionSheetIOS, Alert, Platform } from "react-native";

/** Choosing photos for a ski day and getting them ready to send. */

const MAX_PX = 1400;

type Source = "library" | "camera";

/** Asks library or camera, then calls `onSource`. */
export function askPhotoSource(onSource: (source: Source) => void) {
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions({ options: ["Choose from Library", "Take Photo", "Cancel"], cancelButtonIndex: 2 }, (i) => {
      if (i === 0) onSource("library");
      else if (i === 1) onSource("camera");
    });
    return;
  }
  if (Platform.OS === "web") return onSource("library"); // no alerts in a browser
  Alert.alert("Add photos", undefined, [
    { text: "Choose from Library", onPress: () => onSource("library") },
    { text: "Take Photo", onPress: () => onSource("camera") },
    { text: "Cancel", style: "cancel" },
  ]);
}

/** Up to `limit` photos; none if the person cancels. The library needs no permission: iOS only hands over what's picked. */
export async function pickPhotos(source: Source, limit: number): Promise<ImagePicker.ImagePickerAsset[]> {
  if (source === "camera") {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) {
      Alert.alert("Camera access needed", "Allow camera access for Gapr in the Settings app to take a photo.");
      return [];
    }
    return (await ImagePicker.launchCameraAsync({ mediaTypes: ["images"] })).assets ?? [];
  }
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: limit, orderedSelection: true });
  return (picked.assets ?? []).slice(0, limit);
}

/** Shrinks a photo and saves it as a new JPEG, which leaves its location and camera details behind. Returns the file. */
export async function prepareDayPhoto({ uri, width, height }: ImagePicker.ImagePickerAsset): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > MAX_PX) context.resize(width >= height ? { width: MAX_PX } : { height: MAX_PX });
  const image = await context.renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.82 })).uri;
}
