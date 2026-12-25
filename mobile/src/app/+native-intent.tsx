import { fileOpened } from "@/lib/openedFiles";

/** Links that open the app go to their screen; a file shared with Gapr goes to "Past days". */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (!path.startsWith("file://")) return path;
  fileOpened(path);
  return `/import?opened=${Date.now()}`;
}
