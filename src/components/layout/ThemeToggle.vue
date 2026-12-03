<script setup lang="ts">
/** Light / dark. The choice is remembered; until then the page follows the system (index.html) */
function toggle() {
  const root = document.documentElement
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem('theme', root.dataset.theme)
  } catch {
    // private mode: the choice lasts until the page is closed
  }
}
</script>

<template>
  <button
    type="button"
    class="grid h-8 w-8 place-items-center rounded-lg text-base text-muted transition-colors hover:bg-card-header hover:text-accent"
    aria-label="Toggle theme"
    title="Toggle theme"
    @click="toggle"
  >
    <span class="dark:hidden" aria-hidden="true">☾</span>
    <span class="hidden dark:inline" aria-hidden="true">☀</span>
  </button>
</template>
