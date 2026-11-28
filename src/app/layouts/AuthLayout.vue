<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import wave1 from './assets/access-v2/wave-1.svg?no-inline'
import wave2 from './assets/access-v2/wave-2.svg?no-inline'
import wave3 from './assets/access-v2/wave-3.svg?no-inline'
import core from './assets/access-v2/core.svg?no-inline'
import radar from './assets/access-v2/radar.svg?no-inline'

const route = useRoute()
const registration = computed(() => route.name === 'register')
</script>

<template>
  <div class="vnext auth-layout">
    <div class="auth-decoration" aria-hidden="true">
      <img :src="wave1" alt="" class="wave-one" />
      <img :src="wave2" alt="" class="wave-two" />
      <img :src="wave3" alt="" class="wave-three" />
      <img :src="core" alt="" class="radar-core" />
    </div>
    <header class="auth-brand">
      <span class="auth-mark" aria-hidden="true"><img :src="radar" alt="" /></span>
      <span>LidRadar</span>
    </header>
    <div class="auth-body">
      <main id="main" class="auth-main">
        <div class="auth-content">
          <slot><RouterView /></slot>
        </div>
      </main>
      <aside class="auth-context">
        <p class="text-[15px] leading-[22px] font-semibold">Внимание к клиентским диалогам</p>
        <p class="auth-headline">
          Держите риски потери клиентов <span class="text-brand">в поле зрения.</span>
        </p>
        <p class="max-w-[480px] text-[17px] leading-6">
          Клиент ждёт ответа, запись не подтверждена, обещание не выполнено.
        </p>
        <p class="text-[17px] leading-6">Решение и ответ клиенту остаются за вами.</p>
      </aside>
    </div>
    <footer class="auth-footer">
      <p class="auth-product-line" data-testid="auth-product-line">LidRadar · Для малого бизнеса</p>
      <nav
        :class="['auth-legal', { 'auth-legal-registration': registration }]"
        aria-label="Юридические документы"
        data-testid="auth-legal"
      >
        <a href="/legal/terms.html" target="_blank" rel="noopener">Пользовательское соглашение</a>
        <a href="/legal/privacy.html" target="_blank" rel="noopener">Политика конфиденциальности</a>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
.auth-layout {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
  padding: 24px;
  gap: 24px;
  background: white;
  color: var(--color-ink);
  overflow-x: clip;
}
.auth-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 20px;
  line-height: 28px;
  font-weight: 600;
}
.auth-mark {
  position: relative;
  width: 28px;
  height: 28px;
}
.auth-mark img {
  position: absolute;
  left: 3.08px;
  top: 3.08px;
  transform: scale(1.4);
  transform-origin: top left;
}
.auth-body {
  flex: 1;
  padding-top: 24px;
}
.auth-content {
  width: 100%;
  min-width: 0;
}
.auth-context,
.auth-product-line,
.auth-decoration {
  display: none;
}
.auth-legal {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: 15px;
  line-height: 22px;
  color: var(--color-link);
}
.auth-legal a {
  display: flex;
  min-height: 46px;
  align-items: center;
  text-align: center;
}
.auth-legal a:hover {
  text-decoration: underline;
}
.auth-legal-registration {
  display: none;
}
:deep(.auth-card input::placeholder) {
  color: var(--color-ink);
  opacity: 1;
}
:deep(.auth-card) {
  border: 0;
  border-radius: 0;
  padding: 0;
  box-shadow: none;
  background: transparent;
}
:deep(.ui-button[aria-busy='true'] > svg) {
  order: 1;
}
@media (min-width: 768px) {
  .auth-layout {
    padding: 32px;
    background: linear-gradient(114deg, #f6f9fe 7.25%, #eef2fa 47.1%, #f6f5fc 79.71%);
  }
  .auth-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 24px;
    padding: 0;
  }
  .auth-main {
    width: 440px;
    max-width: 100%;
  }
  .auth-context {
    display: flex;
    flex-direction: column;
    width: 640px;
    max-width: 100%;
    gap: 24px;
  }
  .auth-headline {
    font-size: 44px;
    line-height: 54px;
    font-weight: 600;
  }
  .auth-product-line {
    display: block;
    font-size: 15px;
    line-height: 22px;
    font-weight: 600;
  }
  .auth-footer {
    width: 640px;
    max-width: 100%;
    align-self: center;
  }
  .auth-legal {
    display: none;
  }
  :deep(.auth-card) {
    padding: 32px;
    border-radius: 24px;
    background: white;
    box-shadow: 0 16px 24px rgb(60 88 125 / 12%);
  }
  .auth-decoration {
    display: block;
    position: absolute;
    z-index: -1;
    width: 900px;
    height: 900px;
    left: calc(50% - 360px);
    top: 20px;
    opacity: 0.22;
    transform: scale(0.8);
    transform-origin: top left;
    pointer-events: none;
  }
  .auth-decoration img {
    position: absolute;
    max-width: none;
  }
  .wave-one {
    left: -77.45px;
    top: -77.45px;
  }
  .wave-two {
    left: 89.5px;
    top: 89.5px;
  }
  .wave-three {
    left: 256.44px;
    top: 256.44px;
  }
  .radar-core {
    left: 136px;
    top: 136px;
  }
}
@media (min-width: 768px) and (max-width: 1023px) {
  .auth-footer {
    display: flex;
    width: 100%;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0 16px;
  }
  .auth-legal {
    display: flex;
    flex-flow: row wrap;
    gap: 0 24px;
    font-weight: 600;
  }
  .auth-layout :deep(.auth-card-legal) {
    display: none;
  }
}
@media (min-width: 1024px) {
  .auth-layout {
    padding: 64px;
    gap: 0;
  }
  .auth-body {
    display: grid;
    grid-template-columns: minmax(0, 47fr) minmax(0, 33fr);
    gap: 32px;
  }
  .auth-main {
    grid-column: 2;
    grid-row: 1;
    justify-self: center;
  }
  .auth-context {
    grid-column: 1;
    grid-row: 1;
  }
  .auth-footer {
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 47fr) minmax(0, 33fr);
    gap: 32px;
    align-items: center;
  }
  .auth-legal,
  .auth-legal-registration {
    display: flex;
    flex-direction: row;
    justify-content: flex-end;
    gap: 24px;
    font-weight: 600;
  }
  .auth-decoration {
    left: calc(41.67% + 20px);
    top: -40px;
    transform: none;
  }
}
</style>

<style scoped>
@media (max-width: 767px) {
  .auth-layout:has(.registration-code-step) .auth-legal-registration {
    display: flex;
  }
}
</style>
