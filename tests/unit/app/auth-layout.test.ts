import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import AuthLayout from '@/app/layouts/AuthLayout.vue'

const route = vi.hoisted(() => ({ name: 'login' }))
vi.mock('vue-router', () => ({ useRoute: () => route }))

describe('AuthLayout V2', () => {
  it('предоставляет единственную основную область и безопасные правовые ссылки', () => {
    route.name = 'login'
    const wrapper = mount(AuthLayout, {
      slots: { default: '<form><input aria-label="Почта" /></form>' },
    })
    expect(wrapper.findAll('main#main')).toHaveLength(1)
    expect(wrapper.get('main').find('input').exists()).toBe(true)
    const links = wrapper.get('[data-testid="auth-legal"]').findAll('a')
    expect(links.map((link) => link.attributes('href'))).toEqual([
      '/legal/terms.html',
      '/legal/privacy.html',
    ])
    for (const link of links) expect(link.attributes('rel')).toBe('noopener')
    expect(wrapper.get('.auth-decoration').attributes('aria-hidden')).toBe('true')
  })

  it('для регистрации помечает внешний footer как скрываемый на mobile, чтобы consent не дублировался', () => {
    route.name = 'register'
    const wrapper = mount(AuthLayout, { slots: { default: 'Регистрация' } })
    expect(wrapper.get('[data-testid="auth-legal"]').classes()).toContain('auth-legal-registration')
  })
})
