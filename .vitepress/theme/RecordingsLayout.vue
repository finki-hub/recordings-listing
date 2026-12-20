<script setup lang="ts">
import { useData, useRouter } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import { computed, onMounted } from 'vue';

import {
  localizedPath,
  readLanguagePreference,
  saveLanguagePreference,
} from '../i18n.ts';
import HubFooter from './components/HubFooter.vue';
import LanguageSelect from './components/LanguageSelect.vue';
import { useLanguage } from './composables/useLanguage';

const router = useRouter();
const { frontmatter } = useData();
const isHome = computed(() => frontmatter.value['layout'] === 'home');
const { language, t } = useLanguage();
onMounted(() => {
  const preferred = readLanguagePreference();
  if (preferred !== 'mk' && language.value === 'mk') {
    void router.go(
      localizedPath(location.pathname, preferred) +
        location.search +
        location.hash,
    );
  } else if (language.value !== 'mk') {
    saveLanguagePreference(language.value);
  }
});
</script>

<template>
  <DefaultTheme.Layout>
    <template #home-features-after>
      <p class="recordings-notice">{{ t.footer }}</p>
    </template>
    <template #layout-bottom>
      <HubFooter v-if="isHome" />
    </template>
    <template #nav-bar-content-after><LanguageSelect /></template>
    <template #sidebar-nav-before>
      <span
        id="localized-sidebar-label"
        class="visually-hidden"
        >{{ t.theme.sidebarNavigation }}</span
      >
    </template>
  </DefaultTheme.Layout>
</template>

<style scoped>
.recordings-notice {
  max-width: 70rem;
  margin: 2rem auto 0;
  padding-inline: 1.5rem;
  text-align: center;
  color: var(--vp-c-text-2);
  font-size: 0.875rem;
}
</style>
