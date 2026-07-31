// Conteúdo do site (slides, depoimentos, FAQs, sobre) — vem 100% do backend.
// Sem fallback de dados estáticos: se a loja ainda não cadastrou nada, as seções
// correspondentes ficam vazias (e nas views temos v-if's pra esconder/empty state).
import { reactive, computed } from 'vue'
import { apiGetSiteContent, apiGetStoreSettings } from '../api.js'

// Defaults de contato exibidos antes do backend responder (ou se SMTP não foi
// configurado ainda). Quando o admin preenche em Ecommerce → Configurações,
// esses valores são sobrescritos com os reais.
const _contact = {
  whatsapp:     '',
  phoneDisplay: '',
  address:      '',
  instagram:    '',
  instagramUrl: '',
  facebookUrl:  '',
  hours:        '',
}

export const content = reactive({
  slides:      [],
  depoimentos: [],
  faqs:        [],
  works:       [],
  about:       null,
  // `config` espelha a forma legada do `contact` do data.js — pra retrocompatibilidade
  // dos componentes que ainda lêem campos como contact.whatsapp / contact.phoneDisplay
  config: {
    promoText:        '',
    storeName:        '',
    storeDescription: '',
    primaryColor:     '#1D9E75',
    // URL absoluta da logo da loja (mesmo arquivo do PDF de orçamento). Vem
    // de `Settings.logoUrl` no backend. Vazia = render do brand-mark CMYK.
    logoUrl:          '',
    whatsapp:         _contact.whatsapp,
    phone:            '',
    phoneDisplay:     _contact.phoneDisplay,
    email:            '',
    address:          _contact.address,
    instagram:        _contact.instagram,
    instagramUrl:     _contact.instagramUrl,
    facebookUrl:      _contact.facebookUrl,
    hours:            _contact.hours,
  },
  // Regras da loja (Ecommerce → Configurações → Regras da loja).
  // Defaults conservadores até o backend responder.
  // Nota: pixDiscountPercent vive AGORA no produto (não global) — cada item
  // do catálogo tem seu próprio desconto PIX.
  rules: {
    blockOutOfStock:    true,   // bloqueia "Adicionar ao carrinho" quando stock = 0
    allowGuestCheckout: true,   // se false, exige login antes do checkout
    returnDays:         7,      // exibido no footer / política
  },
  // Retirada na loja — endereço e instruções exibidos no comprovante de
  // retirada (PedidoConfirmado.vue) quando o cliente escolhe "Retirar na loja".
  pickup: {
    enabled:      false,
    address:      '',
    instructions: '',
  },
  // Banner promocional global (configurado em ERP → Configurações)
  promoBanner: {
    enabled: false,
    text:    '',
    link:    '',
    color:   '#0f172a',
  },
  // Modo férias — quando ativo, banner sticky no topo + checkout bloqueado
  vacation: {
    enabled:    false,
    message:    '',
    returnsAt:  '',  // ISO date YYYY-MM-DD ou ''
  },
  // Horário de atendimento estruturado — alimenta o "Online agora" do botão
  // flutuante de WhatsApp. Schema: { enabled, timezone, schedule:[{day,open,close}] }
  businessHours: {
    enabled:  false,
    timezone: 'America/Sao_Paulo',
    schedule: [],
  },
  // Tick reativo — incrementado a cada 30s pra forçar re-eval do isOpenNow.
  // Sem isso, o computed só re-avaliaria em mudança de prop, e o status ficaria
  // congelado no horário do load inicial até o usuário recarregar a página.
  _clockTick: 0,
  loaded: false,
})

// Tick global: a cada 30s avança _clockTick → invalidates do isOpenNow disparam.
// 30s é suficiente — granularidade do schedule é minuto, ninguém percebe lag.
if (typeof window !== 'undefined') {
  setInterval(() => { content._clockTick = (content._clockTick + 1) | 0 }, 30_000)
}

// ─── Helper: avaliar se a loja está aberta NESTE momento ─────────────────────
// Usa Intl.DateTimeFormat com timeZone do tenant pra evitar bugs de horário de
// verão / fuso do navegador. Comparação de strings "HH:MM" funciona porque o
// formato é fixo e ordem lexicográfica = ordem cronológica em 24h.
function nowInTz(timeZone) {
  try {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone, weekday: 'short',
      hour: '2-digit', minute: '2-digit', hour12: false,
    })
    const parts = f.formatToParts(new Date())
    const wd = parts.find(p => p.type === 'weekday')?.value || 'Sun'
    const hh = parts.find(p => p.type === 'hour')?.value || '00'
    const mm = parts.find(p => p.type === 'minute')?.value || '00'
    const map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
    return { day: map[wd] ?? 0, time: `${hh}:${mm}` }
  } catch {
    // Fallback: hora local do browser (degradação aceitável se TZ inválida)
    const d = new Date()
    return {
      day:  d.getDay(),
      time: `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`,
    }
  }
}

// True quando businessHours.enabled E o agora cai dentro de algum slot.
// Reactive computed — ler `isOpenNow.value` em qualquer componente.
// Lê content._clockTick pra forçar re-avaliação periódica (Vue trackeia o
// acesso à prop reativa e dispara recompute quando ela muda).
export const isOpenNow = computed(() => {
  // eslint-disable-next-line no-unused-vars
  const _tick = content._clockTick
  const bh = content.businessHours
  if (!bh?.enabled) return false
  if (!Array.isArray(bh.schedule) || bh.schedule.length === 0) return false
  const { day, time } = nowInTz(bh.timezone || 'America/Sao_Paulo')
  return bh.schedule.some(s =>
    s.day === day &&
    /^\d{2}:\d{2}$/.test(s.open) && /^\d{2}:\d{2}$/.test(s.close) &&
    time >= s.open && time < s.close,
  )
})

