/**
 * Таблица маршрутов. Страницы группируются по layout-ам: гостевой (вход и
 * регистрация), сеансовый без организации (выбор пространства, создание
 * организации) и рабочее пространство с боковым меню.
 */
import type { RouteRecordRaw } from 'vue-router'
import { defineComponent } from 'vue'
import { useSessionStore } from '@/entities/session'

/** Пустой экран маршрута `/settings`: `beforeEnter` всегда уводит на вкладку. */
const SettingsEntry = defineComponent({ name: 'SettingsEntry', render: () => null })

export const routes: RouteRecordRaw[] = [
  // Корень ведёт в Radar; guard сам перенаправит гостя на вход, а
  // пользователя без организации — к её созданию или выбору.
  { path: '/', name: 'home', redirect: { name: 'radar' } },
  {
    path: '/',
    component: () => import('../layouts/AuthLayout.vue'),
    children: [
      {
        path: 'login',
        name: 'login',
        component: () => import('@/pages/login').then((m) => m.LoginPage),
        meta: { access: 'guest', title: 'Вход' },
      },
      {
        path: 'register',
        name: 'register',
        component: () => import('@/pages/register').then((m) => m.RegisterPage),
        meta: { access: 'guest', title: 'Регистрация' },
      },
      {
        path: 'forgot-password',
        name: 'forgot-password',
        component: () => import('@/pages/forgot-password').then((m) => m.ForgotPasswordPage),
        meta: { access: 'guest', title: 'Восстановление пароля' },
      },
      // Ссылки из писем (ADR 0058) открывают в любом браузере, с сессией и без неё.
      {
        path: 'reset-password',
        name: 'reset-password',
        component: () => import('@/pages/reset-password').then((m) => m.ResetPasswordPage),
        meta: { access: 'open', title: 'Новый пароль' },
      },
      {
        path: 'verify-email',
        name: 'verify-email',
        component: () => import('@/pages/verify-email').then((m) => m.VerifyEmailPage),
        meta: { access: 'open', title: 'Подтверждение почты' },
      },
    ],
  },
  {
    path: '/',
    component: () => import('../layouts/PlainLayout.vue'),
    children: [
      {
        path: 'workspaces',
        name: 'workspaces',
        component: () => import('@/pages/workspaces').then((m) => m.WorkspacesPage),
        meta: { access: 'session', title: 'Рабочие пространства' },
      },
      // Данные и закрытие аккаунта (ADR 0059) не зависят от организации: доступны и тем, у кого её нет.
      {
        path: 'account',
        name: 'account',
        component: () => import('@/pages/account').then((m) => m.AccountPage),
        meta: { access: 'session', title: 'Аккаунт и данные' },
      },
      {
        path: 'invitations/accept',
        name: 'invitations-accept',
        component: () => import('@/pages/invitations').then((m) => m.AcceptInvitationPage),
        meta: { access: 'session', title: 'Приглашение' },
      },
    ],
  },
  {
    path: '/admin',
    component: () => import('../layouts/AdminLayout.vue'),
    // Право проверяет layout запросом /admin/me; здесь нужен только сеанс.
    children: [
      {
        path: '',
        name: 'admin-overview',
        component: () => import('@/pages/admin').then((m) => m.AdminOverviewPage),
        meta: { access: 'session', title: 'Обзор платформы' },
      },
      {
        path: 'organizations',
        name: 'admin-organizations',
        component: () => import('@/pages/admin').then((m) => m.AdminOrganizationsPage),
        meta: { access: 'session', title: 'Организации' },
      },
      {
        path: 'connections',
        name: 'admin-connections',
        component: () => import('@/pages/admin').then((m) => m.AdminConnectionsPage),
        meta: { access: 'session', title: 'Подключения платформы' },
      },
      {
        path: 'jobs',
        name: 'admin-jobs',
        component: () => import('@/pages/admin').then((m) => m.AdminJobsPage),
        meta: { access: 'session', title: 'Задания' },
      },
      {
        path: 'dead-letters',
        name: 'admin-dead-letters',
        component: () => import('@/pages/admin').then((m) => m.AdminDeadLettersPage),
        meta: { access: 'session', title: 'Мёртвые письма' },
      },
      {
        path: 'ai',
        name: 'admin-ai',
        component: () => import('@/pages/admin').then((m) => m.AdminAIPage),
        meta: { access: 'session', title: 'AI-узлы и прогоны' },
      },
      {
        path: 'usage',
        name: 'admin-usage',
        component: () => import('@/pages/admin').then((m) => m.AdminUsagePage),
        meta: { access: 'session', title: 'Потребление' },
      },
      {
        path: 'trace',
        name: 'admin-trace',
        component: () => import('@/pages/admin').then((m) => m.AdminTracePage),
        meta: { access: 'session', title: 'Трассировка сообщения' },
      },
      {
        path: 'admins',
        name: 'admin-admins',
        component: () => import('@/pages/admin').then((m) => m.AdminAdminsPage),
        meta: { access: 'session', title: 'Администраторы платформы' },
      },
    ],
  },
  {
    path: '/',
    component: () => import('../layouts/OnboardingLayout.vue'),
    children: [
      {
        path: 'onboarding',
        name: 'onboarding',
        component: () => import('@/pages/onboarding').then((m) => m.OnboardingResumePage),
        meta: { access: 'session', title: 'Начало работы' },
      },
      {
        path: 'onboarding/company',
        name: 'onboarding-company',
        component: () => import('@/pages/onboarding').then((m) => m.CompanyPage),
        meta: { access: 'session', title: 'Начало работы', onboardingStep: 'ORGANIZATION' },
      },
      {
        path: 'onboarding/plan',
        name: 'onboarding-plan',
        component: () => import('@/pages/onboarding').then((m) => m.PlanPage),
        meta: {
          access: 'tenant',
          permission: 'organization.manage',
          title: 'Тариф',
          onboardingStep: 'TARIFF',
        },
      },
      {
        path: 'onboarding/location',
        name: 'onboarding-location',
        component: () => import('@/pages/onboarding').then((m) => m.LocationPage),
        meta: {
          access: 'tenant',
          permission: 'location.manage',
          title: 'Точка и график',
          onboardingStep: 'LOCATION',
        },
      },
      {
        path: 'onboarding/services',
        name: 'onboarding-services',
        component: () => import('@/pages/onboarding').then((m) => m.ServicesPage),
        meta: {
          access: 'tenant',
          permission: 'service.manage',
          title: 'Услуги и цены',
          onboardingStep: 'SERVICES',
        },
      },
      {
        path: 'onboarding/channel',
        name: 'onboarding-channel',
        component: () => import('@/pages/onboarding').then((m) => m.ChannelPage),
        meta: { access: 'tenant', title: 'Источник сообщений', onboardingStep: 'CHANNEL' },
      },
    ],
  },
  {
    path: '/',
    component: () => import('../layouts/ShellLayout.vue'),
    children: [
      {
        path: 'radar',
        name: 'radar',
        component: () => import('@/pages/radar').then((m) => m.RadarPage),
        meta: {
          access: 'tenant',
          permission: 'risks.read',
          title: 'Radar',
          v2: true,
          shell: 'radar',
        },
      },
      {
        path: 'risks/:riskId',
        name: 'risk',
        component: () => import('@/pages/risk').then((m) => m.RiskPage),
        meta: {
          access: 'tenant',
          permission: 'risks.read',
          title: 'Риск',
          v2: true,
          shell: 'radar',
        },
      },
      {
        path: 'conversations',
        name: 'conversations',
        component: () => import('@/pages/conversations').then((m) => m.ConversationsPage),
        meta: {
          access: 'tenant',
          permission: 'conversation.read',
          title: 'Диалоги',
          shell: 'radar',
        },
      },
      {
        path: 'conversations/:conversationId',
        name: 'conversation',
        component: () => import('@/pages/conversations').then((m) => m.ConversationsPage),
        meta: {
          access: 'tenant',
          permission: 'conversation.read',
          title: 'Диалог',
          shell: 'radar',
        },
      },
      {
        path: 'sandbox',
        name: 'sandbox',
        component: () => import('@/pages/sandbox').then((m) => m.SandboxPage),
        meta: {
          access: 'tenant',
          permission: 'conversation.read',
          title: 'Песочница',
          shell: 'radar',
        },
      },
      {
        path: 'analytics',
        name: 'analytics',
        component: () => import('@/pages/analytics').then((m) => m.AnalyticsPage),
        meta: {
          access: 'tenant',
          permission: 'analytics.read',
          title: 'Аналитика',
          shell: 'radar',
        },
      },
      {
        path: 'integrations',
        name: 'integrations',
        component: () => import('@/pages/integrations').then((m) => m.IntegrationsPage),
        meta: {
          access: 'tenant',
          permission: 'integration.manage',
          title: 'Интеграции',
          shell: 'radar',
        },
      },
      {
        path: 'settings',
        name: 'settings',
        // Вкладка выбирается после загрузки сессии глобальным guard-ом, поэтому
        // это не `redirect` (он разрешается до guard-ов), а `beforeEnter`:
        // владелец начинает с компании, менеджеру доступны только личные уведомления.
        component: SettingsEntry,
        meta: { access: 'tenant', title: 'Настройки', shell: 'radar' },
        beforeEnter: () => ({
          name: useSessionStore().can('organization.manage')
            ? 'settings-company'
            : 'settings-notifications',
          replace: true,
        }),
      },
      {
        path: 'settings/tariff',
        name: 'settings-tariff',
        component: () => import('@/pages/settings').then((m) => m.SettingsTariffPage),
        meta: {
          access: 'tenant',
          permission: 'organization.manage',
          title: 'Тарифы',
          shell: 'radar',
          v2: true,
        },
      },
      {
        path: 'settings/company',
        name: 'settings-company',
        component: () => import('@/pages/settings').then((m) => m.SettingsCompanyPage),
        meta: {
          access: 'tenant',
          permission: 'organization.manage',
          title: 'Настройки',
          v2: true,
          shell: 'radar',
        },
      },
      {
        path: 'settings/services',
        name: 'settings-services',
        component: () => import('@/pages/settings').then((m) => m.SettingsServicesPage),
        meta: {
          access: 'tenant',
          permission: 'service.manage',
          title: 'Услуги и цены',
          shell: 'radar',
        },
      },
      {
        path: 'settings/notifications',
        name: 'settings-notifications',
        component: () => import('@/pages/settings').then((m) => m.SettingsNotificationsPage),
        meta: { access: 'tenant', title: 'Уведомления', shell: 'radar' },
      },
      {
        path: 'settings/team',
        name: 'settings-team',
        component: () => import('@/pages/settings').then((m) => m.SettingsTeamPage),
        meta: { access: 'tenant', permission: 'member.manage', title: 'Команда', shell: 'radar' },
      },
      {
        path: 'settings/privacy',
        name: 'settings-privacy',
        component: () => import('@/pages/settings').then((m) => m.SettingsPrivacyPage),
        meta: { access: 'tenant', title: 'Данные и согласие', shell: 'radar' },
      },
      {
        path: 'settings/account',
        name: 'settings-account',
        component: () => import('@/pages/settings').then((m) => m.SettingsAccountPage),
        meta: { access: 'tenant', title: 'Аккаунт', shell: 'radar' },
      },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/pages/not-found').then((m) => m.NotFoundPage),
    meta: { title: 'Страница не найдена' },
  },
]
