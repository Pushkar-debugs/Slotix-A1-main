import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onIdTokenChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  ApiError,
  apiRequest,
  clearApiCache,
  getRolePreviewHeader,
  setAuthSessionHandlers,
  setAuthTokenProvider,
  setRolePreviewHeader,
} from '../services/api';
import { AppRole, AssignedLocationSummary, AuthMeResponse, UserProfile } from '../types/slotix';

/** The account types offered on the sign-in page. */
export type AccountType = 'customer' | 'manager' | 'admin' | 'super_admin';

export interface RegisterInput {
  fullName: string;
  /** Optional handle mirrored to Supabase; falls back to the email local part. */
  username?: string;
  email: string;
  password: string;
  phone?: string;
  accountType?: AccountType;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  effectiveRole: AppRole;
  assignedLocations: AssignedLocationSummary[];
  loading: boolean;
  authError: string | null;
  /** Increments after each explicit sign-in so the app can play the welcome transition. */
  signInEpoch: number;
  /** True when the server accepts email + password sign-in without Firebase. */
  localAuthEnabled: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (
    email: string,
    password: string,
    /** Only the dedicated owner screen passes this to enforce its own gate. */
    expectedRole?: AccountType
  ) => Promise<void>;
  registerWithEmail: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<boolean>;
  switchAdminRolePreview: (role: AppRole) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Local password sessions live here so a reload keeps the user signed in. */
const LOCAL_SESSION_STORAGE_KEY = 'slotix.localSessionToken';

function readStoredLocalSessionToken(): string | null {
  try {
    return window.localStorage.getItem(LOCAL_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Firebase auth failure carrying its machine-readable code to the UI. */
export type AuthFlowError = Error & { firebaseCode?: string };

function toAuthFlowError(err: unknown): AuthFlowError {
  const error = new Error(formatFirebaseAuthError(err)) as AuthFlowError;
  const code = (err as { code?: string })?.code;
  if (typeof code === 'string' && code) error.firebaseCode = code;
  return error;
}


function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email address or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/operation-not-allowed':
      return 'Email & password sign-in is switched off for this Firebase project. Use Continue with Google below, or enable the Email/Password provider under Firebase Console → Authentication → Sign-in method.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for sign-in in this Firebase project. Add localhost under Firebase Console → Authentication → Settings → Authorized domains (ports are ignored), then try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by the browser. Allow popups for this site and try again.';
    case 'auth/cancelled-popup-request':
      return 'A sign-in popup is already open. Finish it, then try again.';
    case 'auth/network-request-failed':
      return 'Could not reach Firebase. Check your internet connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a minute and try again.';
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid':
      return 'The Firebase API key in firebase-applet-config.json was rejected. Check the project configuration.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [effectiveRole, setEffectiveRole] = useState<AppRole>('normal_user');
  const [assignedLocations, setAssignedLocations] = useState<AssignedLocationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signInEpoch, setSignInEpoch] = useState(0);
  const [localAuthEnabled, setLocalAuthEnabled] = useState(false);
  const currentUserRef = useRef<User | null>(null);
  const localTokenRef = useRef<string | null>(readStoredLocalSessionToken());

  const setLocalSessionToken = useCallback((token: string | null) => {
    localTokenRef.current = token;
    clearApiCache();
    try {
      if (token) window.localStorage.setItem(LOCAL_SESSION_STORAGE_KEY, token);
      else window.localStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
    } catch {
      // Storage unavailable (private mode); the in-memory token still works.
    }
  }, []);

  const clearAuthorizedState = useCallback(() => {
    setRolePreviewHeader(null);
    setLocalSessionToken(null);
    setProfile(null);
    setEffectiveRole('normal_user');
    setAssignedLocations([]);
    clearApiCache();
    try {
      // Never carry one user's selected facility into another user's session.
      window.localStorage.removeItem('slotix.active-facility');
    } catch {
      // Storage unavailable (private mode).
    }
  }, [setLocalSessionToken]);

  const applyMe = useCallback((data: AuthMeResponse) => {
    setProfile(data.profile);
    setEffectiveRole(data.effectiveRole);
    setAssignedLocations(data.assignedLocations);
    // Default to the account's own assigned facility. A stored facility is kept
    // only when it is still inside this account's scope.
    const firstAssigned = data.assignedLocations[0];
    const assignedIds = new Set(data.assignedLocations.map((loc) => loc.locationId));
    try {
      const storedRaw = window.localStorage.getItem('slotix.active-facility');
      const stored = storedRaw ? Number(storedRaw) : null;
      if (stored && assignedIds.has(stored)) {
        // Keep the manager's last facility choice when it is still assigned.
      } else if (firstAssigned) {
        window.localStorage.setItem('slotix.active-facility', String(firstAssigned.locationId));
      } else {
        window.localStorage.removeItem('slotix.active-facility');
      }
    } catch {
      // Storage unavailable (private mode); the first facility is still selected by default.
    }
    setAuthError(null);
  }, []);

  const fetchServerProfile = useCallback(async (quiet = false): Promise<boolean> => {
    try {
      const data = await apiRequest<AuthMeResponse>('/api/me');
      applyMe(data);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to sync account profile.';
      // A quiet boot check treats "no session yet" as normal, not as an error.
      if (!quiet) setAuthError(message);

      // Clear sensitive role/profile state and sign out on expired/revoked (401) or suspended (403) sessions
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        clearAuthorizedState();
        if (currentUserRef.current) {
          void signOut(auth).catch(() => undefined);
        }
      }
      return false;
    }
  }, [applyMe, clearAuthorizedState]);

  useEffect(() => {
    setAuthTokenProvider(async () => {
      const user = currentUserRef.current;
      if (user) return user.getIdToken();
      return localTokenRef.current;
    });

    setAuthSessionHandlers({
      forceRefreshToken: async () => {
        const user = currentUserRef.current;
        if (user) return user.getIdToken(true);
        // Local tokens are not refreshable; requireAuth re-validates them.
        return localTokenRef.current;
      },
      onSessionExpired: (message: string) => {
        clearAuthorizedState();
        setAuthError(message || 'Your session has expired. Please sign in again.');
        if (currentUserRef.current) {
          void signOut(auth).catch(() => undefined);
        }
      },
    });

    const unsubscribe = onIdTokenChanged(auth, async (user) => {
      currentUserRef.current = user;
      setFirebaseUser(user);

      if (!user) {
        // A password session has no Firebase user. Re-check it from the stored
        // token or the HttpOnly cookie so a reload stays signed in.
        setLoading(true);
        const ok = await fetchServerProfile(true);
        setLoading(false);
        if (!ok) clearAuthorizedState();
        return;
      }

      setLoading(true);
      await fetchServerProfile();
      setLoading(false);
    });

    return () => {
      unsubscribe();
      setAuthTokenProvider(null);
      setAuthSessionHandlers({ forceRefreshToken: null, onSessionExpired: null });
    };
  }, [fetchServerProfile, clearAuthorizedState, setLocalSessionToken]);

  // Ask the server whether password sign-in is available (it is opt-in).
  useEffect(() => {
    void apiRequest<{ enabled?: boolean }>('/api/auth/local/status', { auth: false })
      .then((result) => setLocalAuthEnabled(Boolean(result?.enabled)))
      .catch(() => setLocalAuthEnabled(false));
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      setSignInEpoch((n) => n + 1);
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
      throw toAuthFlowError(err);
    }
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string, expectedRole?: AccountType) => {
      setAuthError(null);
      const normalizedEmail = email.trim().toLowerCase();
      try {
        // Email + password always goes to our own backend, never Firebase, so it
        // works even when the Firebase Email/Password provider is off.
        const result = await apiRequest<AuthMeResponse & { token: string }>('/api/auth/login', {
          method: 'POST',
          auth: false,
          body: { email: normalizedEmail, password },
        });
        setLocalSessionToken(result.token);
        applyMe(result);
        if (expectedRole === 'super_admin' && result.profile.role !== 'super_admin') {
          clearAuthorizedState();
          await apiRequest('/api/auth/logout', { method: 'POST', auth: false }).catch(
            () => undefined
          );
          const err = new Error(
            'Access denied. This account is not a Super Admin / Platform Owner account.'
          );
          setAuthError(err.message);
          throw err;
        }
        setSignInEpoch((n) => n + 1);
      } catch (err) {
        setAuthError(formatFirebaseAuthError(err));
        throw toAuthFlowError(err);
      }
    },
    [applyMe, clearAuthorizedState, setLocalSessionToken]
  );

