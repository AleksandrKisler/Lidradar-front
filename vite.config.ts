import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { createStageProxy } from './tooling/vite/stage-proxy.ts'
import { treeShakingFixes } from './tooling/vite/tree-shaking-fixes.ts'
import { classStrings } from './tooling/vite/class-strings.ts'
import { staticPropertyReads } from './tooling/vite/static-property-reads.ts'
import { runtimeComponentIds } from './tooling/vite/scoped-component-ids.ts'

export default defineConfig(({ mode, command, isPreview }) => {
  // Третий аргумент '' даёт доступ ко всем переменным, включая DEV_API_TARGET
  // без префикса VITE_: она нужна только dev-серверу и в бандл не попадает.
  const env = loadEnv(mode, process.cwd(), '')
  const stage = mode === 'stage'
  if (stage && (command !== 'serve' || isPreview)) {
    throw new Error(
      'Режим stage предназначен только для npm run dev:stage, не для сборки или preview.',
    )
  }
  return {
    plugins: [
      vue({
        features: { componentIdGenerator: runtimeComponentIds(new URL('./', import.meta.url)) },
      }),
      tailwindcss(),
      treeShakingFixes(),
      classStrings(),
      staticPropertyReads(),
    ],
    // Options API в приложении и зависимостях не используется (только Composition API):
    // флаг Vue убирает его из runtime-core, около 4 KB.
    define: { __VUE_OPTIONS_API__: 'false' },
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      watch: { ignored: ['**/artifacts/**', '**/playwright-report/**', '**/test-results/**'] },
      // Обычный dev использует локальный backend; dev:stage — отдельный прокси на VPS.
      // В production проксирует ingress.
      proxy: {
        '/api': stage
          ? createStageProxy(env)
          : { target: env.DEV_API_TARGET || 'http://127.0.0.1:8081', changeOrigin: true },
      },
    },
    build: {
      target: 'es2022',
      // Compress once before property-name pooling, then retain the shared strings.
      minify: mode === 'development' ? undefined : false,
      cssMinify: 'lightningcss',
      // Карты prod не публикуем. Для error tracking загружайте private maps отдельно.
      sourcemap: mode === 'development',
      manifest: true,
      rolldownOptions: {
        output: {
          minify:
            mode === 'development'
              ? undefined
              : {
                  compress: false,
                  mangle: false,
                  codegen: { removeWhitespace: true, legalComments: 'inline' },
                },
          // V2 uses its own week view. Keep the settings editor in a separate
          // chunk rather than inlining the former shared view into settings.
          codeSplitting: {
            groups: [
              {
                // Onboarding and settings share the tariff and service import features.
                // Keep tariff selection separate from the service import chunk.
                name: 'select-tariff',
                test: /\/src\/features\/organization\/select-tariff\//,
                includeDependenciesRecursively: false,
              },
              {
                name: 'business-hours-editor',
                test: /\/src\/features\/edit-business-hours\//,
                includeDependenciesRecursively: false,
              },
              {
                // Both settings editors use this leaf component. Its only
                // dependencies are Vue and the shared glyph; no page cycle.
                name: 'settings-save-status',
                test: /\/src\/pages\/settings\/ui\/SettingsSaveStatus\.vue(?:\?|$)/,
                includeDependenciesRecursively: false,
              },
            ],
          },
        },
      },
    },
  }
})
