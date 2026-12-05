<template>
  <v-app-bar :height="APP_BAR_HEIGHT">
    <!-- Nuxt fetches ahead the page of every link in sight. The links home are
         in sight on every page, and the home page's data is 120 kB and new
         every hour: it waits until a pointer or the keyboard reaches them.
         Its scripts do not (`preloadHome`). -->
    <NuxtLink to="/" prefetch-on="interaction">
      <NuxtImg
        class="mx-2"
        src="/logo_small.png"
        width="40"
        height="40"
        fetchpriority="high"
        preload
        style="cursor: pointer; object-fit: contain"
        alt="Koryta.pl"
      />
    </NuxtLink>

    <!-- The desktop's title, links and login are picked by Vuetify's display
         classes, not by useDisplay(): on the server and until hydration ends
         useDisplay() reads a width of 0, so every v-if on it put the phone bar
         into the html and a desktop swapped in its own a second later, moving
         the search box and everything else in that frame. -->
    <v-app-bar-title class="hidden-sm-and-down">
      <NuxtLink
        to="/"
        prefetch-on="interaction"
        class="text-decoration-none"
        style="color: inherit; cursor: pointer"
      >
        koryta.pl
      </NuxtLink>
    </v-app-bar-title>
    <v-spacer />
    <omni-search v-if="!route?.meta.hideSearch" />
    <v-spacer />

    <template #append>
      <v-btn class="hidden-sm-and-down" text to="/tematy">Tematy</v-btn>
      <v-btn class="hidden-sm-and-down" text to="/blog">Blog</v-btn>
      <v-btn class="hidden-sm-and-down" text to="/o-nas">O nas</v-btn>
      <!-- To the reading of declarations, not to /pomoc: it is the one task
           anybody can start on the spot, without an account, and /pomoc is
           linked from the bottom of it for everything else. -->
      <v-btn class="hidden-sm-and-down" text to="/oswiadczenia">
        Działaj z nami
      </v-btn>
      <ClientOnly>
        <v-btn v-if="user && pictureURL" icon to="/profil" size="32">
          <v-avatar :image="pictureURL" size="32" />
        </v-btn>
        <v-btn v-if="user && !pictureURL" icon to="/profil">
          <v-icon :icon="mdiAccount" />
        </v-btn>
        <!-- The words first: a test that takes the first „Zaloguj się”
             button finds the one a desktop shows. -->
        <template v-if="!user">
          <v-btn class="hidden-sm-and-down" @click="loginDialog = true">
            <span>Zaloguj się</span>
          </v-btn>
          <v-btn icon class="hidden-md-and-up" @click="loginDialog = true">
            <v-icon :icon="mdiAccount" />
            <span class="d-sr-only">Zaloguj się</span>
          </v-btn>
        </template>
        <v-btn v-if="user" class="hidden-sm-and-down" text @click="logout">
          Wyloguj
        </v-btn>
        <DialogLogin v-model="loginDialog" hide-activator />
        <template #fallback>
          <v-btn class="hidden-sm-and-down" @click="loginDialog = true">
            <span>Zaloguj się</span>
          </v-btn>
          <v-btn icon class="hidden-md-and-up" @click="loginDialog = true">
            <v-icon :icon="mdiAccount" />
            <span class="d-sr-only">Zaloguj się</span>
          </v-btn>
        </template>
      </ClientOnly>
    </template>
  </v-app-bar>
  <v-main class="d-flex flex-column" :style="ssrLayoutTop">
    <ClientOnly>
      <v-toolbar
        v-if="user"
        density="compact"
        color="primary"
        class="user-toolbar"
      >
        <v-spacer />

        <!-- The panel and two of the inboxes it lists, under the panel's own
             names; the third, "Zgłoszenia", is under "Zespół" with the QA list
             and its problems, since a problem found there is a report too.
             "Zadania" is the owner's own list and "Mailing" the owner's
             campaigns, both shown to the owner alone. "Procesy",
             the jobs' progress next to it, is the datascience group's, and
             the group is not only administrators: somebody in it alone gets
             the menu with that one entry, and none of the panel's.
             The activator has no `to` of its own - it would navigate and open
             the menu at once - so it is lit by hand instead. -->
        <v-menu
          v-if="isAdmin || isDatascience"
          v-model="adminMenu"
          location="bottom start"
          content-class="user-toolbar-menu"
        >
          <template #activator="{ props: menu }">
            <!-- What waits for an admin: how much on the button, what the
                 number counts in a tooltip, and the same in the open menu
                 under the page that lists it, since a phone never hovers.
                 `menu` goes last below: the last ref wins, and a menu opened
                 from the keyboard is placed against it. -->
            <v-tooltip
              :disabled="adminMenu || waitingTotal === 0"
              location="bottom"
              content-class="admin-waiting-tip"
            >
              <template #activator="{ props: tip }">
                <v-btn
                  v-bind="mergeProps(tip, menu)"
                  :prepend-icon="mdiShieldAccount"
                  :append-icon="mdiChevronDown"
                  :active="onAdminPage"
                  :aria-current="onAdminPage || undefined"
                  variant="text"
                >
                  Admin
                  <span
                    v-if="waitingTotal > 0"
                    class="admin-waiting-count"
                    data-admin-waiting
                  >
                    {{ polishNumber(waitingTotal) }}
                  </span>
                </v-btn>
              </template>
              <div class="admin-waiting-tip__head">Od innych, do decyzji</div>
              <div v-for="line in waitingWords.panel" :key="line">
                {{ line }}
              </div>
            </v-tooltip>
          </template>
          <v-list density="compact" min-width="220">
            <v-list-item
              v-if="isAdmin"
              :prepend-icon="mdiShieldAccount"
              to="/admin"
              exact
              title="Panel administracyjny"
              :subtitle="waitingWords.panel.join(' · ') || undefined"
              :lines="waitingWords.panel.length > 0 ? 'two' : undefined"
            />
            <v-divider v-if="isAdmin" />
            <!-- The queue is the first section of /admin/rewizje, which is
                 open to every signed-in reader - so arriving there lights
                 "Rewizje" rather than this menu. -->
            <v-list-item
              v-if="isAdmin"
              :prepend-icon="mdiInboxArrowDown"
              to="/admin/rewizje#kolejka"
              title="Kolejka zmian"
            />
            <v-list-item
              v-if="isAdmin"
              :prepend-icon="mdiNoteEditOutline"
              to="/admin/notatki"
              title="Notatki"
            />
            <!-- The readings of BIP declarations: what is disputed, what the
                 page contradicts, what the automation published today. -->
            <v-list-item
              v-if="isAdmin"
              :prepend-icon="mdiFileDocumentCheckOutline"
              to="/admin/oswiadczenia"
              title="Oświadczenia majątkowe"
            />
            <v-list-item
              v-if="isAdmin"
              :prepend-icon="mdiPostOutline"
              to="/admin/blog"
              title="Blog"
            />
            <v-list-item
              v-if="isOwner"
              :prepend-icon="mdiSitemapOutline"
              to="/admin/zadania"
              title="Zadania"
              :subtitle="waitingWords.tasks"
              :lines="waitingWords.tasks ? 'two' : undefined"
            />
            <v-list-item
              v-if="isOwner"
              :prepend-icon="mdiMagnify"
              to="/admin/wyszukiwania"
              title="Wyszukiwania"
            />
            <v-list-item
              v-if="isOwner"
              :prepend-icon="mdiEmailFastOutline"
              to="/admin/mailing"
              title="Mailing"
            />
            <v-list-item
              v-if="isDatascience"
              :prepend-icon="mdiCogSyncOutline"
              to="/admin/procesy"
              title="Procesy"
            />
          </v-list>
        </v-menu>
        <v-btn :prepend-icon="mdiViewList" variant="text" to="/admin/rewizje">
          Rewizje
        </v-btn>
        <v-btn
          :prepend-icon="mdiTimelineClockOutline"
          variant="text"
          to="/aktywnosc"
        >
          Aktywność
        </v-btn>
        <!-- What there is to check and what is wrong, in one place: the QA
             list, its "Problemy" and, for an admin, every report - a problem
             found on /qa is one of those, and an admin's "Problemy" shows it
             as that report; then the two links that leave the site. A menu,
             so there is no QA button with a count on the strip again (a
             standing alarm on every page, taken off on purpose), and so the
             strip keeps one shape on pages with no affine board rather than
             growing a button a tick after the route changes. Lit by hand on
             the pages it lists, as "Admin" is. -->
        <v-menu location="bottom start" content-class="user-toolbar-menu">
          <template #activator="{ props: menu }">
            <v-btn
              v-bind="menu"
              :prepend-icon="mdiAccountGroupOutline"
              :append-icon="mdiChevronDown"
              :active="onTeamPage"
              :aria-current="onTeamPage || undefined"
              variant="text"
            >
              Zespół
            </v-btn>
          </template>
          <v-list density="compact" min-width="220">
            <!-- Exact, query included, so only the tab that is showing is lit:
                 both are /qa to the router. -->
            <v-list-item
              :prepend-icon="mdiClipboardCheckOutline"
              to="/qa"
              exact
              title="QA - zmiany do sprawdzenia"
            />
            <v-list-item
              :prepend-icon="mdiAlertCircleOutline"
              :to="{ path: '/qa', query: { widok: 'problemy' } }"
              exact
              title="Problemy z QA"
            />
            <v-list-item
              v-if="isAdmin"
              :prepend-icon="mdiMessageAlertOutline"
              to="/admin/opinie"
              title="Zgłoszenia"
            />
            <v-divider />
            <v-list-item
              :prepend-icon="mdiGithub"
              :append-icon="mdiOpenInNew"
              href="https://github.com/users/SzymonPajzert/projects/2/views/3"
              target="_blank"
              rel="noopener"
              title="Nowy bug w GitHubie"
            />
            <v-list-item
              v-if="affineLink"
              :prepend-icon="mdiCommentTextOutline"
              :append-icon="mdiOpenInNew"
              :href="`https://app.affine.pro/workspace/794db959-e4b7-4756-8db2-61cf824329fa/${affineLink}?mode=edgeless`"
              target="_blank"
              rel="noopener"
              title="Dyskusja w affine"
            />
          </v-list>
        </v-menu>
        <v-spacer icon />
      </v-toolbar>
    </ClientOnly>
    <v-container
      class="position-relative fill-height"
      max-width="none"
      :style="{ padding: columnPadding }"
    >
      <slot />
    </v-container>
    <HomeAppFooter
      class="mt-auto w-100 site-footer"
      :style="footerWaiting ? { visibility: 'hidden' } : undefined"
    />
    <FeedbackLauncher />
  </v-main>
