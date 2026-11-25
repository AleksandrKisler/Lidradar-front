import { defineAsyncComponent } from 'vue'

export { default as ConnectChannelDialog } from './ui/ConnectChannelDialog.vue'
export { useConnectChannel } from './model/use-connect-channel'
export { connectChannelSchema } from './model/schema'
export const TelegramInstructionDialog = defineAsyncComponent(
  () => import('./ui/TelegramInstructionDialog.vue'),
)

export { default as VKConnectionDialog } from './ui/VKConnectionDialog.vue'
export { saveIntegrationDraft, takeIntegrationDraft } from './model/integration-draft'
export type { IntegrationDraft } from './model/integration-draft'
export { useRepairVK } from './model/use-repair-vk'
