import { cert, deleteApp, getApps, initializeApp, applicationDefault, type ServiceAccount } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getEnv } from "../config.js";

let ready = false;

function assertFirestoreConfig(): void {
  const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const hasCredentials = Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS,
  );
  if (!hasEmulator && !hasCredentials) {
    throw new Error("Set FIRESTORE_EMULATOR_HOST or Firebase credentials");
  }
}

export function firestore(): Firestore {
  if (ready) {
    return getFirestore();
  }

  assertFirestoreConfig();
  const { firebaseProjectId } = getEnv();
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    process.env.GCLOUD_PROJECT ??= firebaseProjectId;
  }

  if (getApps().length === 0) {
    const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (serviceAccountJson) {
      let parsed: ServiceAccount;
      try {
        parsed = JSON.parse(serviceAccountJson) as ServiceAccount;
      } catch {
        throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON");
      }
      initializeApp({ credential: cert(parsed), projectId: firebaseProjectId });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      initializeApp({ credential: applicationDefault(), projectId: firebaseProjectId });
    } else {
      initializeApp({ projectId: firebaseProjectId });
    }
  }

  ready = true;
  return getFirestore();
}

export async function closeFirestore(): Promise<void> {
  if (!ready) {
    return;
  }
  await getFirestore().terminate();
  await Promise.all(getApps().map((app) => deleteApp(app)));
  ready = false;
}
