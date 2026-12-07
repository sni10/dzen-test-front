import { ref } from 'vue'

/** An on / off choice remembered in this browser and shared by its tabs */
export function savedFlag(key: string, byDefault: boolean) {
  const load = () => {
    try {
      const saved = localStorage.getItem(key)
      return saved === null ? byDefault : saved === 'on'
    } catch {
      return byDefault
    }
  }
  const flag = ref(load())
  window.addEventListener('storage', (event) => {
    if (event.key === key) flag.value = load()
  })

  function set(value: boolean) {
    flag.value = value
    try {
      localStorage.setItem(key, value ? 'on' : 'off')
    } catch {
      // private mode: the choice lasts until the page is closed
    }
  }

  return { flag, set }
}