</template>

<script lang="ts" setup>
import {
  mdiAccount,
  mdiAccountGroupOutline,
  mdiAlertCircleOutline,
  mdiChevronDown,
  mdiClipboardCheckOutline,
  mdiCommentTextOutline,
  mdiGithub,
  mdiInboxArrowDown,
  mdiMagnify,
  mdiOpenInNew,
  mdiShieldAccount,
  mdiTimelineClockOutline,
  mdiViewList,
  mdiNoteEditOutline,
  mdiMessageAlertOutline,
  mdiSitemapOutline,
  mdiCogSyncOutline,
  mdiEmailFastOutline,
  mdiFileDocumentCheckOutline,
  mdiPostOutline,
} from "@mdi/js";
import { computed, mergeProps, ref, watch } from "vue";
import { useAuthState } from "@/composables/auth";
import { useAdminWaiting } from "~/composables/adminWaiting";
import { APP_BAR_HEIGHT, useSsrLayoutTop } from "~/composables/appBar";
import { polishNumber } from "~/composables/polish";

const ssrLayoutTop = useSsrLayoutTop();
/** The home page's scripts come ahead as those of any link in sight do, and
 * as there not on a slow or a saving connection: with both the scripts and
 * the data to wait for, going home took a phone half a second longer. */
function preloadHome() {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  if (connection?.saveData || connection?.effectiveType?.includes("2g")) return;
  void preloadRouteComponents("/");
}
onNuxtReady(preloadHome);
/** A page whose content arrives after it is drawn holds the footer back
 * until it has (eksploruj/tabela.vue), so the footer appears in place
 * instead of being pushed out of view. */
