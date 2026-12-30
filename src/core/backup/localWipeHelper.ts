import { clearCachedSubscriptionStatus, type StorageLike } from "../billing/billingCache";
import type { LocalFileBridge } from "../contracts/types";
import { OFFLINE_VOICE_NOTES_STORAGE_KEY } from "../../features/voice/offlineVoiceQueue";

export const LOCAL_WIPE_DIRECTORIES = [
  "documentos",
  "pdfs",
  "tickets",
  "sitelogs",
  "actas",
  "voice_notes",
  "share_cache",
] as const;

function safeGetLocalStorage(): Pick<Storage, "removeItem"> | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export async function wipeAllLocalDeviceFilesAndState(
  fileBridge: LocalFileBridge,
  options?: {
    appUserId?: string | null;
    storage?: Pick<Storage, "removeItem">;
  }
): Promise<void> {
  for (const dir of LOCAL_WIPE_DIRECTORIES) {
    await fileBridge.deleteDocumentDirectory(dir).catch(() => undefined);
  }
  await fileBridge.sweepOrphanTempFiles(new Set(), 0).catch(() => undefined);

  const targetStorage = options?.storage ?? safeGetLocalStorage();
  try {
    targetStorage?.removeItem(OFFLINE_VOICE_NOTES_STORAGE_KEY);
  } catch {
    // Ignorar errores de acceso a almacenamiento
  }

  if (options?.appUserId) {
    clearCachedSubscriptionStatus(
      options.appUserId,
      targetStorage as StorageLike | undefined
    );
  }
}
