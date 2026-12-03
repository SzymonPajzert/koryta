<script setup lang="ts">
import { getAuth } from "firebase/auth";
import { mdiCheck, mdiCheckCircle, mdiContentCopy } from "@mdi/js";
import {
  type CliAnswer,
  type CliProblem,
  callbackProblem,
  cliLoginProblem,
} from "~/utils/cliLogin";

definePageMeta({
  robots: false,
});

const route = useRoute();
const router = useRouter();

const firstOf = (value: unknown): string | undefined => {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" && first ? first : undefined;
};
const callback = computed(() => firstOf(route.query.callback));
const state = computed(() => firstOf(route.query.state));
const callbackUrl = computed(() => {
  try {
    return new URL(callback.value ?? "");
  } catch {
    return null;
  }
});
/** "localhost:8085", where the command listens. */
const where = computed(() => callbackUrl.value?.host ?? "");
const sshForward = computed(() => {
  const port = callbackUrl.value?.port || "80";
  return `ssh -L ${port}:localhost:${port} <host>`;
});

type Phase = "checking" | "invalid" | "ready" | "sending" | "done" | "failed";
const phase = ref<Phase>("checking");
const invalid = ref("");
const account = ref("");
const problem = ref<CliProblem | null>(null);
/** The status of a refusal, for its message. */
const refusedWith = ref(0);
/** Why no token could be had from Firebase, when it could not. */
const tokenError = ref("");
/** The token sent, shown when the command did not confirm it. */
const token = ref("");

const authorize = async () => {
  const user = getAuth().currentUser;
  if (!user || !callback.value) return;
  phase.value = "sending";
  problem.value = null;
  tokenError.value = "";
  try {
    token.value = await user.getIdToken(true);
  } catch (e: unknown) {
    tokenError.value = (e as Error).message;
    token.value = "";
    phase.value = "failed";
    return;
  }

  let answer: CliAnswer;
  try {
    const response = await fetch(callback.value, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token.value, state: state.value }),
    });
    const body = await response.json().catch(() => null);
    answer = { reached: true, status: response.status, state: body?.state };
    refusedWith.value = response.status;
  } catch {
    answer = { reached: false };
  }
  problem.value = cliLoginProblem(answer, state.value);
  phase.value = problem.value ? "failed" : "done";
};

/** Once the token is on the page, pasting it is the way out that always
 * works, and another try is the aside. */
const retryVariant = computed(() => {
  if (phase.value !== "failed") return "elevated";
  return token.value ? "text" : "tonal";
});

/** "Copied" for a moment after a copy, so the click is seen to work. */
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
const tokenBox = ref<HTMLElement | null>(null);

const copy = async () => {
  try {
    // Inside the try: on an insecure origin `navigator.clipboard` is
    // undefined, and reading it throws rather than rejects.
    await navigator.clipboard.writeText(token.value);
    copied.value = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied.value = false), 2000);
  } catch {
    // Selected, for the keyboard to copy.
    const input = tokenBox.value?.querySelector("input");
    input?.focus();
    input?.select();
  }
};

onBeforeUnmount(() => clearTimeout(copiedTimer));

onMounted(async () => {
  const auth = getAuth();
  await auth.authStateReady();

  if (!auth.currentUser) {
    router.push({
      path: "/login",
      query: { redirect: route.fullPath },
    });
    return;
  }

  const wrong = callbackProblem(callback.value);
  if (wrong) {
    invalid.value = wrong;
    phase.value = "invalid";
    return;
  }

  account.value = auth.currentUser.email ?? auth.currentUser.uid;
  phase.value = "ready";
});
</script>