let loadPromise = null

export async function loadContent() {
  if (loadPromise) return loadPromise
  loadPromise = (async () => {
    // Em paralelo: site content + store settings (contato + cores)
    const [siteData, storeData] = await Promise.all([
      apiGetSiteContent().catch(() => null),
      apiGetStoreSettings().catch(() => null),
    ])

    if (siteData) {
      content.slides      = Array.isArray(siteData.slides)       ? siteData.slides       : []
      content.depoimentos = Array.isArray(siteData.testimonials) ? siteData.testimonials : []
      content.faqs        = Array.isArray(siteData.faqs)         ? siteData.faqs         : []
      content.about       = siteData.about || null
    }

    if (storeData) {
      // IMPORTANTE: usar Object.assign pra mutar o mesmo objeto (preserva reatividade
      // pra views que fizeram `const contact = content.config`). Atribuir um objeto
      // novo (`content.config = {...}`) quebra a reactividade dos consumers.
      // Backend devolve logoUrl relativa (ex: "/api/files/<uuid>/logo.png").
      // Em produção a SPA pode estar num subdomínio diferente da API
      // (loja.cliente.com vs api.cliente.com), então prefixamos com
      // VITE_API_URL quando começa com "/". Em dev (Vite proxy) ou mesmo domínio,
      // VITE_API_URL fica vazia e a URL relativa resolve sozinha.
      const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
      const resolveLogo = (url) => {
        if (!url) return ''
        if (/^https?:\/\//i.test(url)) return url       // já absoluta (CDN/MinIO)
        if (url.startsWith('/') && apiBase) return apiBase + url
        return url                                       // dev: relativa funciona via proxy
      }

      Object.assign(content.config, {
        storeName:        storeData.storeName        || content.config.storeName,
        storeDescription: storeData.storeDescription || content.config.storeDescription,
        primaryColor:     storeData.primaryColor     || content.config.primaryColor,
        logoUrl:          resolveLogo(storeData.logoUrl) || content.config.logoUrl,
        whatsapp:         storeData.whatsapp         || content.config.whatsapp,
        phone:            storeData.publicPhone      || content.config.phone,
        phoneDisplay:     storeData.publicPhone      || content.config.phoneDisplay,
        email:            storeData.publicEmail      || content.config.email,
        address:          storeData.publicAddress    || content.config.address,
        hours:            storeData.publicHours      || content.config.hours,
        instagramUrl:     storeData.instagramUrl     || content.config.instagramUrl,
        facebookUrl:      storeData.facebookUrl      || content.config.facebookUrl,
      })
      // Injeta a cor primária do tenant na CSS root como --brand.
      // Componentes que quiserem seguir o branding usam `var(--brand)` em vez
      // de hardcoded — ainda há vários hardcodes em outras telas, mas a partir
      // daqui o sistema tem uma fonte única de cor da marca.
      try {
        const color = content.config.primaryColor
        if (color && /^#[0-9a-fA-F]{3,8}$/.test(color)) {
          document.documentElement.style.setProperty('--brand', color)
        }
      } catch { /* SSR/tests podem não ter document */ }
      // Regras da loja — usa Object.assign por consistência (mesma razão do config)
      Object.assign(content.rules, {
        blockOutOfStock:    storeData.blockOutOfStock    !== false,
        allowGuestCheckout: storeData.allowGuestCheckout !== false,
        returnDays:         typeof storeData.returnDays === 'number' ? storeData.returnDays : content.rules.returnDays,
      })
      // Retirada na loja
      Object.assign(content.pickup, {
        enabled:      !!storeData.pickupEnabled,
        address:      String(storeData.pickupAddress      ?? ''),
        instructions: String(storeData.pickupInstructions ?? ''),
      })
      // Banner promocional
      if (storeData.promoBanner && typeof storeData.promoBanner === 'object') {
        Object.assign(content.promoBanner, {
          enabled: !!storeData.promoBanner.enabled,
          text:    String(storeData.promoBanner.text  ?? ''),
          link:    String(storeData.promoBanner.link  ?? ''),
          color:   String(storeData.promoBanner.color ?? '#0f172a'),
        })
      }
      // Modo férias — fonte do banner sticky e do gating do checkout
      Object.assign(content.vacation, {
        enabled:   !!storeData.vacationMode,
        message:   String(storeData.vacationMessage   ?? ''),
        returnsAt: String(storeData.vacationReturnsAt ?? ''),
      })
      // Horário de atendimento estruturado (alimenta isOpenNow)
      if (storeData.businessHours && typeof storeData.businessHours === 'object') {
        content.businessHours.enabled  = !!storeData.businessHours.enabled
        content.businessHours.timezone = String(storeData.businessHours.timezone ?? 'America/Sao_Paulo')
        content.businessHours.schedule = Array.isArray(storeData.businessHours.schedule)
          ? storeData.businessHours.schedule
              .filter(s => s && typeof s.day === 'number' && typeof s.open === 'string' && typeof s.close === 'string')
              .map(s => ({ day: s.day, open: s.open, close: s.close }))
          : []
      }
    }

    content.loaded = true
  })()
  return loadPromise
}

// Carrega no momento do import
loadContent()
