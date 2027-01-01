<template>
  <!-- The form or what readers get of it, one at a time at every width
       (decision on 2027-01-01). Both stay mounted, so each keeps its state. -->
  <div class="editor-panes">
    <v-btn-toggle
      v-model="pane"
      mandatory
      divided
      variant="outlined"
      density="comfortable"
      class="editor-panes__switch mb-4"
      data-editor-panes
    >
      <v-btn value="edycja" class="text-none">Edycja</v-btn>
      <v-btn value="podglad" class="text-none">Podgląd</v-btn>
    </v-btn-toggle>
    <div v-show="pane === 'edycja'" data-editor-form>
      <slot name="form" />
    </div>
    <div v-show="pane === 'podglad'" data-editor-preview>
      <slot name="preview" />
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
const pane = ref<"edycja" | "podglad">("edycja");
</script>

<style scoped>
/* As wide as a post of the blog in its frame. */
.editor-panes {
  max-width: 856px;
}

.editor-panes__switch {
  width: 100%;
}

.editor-panes__switch .v-btn {
  flex: 1 1 0;
}

@media (min-width: 600px) {
  .editor-panes__switch {
    width: 280px;
  }
}
</style>
