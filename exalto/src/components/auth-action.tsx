import { router, useGlobalSearchParams } from 'expo-router';
import {
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Field, Message, PillButton } from '@/components/account/ui';
import { ThemedText } from '@/components/themed-text';
import { ExaltoLogo } from '@/components/ui/exalto-logo';
import { Palette, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { useLocale } from '@/context/locale-context';
import { en, es, type StringKey } from '@/i18n/strings';
import { auth } from '@/lib/auth/instance';
import { success } from '@/lib/haptics';
import { ALL_ORIENTATIONS } from '@/constants/orientation';

type Mode = 'verifyEmail' | 'verifyAndChangeEmail' | 'recoverEmail' | 'resetPassword';
const MODES: Mode[] = ['verifyEmail', 'verifyAndChangeEmail', 'recoverEmail', 'resetPassword'];

type State =
  | { step: 'working' }
  | { step: 'done'; title: StringKey; body: StringKey; email?: string; offerReset?: boolean; offerSignIn?: boolean }
  | { step: 'reset'; email: string }
  | { step: 'invalid' };

/**
 * Exalto's own page for the links in Firebase Auth emails (verify email, reset password, email change / undo).
 * Firebase console → Authentication → Templates → "Customize action URL" points here: https://web.exalto.app/
 * and Firebase adds `?mode=…&oobCode=…&lang=…`. It opens over whatever page the app is on and speaks the email's
 * language (`lang`), falling back to the app's. Works on phones too, though only exalto.app opens the native app.
 */
export function AuthActionHandler() {
  const params = useGlobalSearchParams<{ mode?: string; oobCode?: string; lang?: string }>();
  const mode = MODES.includes(params.mode as Mode) ? (params.mode as Mode) : null;
  const code = typeof params.oobCode === 'string' ? params.oobCode : '';
  const { language } = useLocale();
  const lang = params.lang?.toLowerCase().startsWith('en') ? 'en' : params.lang?.toLowerCase().startsWith('es') ? 'es' : language;
  const table = lang === 'en' ? en : es;
  const tr = (key: StringKey, vars?: Record<string, string>) =>
    (table[key] ?? en[key]).replace(/\{(\w+)\}/g, (_, k: string) => vars?.[k] ?? `{${k}}`);

  const { checkVerified, openAccount } = useAuth();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<State>({ step: 'working' });
  const [open, setOpen] = useState(false);
  const handled = useRef('');

  useEffect(() => {
    if (!mode || !code || handled.current === code) return;
    // A code works once: never apply it twice (React may run effects twice in development).
    handled.current = code;
    setOpen(true);
    setState({ step: 'working' });
    (async () => {
      try {
        if (mode === 'resetPassword') {
          setState({ step: 'reset', email: await verifyPasswordResetCode(auth, code) });
          return;
        }
        const info = await checkActionCode(auth, code);
        await applyActionCode(auth, code);
        success();
        if (mode === 'verifyEmail') {
          // Signed in on this device: the app notices at once (banner gone, profile updated).
          await checkVerified().catch(() => {});
          setState({ step: 'done', title: 'action.verifiedTitle', body: 'action.verifiedBody' });
        } else if (mode === 'verifyAndChangeEmail') {
          await checkVerified().catch(() => {}); // The old session ends; this signs it out cleanly.
          setState({ step: 'done', title: 'action.changedTitle', body: 'action.changedBody', email: info.data.email ?? '', offerSignIn: true });
        } else {
          setState({ step: 'done', title: 'action.recoveredTitle', body: 'action.recoveredBody', email: info.data.email ?? '', offerReset: true });
        }
      } catch {
        setState({ step: 'invalid' });
      }
    })();
  }, [mode, code, checkVerified]);

  function close(then?: () => void) {
    setOpen(false);
    // Drop Firebase's parameters so a reload doesn't try the used code again.
    router.setParams({ mode: undefined, oobCode: undefined, apiKey: undefined, lang: undefined, continueUrl: undefined });
    then?.();
  }

  if (!open) return null;
  return (
    <Modal supportedOrientations={ALL_ORIENTATIONS} visible animationType="fade" onRequestClose={() => close()}>
      <KeyboardAvoidingView style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.logo}>
            <ExaltoLogo width={64} />
          </View>
          {state.step === 'working' && <ActivityIndicator color={Palette.cyan} style={styles.spinner} />}
          {state.step === 'invalid' && (
            <>
              <ThemedText style={styles.title}>{tr('action.invalidTitle')}</ThemedText>
              <ThemedText style={styles.body}>{tr('action.invalidBody')}</ThemedText>
              <PillButton label={tr('action.open')} onPress={() => close()} />
            </>
          )}
          {state.step === 'done' && (
            <Done state={state} tr={tr} close={close} openAccount={openAccount} />
          )}
          {state.step === 'reset' && (
            <ResetForm email={state.email} code={code} tr={tr} onDone={() => setState({ step: 'done', title: 'action.resetDoneTitle', body: 'action.resetDoneBody', offerSignIn: true })} onInvalid={() => setState({ step: 'invalid' })} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type Tr = (key: StringKey, vars?: Record<string, string>) => string;

function Done({ state, tr, close, openAccount }: { state: Extract<State, { step: 'done' }>; tr: Tr; close: (then?: () => void) => void; openAccount: ReturnType<typeof useAuth>['openAccount'] }) {
  const [message, setMessage] = useState<string | null>(null);
  const email = state.email ?? '';
  return (
    <>
      <ThemedText style={styles.title}>{tr(state.title)}</ThemedText>
      <ThemedText style={styles.body}>{tr(state.body, { email })}</ThemedText>
      <Message text={message} tone="info" />
      {state.offerSignIn ? (
        <PillButton label={tr('action.signIn')} onPress={() => close(() => openAccount('email'))} />
      ) : (
        <PillButton label={tr('action.open')} onPress={() => close()} />
      )}
      {state.offerReset && email ? (
        <PillButton
          kind="outline"
          label={tr('action.sendReset')}
          onPress={() => {
            sendPasswordResetEmail(auth, email)
              .then(() => setMessage(tr('action.resetSent', { email })))
              .catch(() => setMessage(tr('action.tryLater')));
          }}
        />
      ) : null}
    </>
  );
}

function ResetForm({ email, code, tr, onDone, onInvalid }: { email: string; code: string; tr: Tr; onDone: () => void; onInvalid: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    if (password.length < 8) return setError(tr('error.weakPassword'));
    setBusy(true);
    try {
      await confirmPasswordReset(auth, code, password);
      success();
      onDone();
    } catch (e) {
      const c = (e as { code?: string })?.code ?? '';
      if (c === 'auth/weak-password') setError(tr('error.weakPassword'));
      else if (c === 'auth/expired-action-code' || c === 'auth/invalid-action-code') onInvalid();
      else setError(tr('action.tryLater'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ThemedText style={styles.title}>{tr('action.resetTitle')}</ThemedText>
      <ThemedText style={styles.body}>{tr('action.resetBody', { email })}</ThemedText>
      <Field
        label={tr('action.newPassword')}
        hint={tr('email.passwordHint')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={save}
      />
      <Message text={error} />
      <PillButton label={tr('action.savePassword')} onPress={save} busy={busy} disabled={!password} />
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Palette.bg },
  content: { flexGrow: 1, justifyContent: 'center', gap: Spacing.three, paddingHorizontal: 22, paddingVertical: Spacing.five, maxWidth: 440, width: '100%', alignSelf: 'center' },
  logo: { alignItems: 'center', marginBottom: Spacing.two },
  spinner: { marginVertical: Spacing.five },
  title: { color: Palette.text, fontSize: 24, lineHeight: 30, fontWeight: '800', textAlign: 'center' },
  body: { color: Palette.muted, fontSize: 16, lineHeight: 23, textAlign: 'center' },
});
