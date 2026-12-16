import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';

import { auth } from '@/lib/auth/instance';
import { deleteMyAccount, ensureProfile, saveProfile, sendMyVerificationEmail, sendWelcomeEmail, syncEmailVerified, toProfile, type Profile } from '@/lib/auth/profile';
import { revokeAppleIfLinked, signInWithApple, signInWithGoogle, signOutProviders, type ProviderResult } from '@/lib/auth/providers';
import { publishComposer } from '@/lib/composers';
import { useFeatures } from '@/lib/features';
import { useLocale } from '@/context/locale-context';
import { db, firebaseConfigured } from '@/lib/firebase';
import { detachPush } from '@/lib/push';
import { forgetGuest } from '@/lib/welcome-gate';

/** Pages of the account sheet (opened from the header avatar, or when a feature needs an account). */
export type AccountPage =
  | 'settings'
  | 'welcome'
  | 'email'
  | 'verify'
  | 'edit'
  | 'delete'
  | 'composer'
  | 'myHymns'
  | 'becomeComposer'
  | 'hymnEditor'
  | 'hymnalEditor'
  | 'updates';

type AuthState = {
  /** False until Firebase has restored (or ruled out) a saved session. */
  ready: boolean;
  configured: boolean;
  user: User | null;
  profile: Profile | null;
  /**
   * Email/password account whose address isn't confirmed yet. They can browse; saving to the account (likes,
   * playlists, a composer request) asks them to verify first. Google and Apple accounts are always verified.
   */
  needsVerification: boolean;
  /** When this session last sent a verification email (for the resend cooldown), or null. */
  verificationSentAt: number | null;
  sendVerification: () => Promise<void>;
  /** Reloads the account from Firebase. 'signedOut': the email was changed, so the session ended. */
  checkVerified: () => Promise<'verified' | 'pending' | 'signedOut'>;
  /** Sends a link to `email`; once opened, the account's email becomes that address (already verified). */
  changeEmail: (email: string) => Promise<void>;
  /** True if the person may save to their account; otherwise asks them to verify and returns false. */
  requireVerified: () => boolean;
  /** Signed in but hasn't picked a handle yet: show profile setup. */
  needsSetup: boolean;
  /** Has the `composer` auth claim (given by an admin), so can manage their own hymns. */
  isComposer: boolean;
  /** Owner, admin or editor (auth claim `role`): can edit every hymn and hymnal. */
  canEditAll: boolean;
  /** Owner or admin: can also delete hymnals. */
  canManageTeam: boolean;
  /** The role to show: the sign-in claim for team roles (owner, admin, editor, moderator), else composer or listener. */
  displayRole: 'owner' | 'admin' | 'editor' | 'moderator' | 'composer' | 'listener';

  signInApple: () => Promise<ProviderResult>;
  signInGoogle: () => Promise<ProviderResult>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string, name: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  saveProfile: (input: { displayName: string; handle: string; church: string }) => Promise<void>;
  signOut: () => Promise<void>;
  /** Returns false if the person backed out of Apple's confirmation. */
  deleteAccount: () => Promise<boolean>;

  sheetPage: AccountPage | null;
  openAccount: (page?: AccountPage) => void;
  closeAccount: () => void;
  /** The composer shown on the 'composer' page. */
  composerUid: string | null;
  /** `returnTo`: the page Back goes to from the composer's page (none = close the sheet, or Settings for your own). */
  openComposer: (uid: string, returnTo?: AccountPage) => void;
  composerReturn: AccountPage | null;
  editTarget: EditTarget | null;
  openEditor: (target: EditTarget) => void;
};

/** What the editor pages are working on. `returnTo` is the account page Back goes to (none = close the sheet). */
export type EditTarget =
  | { kind: 'hymn'; id?: string; hymnalId?: string; returnTo?: AccountPage }
  | { kind: 'hymnal'; id?: string; returnTo?: AccountPage };

const AuthContext = createContext<AuthState | null>(null);

/** Google and Apple vouch for the address; only email/password accounts need the link. */
export function isEmailVerified(u: User) {
  return u.emailVerified || u.providerData.some((p) => p.providerId !== 'password');
}

