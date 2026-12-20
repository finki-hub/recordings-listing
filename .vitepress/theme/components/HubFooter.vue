<script setup lang="ts">
import {
  BookOpen,
  CalendarDays,
  CreditCard,
  GraduationCap,
  MessagesSquare,
  Terminal,
} from '@lucide/vue';
import { siDiscord, siGithub } from 'simple-icons';
import { computed } from 'vue';

import { useLanguage } from '../composables/useLanguage';
import { hubFooter } from '../hub-footer';

const DISCORD_URL = 'https://discord.gg/finki-studenti-810997107376914444';
const GITHUB_URL = 'https://github.com/finki-hub';

const platforms = [
  { href: 'https://chat.finki-hub.com', icon: MessagesSquare, id: 'chat' },
  { href: 'https://courses.finki-hub.com', icon: BookOpen, id: 'courses' },
  { href: 'https://payments.finki-hub.com', icon: CreditCard, id: 'payments' },
  { href: 'https://shell.finki-hub.com', icon: Terminal, id: 'shell' },
  { href: 'https://theses.finki-hub.com', icon: GraduationCap, id: 'theses' },
  {
    href: 'https://timetables.finki-hub.com',
    icon: CalendarDays,
    id: 'timetables',
  },
] as const;

const socials = [
  { href: GITHUB_URL, icon: siGithub },
  { href: DISCORD_URL, icon: siDiscord },
];

const { language } = useLanguage();
const copy = computed(() => hubFooter[language.value]);
const links = computed(() => {
  const collator = new Intl.Collator(language.value);
  return platforms
    .map(({ href, icon, id }) => ({
      href,
      icon,
      label: copy.value.platforms[id],
    }))
    .sort((a, b) => collator.compare(a.label, b.label));
});
</script>

<template>
  <footer id="hub-footer">
    <div class="inner">
      <a
        class="brand"
        href="https://finki-hub.com"
      >
        <img
          alt=""
          height="32"
          src="/logo.png"
          width="32"
        />
        {{ copy.home }}
      </a>
      <p>{{ copy.disclaimer }}</p>
      <div class="socials">
        <a
          v-for="{ href, icon } in socials"
          :key="href"
          :aria-label="icon.title"
          :href="href"
          rel="noopener noreferrer"
          target="_blank"
        >
          <svg
            aria-hidden="true"
            fill="currentColor"
            height="20"
            viewBox="0 0 24 24"
            width="20"
          >
            <path :d="icon.path" />
          </svg>
        </a>
      </div>
      <nav :aria-label="copy.otherPlatforms">
        <span>{{ copy.otherPlatforms }}</span>
        <div class="links">
          <a
            v-for="{ href, icon, label } in links"
            :key="href"
            :href="href"
            rel="noopener noreferrer"
            target="_blank"
          >
            <component
              :is="icon"
              aria-hidden="true"
              :size="16"
            />
            {{ label }}
          </a>
        </div>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
footer {
  container-type: inline-size;
  margin-top: 2rem;
  border-top: 1px solid var(--vp-c-divider);
  background: #fcfcfc;
  color: #666;
  font-size: 0.875rem;
  line-height: 1.25rem;
  --accent: hsl(142 72% 29%);
  --foreground: #0d0d0d;
}

:global(.dark #hub-footer) {
  background: #121212;
  color: #999;
  --accent: hsl(142 70% 45%);
  --foreground: #f2f2f2;
}

.inner {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 0.75rem 1.25rem;
  margin-inline: auto;
  max-width: 80rem;
  padding: 1.25rem 0.75rem;
}

.brand,
.links a {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  color: var(--foreground);
  border-radius: 0.25rem;
}

.brand img {
  width: 2rem;
  height: 2rem;
  object-fit: contain;
}

.brand {
  width: fit-content;
  margin-inline-start: -0.25rem;
  padding-block: 0.25rem;
  font-size: 1rem;
  font-weight: 700;
  letter-spacing: -0.025em;
}

p {
  grid-column: 1 / -1;
  grid-row: 2;
  margin: 0;
  text-wrap: pretty;
}

.socials {
  display: flex;
  gap: 0.5rem;
}

.socials a {
  display: flex;
  padding: 0.5rem;
  border-radius: 0.5rem;
}

.socials a:hover {
  color: var(--foreground);
  background: var(--vp-c-default-soft);
}

nav {
  display: grid;
  grid-column: 1 / -1;
  row-gap: 0.25rem;
  font-weight: 500;
}

.links {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.25rem 0.75rem;
}

.links a {
  min-height: 2.25rem;
  padding-block: 0.375rem;
  text-underline-offset: 0.25rem;
}

.links a:hover {
  text-decoration: underline;
}

.links :deep(svg) {
  flex-shrink: 0;
  color: var(--accent);
}

.brand:hover,
.links a:hover {
  color: var(--accent);
}

a:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@container (min-width: 23rem) {
  .links {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@container (min-width: 40rem) {
  .inner {
    padding-inline: 1.5rem;
  }
}

@container (min-width: 48rem) {
  .links {
    display: flex;
    flex-wrap: wrap;
    column-gap: 1.5rem;
  }
}

@container (min-width: 64rem) {
  .inner {
    grid-template-columns: auto 1fr auto;
  }
  p {
    grid-column: 2;
    grid-row: 1;
    border-inline-start: 1px solid var(--vp-c-divider);
    padding-inline-start: 1.25rem;
  }
  nav {
    grid-template-columns: subgrid;
    align-items: center;
  }
  .links {
    grid-column: span 2;
    padding-inline-start: 1.25rem;
  }
}

@media (min-width: 60rem) {
  :global(.VPContent.has-sidebar ~ #hub-footer) {
    margin-inline-start: calc(
      var(--vp-sidebar-width) +
        max(0px, (100% - var(--vp-layout-max-width)) / 2)
    );
  }
}

@media print {
  footer {
    display: none;
  }
}
</style>