const footerWaiting = useState<boolean>("layout:footer-waiting", () => false);
const { user, userConfig, logout, isAdmin, isOwner, isDatascience } =
  useAuthState();
const route = useRoute();
const loginDialog = ref(false);
const adminMenu = ref(false);
/** What waits for an admin, asked for on the way into every page; `load`
 * goes to the server once the last answer is a minute old. */
const { load: loadWaiting, total, words: waitingWords } = useAdminWaiting();
watch(
  [() => (isAdmin.value ? user.value?.uid : undefined), () => route?.fullPath],
  ([uid]) => {
    if (uid) void loadWaiting(uid);
  },
  { immediate: true },
);
/** None for whoever signs in on this tab after an admin and is not one. */
const waitingTotal = computed(() => (isAdmin.value ? total.value : 0));
/** The page's column, drawn as padding on a container that always spans the
 * main area, rather than as the container's max-width. The container outlives
 * a client-side navigation, so with a max-width it slid sideways whenever the
 * next page asked for another one - 83px at 1366px from the full-width home
 * page to a person - and the slide counted as a layout shift of everything in
 * it. The content box is the same at every width: the column less its 16px
 * padding, or the window less 16px a side where the column does not fit. */
const columnPadding = computed(() => {
  if (route?.meta?.fullWidth) return "0";
  const column = route?.meta?.maxWidth ?? 1200;
  return `16px max(16px, calc(50% - ${column / 2 - 16}px))`;
});
const affineLink = computed(() => route?.meta?.affineLink);
/** The pages the "Zespół" menu leads to on this site, which light it while it
 * is closed, as "Admin" is lit by hand below. /qa is one page whichever tab is
 * showing; the router serves a path with a trailing slash as the same page. */