  const registerWithEmail = useCallback(
    async (input: RegisterInput) => {
      setAuthError(null);
      try {
        // Accounts and password hashes live in PostgreSQL, so registration does
        // not depend on Firebase Email/Password being enabled.
        const result = await apiRequest<AuthMeResponse & { token: string }>('/api/auth/register', {
          method: 'POST',
          auth: false,
          body: {
            fullName: input.fullName.trim(),
            username: input.username?.trim() || '',
            email: input.email.trim().toLowerCase(),
            password: input.password,
            phone: input.phone?.trim() || '',
            accountType: input.accountType,
          },
        });
        setLocalSessionToken(result.token);
        applyMe(result);
        setSignInEpoch((n) => n + 1);
      } catch (err) {
        setAuthError(formatFirebaseAuthError(err));
        throw toAuthFlowError(err);
      }
    },
    [fetchServerProfile, setLocalSessionToken]
  );

  const logout = useCallback(async () => {
    setAuthError(null);
    clearAuthorizedState();
    // Clear the HttpOnly session cookie on the server too.
    await apiRequest('/api/auth/logout', { method: 'POST', auth: false }).catch(() => undefined);
    await signOut(auth);
  }, [clearAuthorizedState]);

  const switchAdminRolePreview = useCallback(
    async (role: AppRole): Promise<boolean> => {
      // Frontend role check is purely UX; backend middleware re-verifies DB admin role on every request
      if (profile?.role !== 'admin') return false;
      const previousPreview = getRolePreviewHeader();
      setRolePreviewHeader(role);
      const ok = await fetchServerProfile();
      if (!ok) {
        setRolePreviewHeader(previousPreview);
      }
      return ok;
    },
    [profile?.role, fetchServerProfile]
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        effectiveRole,
        assignedLocations,
        loading,
        authError,
        signInEpoch,
        localAuthEnabled,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        logout,
        refreshProfile: fetchServerProfile,
        switchAdminRolePreview,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
