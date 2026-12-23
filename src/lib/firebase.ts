import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function initFirestoreDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        { experimentalForceLongPolling: true },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = initFirestoreDb();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirestoreUserMessage(err: unknown): { message: string; isOffline: boolean } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unable to load workspace.');
  let innerError = raw;
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      innerError = parsed.error.trim();
    }
  } catch {
    // Plain error message
  }

  if (/client is offline|could not reach cloud firestore|unavailable|network/i.test(innerError)) {
    return {
      isOffline: true,
      message:
        'Could not reach Cloud Firestore backend right now (client is offline). Check your internet, VPN, or browser privacy/firewall settings and click Retry Connection.',
    };
  }
  if (/permission-denied|missing or insufficient permissions/i.test(innerError)) {
    return {
      isOffline: false,
      message:
        'Firestore access was denied for your signed-in account. Verify that your Google account email is verified and click Retry Connection.',
    };
  }
  return { isOffline: false, message: innerError };
}

export async function wakeFirestoreNetwork(): Promise<void> {
  try {
    await enableNetwork(db);
  } catch {
    // Ignore transient network re-enable failures
  }
}

export async function testConnection(): Promise<boolean> {
  const probe = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };
  try {
    await probe();
    return true;
  } catch (error) {
    if (error instanceof Error && /the client is offline|unavailable/i.test(error.message)) {
      await wakeFirestoreNetwork();
      await new Promise((r) => setTimeout(r, 600));
      try {
        await probe();
        return true;
      } catch (retryError) {
        if (retryError instanceof Error && retryError.message.includes('the client is offline')) {
          console.error('Please check your Firebase configuration.');
          return false;
        }
        return true;
      }
    }
    // Permission denied on non-existent test doc still proves Firestore connectivity
    return true;
  }
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}
