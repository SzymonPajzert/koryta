<template>
  <span v-if="uid && plain" class="user-plain">
    <v-avatar v-if="photo" size="24">
      <v-img :src="photo" alt="" cover @error="brokenPhoto = photo" />
    </v-avatar>
    <v-icon v-else size="24" :icon="mdiAccountCircle" />
    <span class="text-truncate">{{ name }}</span>
    <v-tooltip activator="parent" location="bottom" :text="details" />
  </span>
  <v-chip v-else-if="uid" size="small" variant="tonal" class="user-chip">
    <template #prepend>
      <v-avatar v-if="info?.photoURL" start :image="info.photoURL" />
      <v-icon v-else start :icon="mdiAccountCircle" size="small" />
    </template>
    <span class="text-truncate" style="max-width: 180px">{{ name }}</span>
    <v-tooltip activator="parent" location="bottom" :text="details" />
  </v-chip>
  <span v-else class="text-grey">Nieznany</span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { mdiAccountCircle } from "@mdi/js";
import { useUserLookup, type LookedUpUser } from "@/composables/users";

const props = defineProps<{
  uid?: string | null;
  /** Display data the caller already has.
   *
   * An endpoint that ranks or lists people resolves their names server-side in
   * one batch; passing the result in skips the chip's own lookup, which would
   * otherwise re-ask for names the page is already holding. */
  user?: LookedUpUser | null;
  /** The picture and the name with no pill round them, the name as long as
   * there is room for: for a table with a column of people. */
  plain?: boolean;
}>();

const { cache, resolve, displayName } = useUserLookup();

watch(
  () => [props.uid, props.user] as const,
  ([uid, user]) => {
    if (!user) resolve([uid]);
  },
  { immediate: true },
);

const info = computed(
  () => props.user ?? (props.uid ? cache.value[props.uid] : null),
);
const name = computed(
  () => props.user?.displayName || props.user?.email || displayName(props.uid),
);
/** The picture's address, unless it has just failed to load. */
const brokenPhoto = ref<string>();
const photo = computed(() => {
  const url = info.value?.photoURL;
  return url && url !== brokenPhoto.value ? url : undefined;
});
const details = computed(() =>
  [props.uid, info.value?.email].filter(Boolean).join(" · "),
);
</script>

<style scoped>
.user-plain {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}

.user-plain > :first-child {
  flex: none;
}

.user-plain > .v-icon {
  color: rgba(var(--v-theme-on-surface), 0.45);
}
</style>
