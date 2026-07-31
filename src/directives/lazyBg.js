const observer = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const el = entry.target
          const url = el.dataset.bg
          if (url) el.style.backgroundImage = `url(${url})`
          observer.unobserve(el)
        }
      })
    }, { rootMargin: '200px' })
  : null

export const vLazyBg = {
  mounted(el, binding) {
    if (!observer) {
      el.style.backgroundImage = `url(${binding.value})`
      return
    }
    el.dataset.bg = binding.value
    observer.observe(el)
  },
  updated(el, binding) {
    if (binding.value !== binding.oldValue) {
      el.dataset.bg = binding.value
      if (observer) observer.observe(el)
      else el.style.backgroundImage = `url(${binding.value})`
    }
  },
  unmounted(el) {
    if (observer) observer.unobserve(el)
  }
}