<template>
  <div class="cli-login w-100 mx-auto">
    <v-card rounded="lg" class="pa-2">
      <v-card-title class="text-h5 text-wrap">CLI Authentication</v-card-title>
      <v-card-text>
        <div v-if="phase === 'checking'" class="d-flex justify-center pa-4">
          <v-progress-circular indeterminate aria-label="Checking sign-in" />
        </div>

        <!-- The status hues as text are under 4.5:1 on their own tonal
             fill; the type stays for its icon and role. -->
        <v-alert
          v-else-if="phase === 'invalid'"
          type="error"
          color="ink-danger"
          variant="tonal"
          density="compact"
        >
          {{ invalid }}
        </v-alert>

        <p v-else-if="phase === 'done'" class="cli-login__done" role="status">
          <v-icon :icon="mdiCheckCircle" size="20" color="ink-sage" />
          <span>The command has the token. Return to your terminal.</span>
        </p>

        <template v-else>
          <p class="cli-login__lead">
            Send your sign-in to the command waiting on
            <code class="cli-login__code">{{ where }}</code
            >.
          </p>
          <p class="cli-login__account text-medium-emphasis">
            Signed in as {{ account }}
          </p>

          <v-alert
            v-if="phase === 'failed'"
            type="warning"
            color="ink-warning"
            variant="tonal"
            density="compact"
            class="mb-4"
            data-cli-problem
          >
            <template v-if="tokenError">
              Could not get a token: {{ tokenError }}
            </template>
            <template v-else-if="problem === 'unreachable'">
              <p class="font-weight-medium">
                Nothing answered on {{ where }} in this browser.
              </p>
              <p class="mt-1">Over ssh, forward the port:</p>
              <code class="cli-login__code cli-login__command">{{
                sshForward
              }}</code>
              <p>
                If the browser blocked this site from apps on this device, allow
                it.
              </p>
            </template>
            <template v-else-if="problem === 'another-login'">
              That command waits for another login. Use the newest link it
              printed.
            </template>
            <template v-else-if="problem === 'not-the-command'">
              Something else answered on {{ where }}, not the command that
              opened this page.
            </template>
            <template v-else>
              The command refused the token (HTTP {{ refusedWith }}).
            </template>
          </v-alert>

          <template v-if="phase === 'failed' && token">
            <p class="cli-login__paste">
              Or paste the token at the terminal's prompt:
            </p>
            <div ref="tokenBox">
              <v-text-field
                :model-value="token"
                readonly
                variant="outlined"
                density="compact"
                hide-details
                aria-label="Token"
                class="cli-login__token mb-2"
                data-cli-token
              />
            </div>
          </template>

          <div class="d-flex flex-column ga-2">
            <v-btn
              v-if="phase === 'failed' && token"
              color="primary"
              size="large"
              block
              :prepend-icon="copied ? mdiCheck : mdiContentCopy"
              @click="copy"
            >
              {{ copied ? "Copied" : "Copy token" }}
            </v-btn>
            <v-btn
              :color="phase === 'failed' ? undefined : 'primary'"
              :variant="retryVariant"
              size="large"
              block
              :loading="phase === 'sending'"
              @click="authorize"
            >
              {{ phase === "failed" ? "Try again" : "Authorize CLI" }}
            </v-btn>
          </div>
        </template>
      </v-card-text>
    </v-card>
  </div>
</template>

<style scoped>
.cli-login {
  max-width: 440px;
}

.cli-login__lead {
  margin-bottom: 4px;
}

.cli-login__account {
  margin-bottom: 16px;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}

.cli-login__done {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  line-height: 1.45;
}

.cli-login__paste {
  margin-bottom: 8px;
  font-size: 0.875rem;
}

/* The port and the command as what they are: things to type. */
.cli-login__code {
  padding: 0 6px;
  border-radius: 4px;
  font-family: ui-monospace, monospace;
  font-size: 0.8125rem;
  background: rgb(var(--v-theme-surface-muted));
  overflow-wrap: anywhere;
}

/* A command to copy whole, on a line of its own rather than broken mid-chip. */
.cli-login__command {
  display: block;
  width: fit-content;
  max-width: 100%;
  margin: 4px 0 6px;
  padding: 2px 6px;
  color: rgb(var(--v-theme-ink-strong));
}

.cli-login__token :deep(input) {
  font-family: ui-monospace, monospace;
  font-size: 0.8125rem;
}
</style>