const TEAM_PAGES = ["/qa", "/admin/opinie"];
const onTeamPage = computed(() =>
  TEAM_PAGES.includes(route?.path?.replace(/\/+$/, "") ?? ""),
);
/** Whether the page is admin-only, which is what the "Admin" menu stands for
 * while it is closed - the panel's pages without an entry of their own too.
 * Read off the page's middleware rather than its path: /admin/rewizje and a
 * single revision live under /admin but are open to every signed-in reader,
 * and the router serves /admin/notatki/ as the same page as /admin/notatki.
 * `datascience` counts as well: it is /admin/procesy's, whose entry is here.
 * /admin/opinie is admin-only too, but it is listed under "Zespół", which is
 * lit there instead - two buttons lit for one page would say neither. */
const onAdminPage = computed(() => {
  const middleware = [route?.meta?.middleware].flat();
  return (
    (middleware.includes("admin") || middleware.includes("datascience")) &&
    !onTeamPage.value
  );
});
const pictureURL = computed(() => userConfig?.data?.value?.photoURL);
</script>

<style scoped>
/* `fill-height` makes this container a flex box, and a flex item's automatic
   minimum size is its min-content - so whatever a page puts in the slot is
   never allowed to be narrower than the widest thing inside it could be. One
   long word, one row of buttons that will not wrap, and the page is not
   overflowing: it has resized, and the container, the rows and every card in
   them come out wider than the window with it.
   /eksploruj/statystyki was a 382px document in a 375px phone this way, with
   nothing on it actually clipped - it simply refused to shrink. Zeroing the
   minimum lets a page be as wide as the window and no wider; anything that
   genuinely cannot fit still sticks out, which is the honest symptom and the
   one tests/visual/phoneWidth.ts is watching for. */
.v-container.fill-height > :deep(*) {
  min-width: 0;
}

/* A page narrower than the column is centred in it, not left at its start: a
   flex item takes the room its content asks for, so a short page whose root
   claims no width (/crawler, a lone message, a table narrower than a wide
   screen) sat against the left edge with the rest of the column empty beside
   it. A page that fills the column is not moved. */
.v-container.fill-height {
  justify-content: center;
}

/* Hidden in the frame where a client-side navigation draws the next page,
   so its jump to the new page's end is never painted as a move
   (plugins/footer-settles.client.ts). The whole selector inside :global:
   `:global(html.page-settling) .site-footer` compiles to the html element
   alone and hid the whole page for that frame. */
:global(html.page-settling .site-footer) {
  visibility: hidden;
}

/* Vuetify clips the toolbar content, so on narrow screens the trailing
   buttons are unreachable. Let it scroll sideways instead. The spacers
   collapse to zero once the buttons overflow, so wide screens still centre. */
.user-toolbar :deep(.v-toolbar__content) {
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.user-toolbar :deep(.v-toolbar__content)::-webkit-scrollbar {
  display: none;
}

.user-toolbar :deep(.v-btn) {
  flex: 0 0 auto;
}

/* The number on „Admin”: the pill the section heads count in. */
.admin-waiting-count {
  min-width: 20px;
  margin-inline-start: 6px;
  padding: 0 6px;
  border-radius: 99px;
  font-size: 0.75rem;
  font-weight: 700;
  line-height: 1.25rem;
  letter-spacing: 0;
  text-align: center;
  font-variant-numeric: tabular-nums;
  background: rgb(var(--v-theme-ink-strong));
  color: rgb(var(--v-theme-on-ink-strong));
}
</style>

<style>
/* The tooltip is drawn outside the layout, so not scoped. */
.admin-waiting-tip {
  line-height: 1.5;
}

.admin-waiting-tip__head {
  font-weight: 600;
  margin-bottom: 2px;
}
</style>
