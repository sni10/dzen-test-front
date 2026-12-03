import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import ThemeToggle from '@/components/layout/ThemeToggle.vue'

describe('theme toggle', () => {
  it('switches light and dark and remembers the choice', async () => {
    document.documentElement.dataset.theme = 'light'
    const button = mount(ThemeToggle).get('button')

    await button.trigger('click')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('theme')).toBe('dark')

    await button.trigger('click')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('theme')).toBe('light')
  })
})
