<script setup lang="ts">
withDefaults(defineProps<{ divider?: boolean }>(), { divider: false })
</script>

<template>
  <nav
    class="auth-card-legal"
    :class="{ 'auth-card-legal-divider': divider }"
    aria-label="Юридические документы"
  >
    <a href="/legal/terms.html" target="_blank" rel="noopener">Пользовательское соглашение</a>
    <a href="/legal/privacy.html" target="_blank" rel="noopener">Политика конфиденциальности</a>
  </nav>
</template>

<style scoped>
.auth-card-legal {
  display: none;
}
@media (min-width: 768px) and (max-width: 1023px) {
  .auth-card-legal {
    display: flex;
    flex-direction: column;
    align-items: center;
    color: var(--color-link);
    font-size: 15px;
    line-height: 22px;
    font-weight: 600;
  }
  .auth-card-legal-divider {
    border-top: 1px solid var(--color-line);
    padding-top: 16px;
  }
  .auth-card-legal a {
    display: flex;
    min-height: 46px;
    align-items: center;
    text-align: center;
  }
  .auth-card-legal a:hover {
    text-decoration: underline;
  }
}
</style>
