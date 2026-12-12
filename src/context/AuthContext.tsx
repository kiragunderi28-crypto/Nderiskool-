import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  isFirestoreOfflineOrUnavailableError,
  testFirestoreConnection,
} from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  googleAccessToken: string | null;
  needsAuth: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<string | null>;
  signOutUser: () => Promise<void>;
  clearGoogleAccessToken: () => void;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  // In-memory only: never persisted to localStorage or sessionStorage
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const isSigningInRef = useRef(false);

  const syncUserProfile = useCallback(async (firebaseUser: User) => {
    // Sync server user record
    try {
      const idToken = await firebaseUser.getIdToken();
      if (idToken) {
        await fetch('/api/auth/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
        });
      }
    } catch {
      // Non-blocking backend sync
    }

    // Sync Firestore user profile matching firebase-blueprint.json & firestore.rules
    if (!firebaseUser.emailVerified || !firebaseUser.email) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }

    const userPath = `users/${firebaseUser.uid}`;
    const userRef = doc(db, 'users', firebaseUser.uid);
    const sanitizedEmail = firebaseUser.email.trim().slice(0, 320);
    const sanitizedDisplayName = (firebaseUser.displayName || '').trim().slice(0, 120);

    const writeProfile = async () => {
      const existingSnap = await getDoc(userRef);
      if (!existingSnap.exists()) {
        await setDoc(userRef, {
          uid: firebaseUser.uid,
          email: sanitizedEmail,
          ...(sanitizedDisplayName ? { displayName: sanitizedDisplayName } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userRef, {
          email: sanitizedEmail,
          ...(sanitizedDisplayName ? { displayName: sanitizedDisplayName } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    };

    try {
      await writeProfile();
    } catch (error) {
      if (isFirestoreOfflineOrUnavailableError(error)) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        try {
          await writeProfile();
          return;
        } catch (retryError) {
          if (isFirestoreOfflineOrUnavailableError(retryError)) {
            return;
          }
          handleFirestoreError(retryError, OperationType.WRITE, userPath);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }, []);

  useEffect(() => {
    void testFirestoreConnection();

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setLoading(false);
      if (!nextUser) {
        setGoogleAccessToken(null);
      } else if (!isSigningInRef.current) {
        void syncUserProfile(nextUser).catch(() => {});
      }
    });
    return () => unsubscribe();
  }, [syncUserProfile]);

  const signInWithGoogle = useCallback(async (): Promise<string | null> => {
    setAuthError(null);
    isSigningInRef.current = true;
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const accessToken = credential?.accessToken || null;
      setGoogleAccessToken(accessToken);

      if (result.user) {
        await syncUserProfile(result.user).catch(() => {});
      }
      return accessToken;
    } catch (err: any) {
      setAuthError(err?.message || 'Google sign-in was cancelled or blocked.');
      return null;
    } finally {
      isSigningInRef.current = false;
    }
  }, [syncUserProfile]);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
      setGoogleAccessToken(null);
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to sign out.');
    }
  }, []);

  const clearGoogleAccessToken = useCallback(() => {
    setGoogleAccessToken(null);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        googleAccessToken,
        needsAuth: !user || !googleAccessToken,
        authError,
        signInWithGoogle,
        signOutUser,
        clearGoogleAccessToken,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
};
