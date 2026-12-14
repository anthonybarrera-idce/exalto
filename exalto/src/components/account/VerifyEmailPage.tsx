import { MailCheck } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Field, Message, PageHeader, PillButton } from '@/components/account/ui';
import { ThemedText } from '@/components/themed-text';
import { Palette, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { useLocale } from '@/context/locale-context';
import { authErrorKey } from '@/lib/auth/errors';
import { success } from '@/lib/haptics';

/** Seconds between verification emails (Firebase also rate-limits them). */
const COOLDOWN = 60;

/**
 * "Check your email": shown right after an email sign-up (or sign-in to an unverified account), and from
 * Settings → Verify your email. `onDone` moves on once verified, or when the person chooses to do it later.
 */
export function VerifyEmailPage({ onBack, onDone, onSignedOut }: { onBack: () => void; onDone: () => void; onSignedOut: () => void }) {
  const { t } = useLocale();
  const { user, needsVerification, verificationSentAt, sendVerification, checkVerified, changeEmail, signOut } = useAuth();
  const email = user?.email ?? '';
  const [busy, setBusy] = useState<'check' | 'send' | 'change' | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'error' | 'info' } | null>(null);
  const [changing, setChanging] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const wait = verificationSentAt ? Math.max(0, COOLDOWN - Math.floor((now - verificationSentAt) / 1000)) : 0;
  useEffect(() => {
    if (!wait) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [wait]);

  // Verified meanwhile (the app came back from the mail app and rechecked): move on.
  useEffect(() => {
    if (user && !needsVerification) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, needsVerification]);

  async function run(kind: NonNullable<typeof busy>, fn: () => Promise<void>) {
    setMessage(null);
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      setMessage({ text: t(authErrorKey(e)), tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  const check = () =>
    run('check', async () => {
      const r = await checkVerified();
      if (r === 'verified') success();
      else if (r === 'pending') setMessage({ text: t('verify.notYet'), tone: 'info' });
      else onSignedOut();
    });

  const send = () =>
    run('send', async () => {
      const first = !verificationSentAt;
      await sendVerification();
      setNow(Date.now());
      if (!first) setMessage({ text: t('verify.resent', { email }), tone: 'info' });
    });

  const submitNewEmail = () =>
    run('change', async () => {
      const next = newEmail.trim();
      await changeEmail(next);
      setChanging(false);
      setNewEmail('');
      setMessage({ text: t('verify.changeSent', { email: next }), tone: 'info' });
    });

  async function doSignOut() {
    await signOut().catch(() => {});
    onSignedOut();
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <PageHeader onBack={onBack} backLabel={t('account.back')} title={t('verify.title')} />
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <View style={styles.icon}>
          <MailCheck size={40} color={Palette.cyan} />
        </View>
        <ThemedText style={styles.body}>{t(verificationSentAt ? 'verify.sent' : 'verify.notSent', { email })}</ThemedText>
        {verificationSentAt ? <ThemedText style={styles.hint}>{t('verify.spam')}</ThemedText> : null}
        <Message text={message?.text} tone={message?.tone} />

        {verificationSentAt ? (
          <>
            <PillButton label={t('verify.done')} onPress={check} busy={busy === 'check'} disabled={busy !== null && busy !== 'check'} />
            <PillButton
              kind="outline"
              label={wait ? t('verify.resendIn', { seconds: wait }) : t('verify.resend')}
              onPress={send}
              busy={busy === 'send'}
              disabled={wait > 0 || (busy !== null && busy !== 'send')}
            />
          </>
        ) : (
          <>
            <PillButton label={t('verify.send')} onPress={send} busy={busy === 'send'} disabled={busy !== null && busy !== 'send'} />
            <PillButton kind="outline" label={t('verify.done')} onPress={check} busy={busy === 'check'} disabled={busy !== null && busy !== 'check'} />
          </>
        )}

        {changing ? (
          <>
            <Field
              label={t('verify.newEmail')}
              value={newEmail}
              onChangeText={setNewEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={() => newEmail.trim().length > 3 && submitNewEmail()}
            />
            <PillButton
              kind="outline"
              label={t('verify.sendToNew')}
              onPress={submitNewEmail}
              busy={busy === 'change'}
              disabled={newEmail.trim().length <= 3 || newEmail.trim().toLowerCase() === email.toLowerCase()}
            />
          </>
        ) : (
          <Pressable onPress={() => setChanging(true)} accessibilityRole="button" hitSlop={8} style={styles.center}>
            <ThemedText style={styles.link}>{t('verify.changeEmail')}</ThemedText>
          </Pressable>
        )}

        <View style={styles.later}>
          <Pressable onPress={onDone} accessibilityRole="button" hitSlop={8} style={styles.center}>
            <ThemedText style={styles.link}>{t('verify.later')}</ThemedText>
          </Pressable>
          <ThemedText style={[styles.hint, styles.centerText]}>{t('verify.laterHint')}</ThemedText>
        </View>
        <Pressable onPress={doSignOut} accessibilityRole="button" hitSlop={8} style={styles.center}>
          <ThemedText style={styles.muted}>{t('account.signOut')}</ThemedText>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  form: { gap: Spacing.three, paddingHorizontal: 22, paddingTop: Spacing.two, paddingBottom: Spacing.five },
  icon: { alignItems: 'center', paddingVertical: Spacing.two },
  body: { color: Palette.text, fontSize: 16, lineHeight: 23 },
  hint: { color: Palette.muted, fontSize: 13, lineHeight: 18 },
  later: { gap: Spacing.one, marginTop: Spacing.two },
  center: { alignItems: 'center' },
  centerText: { textAlign: 'center' },
  link: { color: Palette.cyan, fontSize: 14, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
  muted: { color: Palette.muted, fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
