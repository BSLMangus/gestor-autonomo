import { Capacitor } from "@capacitor/core";
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from "firebase/auth";

export interface FirebaseAuthUserInfo {
  uid: string;
  email: string;
  displayName: string;
}

function readFirebaseConfig() {
  const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || "";
  const authDomain =
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || "";
  const projectId =
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || "";
  const storageBucket =
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() || "";
  const messagingSenderId =
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() || "";
  const appId = (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || "";
  return { apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId };
}

export function isFirebaseAuthConfigured(): boolean {
  const cfg = readFirebaseConfig();
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}

let cachedAuth: Auth | null = null;

function getFirebaseAppInstance(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  const cfg = readFirebaseConfig();
  return initializeApp(cfg);
}

export function getFirebaseAuthInstance(): Auth | null {
  if (!isFirebaseAuthConfigured()) return null;
  if (cachedAuth) return cachedAuth;

  const app = getFirebaseAppInstance();
  try {
    cachedAuth = initializeAuth(app, {
      persistence: Capacitor.isNativePlatform()
        ? indexedDBLocalPersistence
        : browserLocalPersistence,
    });
  } catch {
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === "object" && "code" in err && typeof err.code === "string") {
    return err.code;
  }
  return "";
}

export function isFirebaseNetworkError(err: unknown): boolean {
  const code = getFirebaseErrorCode(err);
  return code === "auth/network-request-failed" || code === "auth/timeout";
}

export function mapFirebaseAuthErrorMessage(err: unknown): string {
  const code = getFirebaseErrorCode(err);
  switch (code) {
    case "auth/email-already-in-use":
      return "Ya existe una cuenta registrada con ese correo.";
    case "auth/invalid-email":
      return "Introduce un correo electrónico válido.";
    case "auth/weak-password":
      return "La contraseña debe tener al menos 6 caracteres.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Correo o contraseña incorrectos.";
    case "auth/too-many-requests":
      return "Demasiados intentos seguidos. Espera unos minutos e inténtalo de nuevo.";
    case "auth/network-request-failed":
      return "Sin conexión a internet. Conéctate para iniciar sesión por primera vez o crear tu cuenta.";
    case "auth/operation-not-allowed":
      return "El inicio de sesión con correo y contraseña no está habilitado en Firebase Console.";
    case "auth/requires-recent-login":
      return "REAUTH_REQUIRED: Por seguridad, introduce tu contraseña actual para confirmar la eliminación.";
    default:
      return err instanceof Error ? err.message : "Error de autenticación.";
  }
}

function toUserInfo(user: User, fallbackName?: string): FirebaseAuthUserInfo {
  const email = (user.email ?? "").trim().toLowerCase();
  const displayName = (user.displayName ?? fallbackName ?? email.split("@")[0] ?? "Autónomo").trim();
  return {
    uid: user.uid,
    email,
    displayName,
  };
}

class FirebaseAuthServiceError extends Error {
  constructor(
    message: string,
    public readonly code: string
  ) {
    super(message);
    this.name = "FirebaseAuthServiceError";
  }
}

function toServiceError(err: unknown): FirebaseAuthServiceError {
  return new FirebaseAuthServiceError(
    mapFirebaseAuthErrorMessage(err),
    getFirebaseErrorCode(err)
  );
}

export async function registerWithFirebase(input: {
  displayName: string;
  email: string;
  password: string;
}): Promise<FirebaseAuthUserInfo> {
  const auth = getFirebaseAuthInstance();
  if (!auth) {
    throw new Error("Firebase Authentication no está configurado.");
  }
  try {
    const cred = await createUserWithEmailAndPassword(
      auth,
      input.email.trim().toLowerCase(),
      input.password
    );
    const trimmedName = input.displayName.trim();
    if (trimmedName) {
      await updateProfile(cred.user, { displayName: trimmedName }).catch(() => undefined);
    }
    return toUserInfo(cred.user, trimmedName);
  } catch (err) {
    throw toServiceError(err);
  }
}

export async function loginWithFirebase(input: {
  email: string;
  password: string;
}): Promise<FirebaseAuthUserInfo> {
  const auth = getFirebaseAuthInstance();
  if (!auth) {
    throw new Error("Firebase Authentication no está configurado.");
  }
  try {
    const cred = await signInWithEmailAndPassword(
      auth,
      input.email.trim().toLowerCase(),
      input.password
    );
    return toUserInfo(cred.user);
  } catch (err) {
    throw toServiceError(err);
  }
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuthInstance();
  if (!auth) {
    throw new Error("Firebase Authentication no está configurado.");
  }
  try {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  } catch (err) {
    throw toServiceError(err);
  }
}

export async function logoutFirebase(): Promise<void> {
  const auth = getFirebaseAuthInstance();
  if (!auth) return;
  await signOut(auth).catch(() => undefined);
}

export async function deleteFirebaseAccount(passwordForReauth?: string): Promise<void> {
  const auth = getFirebaseAuthInstance();
  if (!auth || !auth.currentUser) return;

  const user = auth.currentUser;
  try {
    await deleteUser(user);
  } catch (err) {
    const code = getFirebaseErrorCode(err);
    if (code === "auth/requires-recent-login") {
      if (!passwordForReauth || !user.email) {
        throw new FirebaseAuthServiceError(
          "REAUTH_REQUIRED: Por seguridad, introduce tu contraseña actual para confirmar la eliminación de la cuenta.",
          code
        );
      }
      try {
        const credential = EmailAuthProvider.credential(user.email, passwordForReauth);
        await reauthenticateWithCredential(user, credential);
        await deleteUser(user);
        return;
      } catch (reauthErr) {
        throw toServiceError(reauthErr);
      }
    }
    throw toServiceError(err);
  }
}