/** Firebase errors that mean the saved session is no longer valid (e.g. the email was just changed). */
const SESSION_ENDED = ['auth/user-token-expired', 'auth/user-not-found', 'auth/user-disabled', 'auth/invalid-user-token'];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sheetPage, setSheetPage] = useState<AccountPage | null>(null);
  const [composerUid, setComposerUid] = useState<string | null>(null);
  const [composerReturn, setComposerReturn] = useState<AccountPage | null>(null);
  const [composerClaim, setComposerClaim] = useState(false);
  const [staffRole, setStaffRole] = useState<string | null>(null);
  // "Composers" feature (admin → Features). Off: nobody is treated as a composer and composer pages don't open.
  const { composers: composersOn } = useFeatures();
  const { language, t } = useLocale();
  // `reload()` updates the User in place, so bump this to re-read `emailVerified`.
  const [verifyTick, setVerifyTick] = useState(0);
  const [verificationSentAt, setVerificationSentAt] = useState<number | null>(null);

  const languageRef = useRef(language);
  languageRef.current = language;
  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        setUser(u);
        setReady(true);
        if (!u) return;
        ensureProfile(u)
          .then((created) => {
            // A new Google / Apple account: the welcome email. (Email sign-ups get theirs, with the confirm button,
            // from signUpEmail; the function sends it once per account and only to new ones.)
            if (created && isEmailVerified(u)) sendWelcomeEmail(languageRef.current);
          })
          .catch(() => {}); // Offline: try again next launch.
      }),
    [],
  );

  const uid = user?.uid;
  useEffect(() => {
    setProfile(null);
    if (!uid) return;
    return onSnapshot(
      doc(db, 'users', uid),
      (snap) => setProfile(toProfile(snap.data())),
      () => {},
    );
  }, [uid]);

  // The composer claim lives on the ID token. Refresh it when the profile's role changes (an admin just approved them).
  const role = profile?.role;
  useEffect(() => {
    setComposerClaim(false);
    setStaffRole(null);
    if (!user) return;
    let live = true;
    user
      .getIdTokenResult(true)
      .then((r) => {
        if (!live) return;
        setComposerClaim(r.claims.composer === true);
        setStaffRole(typeof r.claims.role === 'string' ? r.claims.role : null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user, role]);
  // The profile's role is updated by the same function that sets the claim; trust a demotion to listener right away
  // (an old token can still carry the claim until it refreshes).
  const isComposer = composersOn && composerClaim && role !== 'listener';
  const canEditAll = staffRole === 'owner' || staffRole === 'admin' || staffRole === 'editor';
  const canManageTeam = staffRole === 'owner' || staffRole === 'admin';
  // Team roles are set on the sign-in token (setUserRole / set-role script) and may not be mirrored on the profile.
  const displayRole: AuthState['displayRole'] =
    staffRole === 'owner' || staffRole === 'admin' || staffRole === 'editor' || staffRole === 'moderator'
      ? staffRole
      : isComposer
        ? 'composer'
        : 'listener';

  // Composers keep a public copy of their name, handle and photo for their composer page.
  const pub = isComposer && uid && profile?.handle ? { displayName: profile.displayName, handle: profile.handle, photoURL: profile.photoURL ?? user?.photoURL ?? null, church: profile.church ?? '' } : null;
  const pubKey = pub ? JSON.stringify(pub) : '';
  useEffect(() => {
    if (pub && uid) publishComposer(uid, pub).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubKey, uid]);

  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const openEditor = useCallback((target: EditTarget) => {
    setEditTarget(target);
    setSheetPage(target.kind === 'hymn' ? 'hymnEditor' : 'hymnalEditor');
  }, []);

  const openComposer = useCallback(
    (id: string, returnTo?: AccountPage) => {
      if (!composersOn) return;
      setComposerUid(id);
      setComposerReturn(returnTo ?? null);
      setSheetPage('composer');
    },
    [composersOn],
  );

  const openAccount = useCallback((page?: AccountPage) => setSheetPage(page ?? 'settings'), []);
  const closeAccount = useCallback(() => setSheetPage(null), []);

  const needsSetup = Boolean(user && profile && !profile.handle);

  // A signed-in account without a handle finishes profile setup before seeing settings.
  useEffect(() => {
    if (needsSetup) setSheetPage((p) => (p === 'settings' ? 'edit' : p));
  }, [needsSetup]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const emailVerified = useMemo(() => (user ? isEmailVerified(user) : true), [user, verifyTick]);
  const needsVerification = Boolean(user) && !emailVerified;
  useEffect(() => {
    if (!uid) setVerificationSentAt(null); // Signed out.
  }, [uid]);

  const sendVerification = useCallback(async () => {
    const u = auth.currentUser;
    if (!u) throw new Error('Not signed in');
    // Exalto's own email in the app's language; Firebase's built-in one if the function can't be reached.
    if (!(await sendMyVerificationEmail(language))) {
      auth.languageCode = language;
      await sendEmailVerification(u);
    }
    setVerificationSentAt(Date.now());
  }, [language]);

  const signOut = useCallback(async () => {
    // Announcements keep coming to this device, no longer tied to the account (must run while still signed in).
    await detachPush(language).catch(() => {});
    await signOutProviders();
    await firebaseSignOut(auth);
    forgetGuest(); // The welcome page shows again on the next launch.
  }, [language]);

  const checkVerified = useCallback(async (): Promise<'verified' | 'pending' | 'signedOut'> => {
    const u = auth.currentUser;
    if (!u) return 'signedOut';
    try {
      await reload(u);
    } catch (e) {
      if (!SESSION_ENDED.includes((e as { code?: string })?.code ?? '')) throw e;
      await signOut().catch(() => {});
      return 'signedOut';
    }
    setVerifyTick((n) => n + 1);
    if (!isEmailVerified(u)) return 'pending';
    // New ID token so rules see email_verified (tester entries, Studio access), then record it on the profile.
    await u.getIdToken(true).catch(() => {});
    await syncEmailVerified().catch(() => {});
    return 'verified';
  }, [signOut]);

  const changeEmail = useCallback(
    async (email: string) => {
      const u = auth.currentUser;
      if (!u) throw new Error('Not signed in');
      auth.languageCode = language;
      await verifyBeforeUpdateEmail(u, email.trim());
    },
    [language],
  );

  // Opening the link happens in the mail app or browser: check again whenever the app comes back to the front.
  useEffect(() => {
    if (!needsVerification) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') checkVerified().catch(() => {});
    });
    return () => sub.remove();
  }, [needsVerification, checkVerified]);

  // The profile's `emailVerified` is written by Cloud Functions. If it disagrees with Auth (verified on another
  // device, or a profile from before the field existed), ask the function to copy it over, once per state.
  const profileVerified = profile?.emailVerified;
  const syncedFor = useRef('');
  useEffect(() => {
    if (!uid || !profile || profileVerified === emailVerified) return;
    const key = `${uid}:${emailVerified}`;
    if (syncedFor.current === key) return;
    syncedFor.current = key;
    syncEmailVerified().catch(() => {});
  }, [uid, profile, profileVerified, emailVerified]);

  const requireVerified = useCallback(() => {
    if (!needsVerification) return true;
    // The web has no stacked native modals: show the verify page. On phones another sheet may be open, so use an alert.
    if (Platform.OS === 'web') {
      setSheetPage('verify');
      return false;
    }
    const email = auth.currentUser?.email ?? '';
    Alert.alert(t('verify.promptTitle'), t('verify.promptBody', { email }), [
      { text: t('verify.notNow'), style: 'cancel' },
      { text: t('verify.resend'), onPress: () => sendVerification().catch(() => {}) },
    ]);
    return false;
  }, [needsVerification, t, sendVerification]);

  const signUpEmail = useCallback(
    async (email: string, password: string, name: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim() });
        await ensureProfile(cred.user, name.trim()).catch(() => {});
      }
      // The "Check your email" page shows next (AccountSheet). The welcome email carries the confirm button; if it
      // can't be sent, the plain confirm email, then Firebase's own. If all fail the page offers "Send link".
      let sent = await sendWelcomeEmail(language);
      if (!sent) sent = await sendMyVerificationEmail(language).catch(() => false);
      if (!sent) {
        auth.languageCode = language;
        sent = await sendEmailVerification(cred.user).then(() => true, () => false);
      }
      if (sent) setVerificationSentAt(Date.now());
    },
    [language],
  );

  const deleteAccount = useCallback(async () => {
    const apple = await revokeAppleIfLinked();
    if (apple === 'cancelled') return false;
    await detachPush(language).catch(() => {});
    await deleteMyAccount();
    await signOutProviders({ revoke: true });
    await firebaseSignOut(auth).catch(() => {});
    forgetGuest();
    return true;
  }, [language]);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      configured: firebaseConfigured,
      user,
      profile,
      needsSetup,
      needsVerification,
      verificationSentAt,
      sendVerification,
      checkVerified,
      changeEmail,
      requireVerified,
      isComposer,
      canEditAll,
      canManageTeam,
      displayRole,
      signInApple: signInWithApple,
      signInGoogle: signInWithGoogle,
      signInEmail: async (email, password) => {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      },
      signUpEmail,
      resetPassword: (email) => {
        auth.languageCode = language; // The reset email comes in the app's language too.
        return sendPasswordResetEmail(auth, email.trim());
      },
      saveProfile: async (input) => {
        if (!uid) throw new Error('Not signed in');
        await saveProfile(uid, input);
      },
      signOut,
      deleteAccount,
      sheetPage,
      openAccount,
      closeAccount,
      composerUid,
      openComposer,
      composerReturn,
      editTarget,
      openEditor,
    }),
    [ready, language, user, profile, needsSetup, needsVerification, verificationSentAt, sendVerification, checkVerified, changeEmail, requireVerified, isComposer, canEditAll, canManageTeam, signUpEmail, uid, signOut, deleteAccount, sheetPage, openAccount, closeAccount, composerUid, openComposer, composerReturn, editTarget, openEditor],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
