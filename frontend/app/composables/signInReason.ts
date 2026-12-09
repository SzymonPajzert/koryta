import type { LoginReason } from "~~/shared/analytics";

/** The reason the sign-in dialog open now was given, under the key of the
 * dialog that holds it. Held in a module, which on the server every request
 * would share: nothing is put in it there (`holdSignInReason`). */
let held: { key: symbol; reason: LoginReason } | null = null;

/** Why the sign-in dialog open now was opened, where its page gave a reason:
 * `login:success` reports a sign-in made in it under that reason, as it does
 * one on /login under the reason its link gave (`LOGIN_REASONS`). */
export function signInReason(): LoginReason | null {
  return held?.reason ?? null;
}

/** Holds the reason `reason` gives for as long as it gives one, which for
 * DialogLogin is while it is open, and no longer once the dialog is gone. */
export function holdSignInReason(reason: () => LoginReason | undefined) {
  if (import.meta.server) return;
  const key = Symbol("sign-in reason");
  const release = () => {
    if (held?.key === key) held = null;
  };
  watch(
    reason,
    (now) => {
      if (now) held = { key, reason: now };
      else release();
    },
    { immediate: true },
  );
  onScopeDispose(release);
}
