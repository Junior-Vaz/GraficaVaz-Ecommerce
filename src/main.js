import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import './style.css'
import { vLazyBg } from './directives/lazyBg.js'

// Diretiva v-click-outside — fecha popovers/menus ao clicar fora.
// Usado pelo ShareMenu e qualquer outro componente que precise.
const vClickOutside = {
  beforeMount(el, binding) {
    el.__clickOutsideHandler__ = (e) => {
      if (!(el === e.target || el.contains(e.target))) {
        binding.value(e)
      }
    }
    document.addEventListener('click', el.__clickOutsideHandler__)
  },
  unmounted(el) {
    document.removeEventListener('click', el.__clickOutsideHandler__)
  },
}
import { ensureTenant, getTenantResolveError } from './api.js'

// Meta tags base — o título completo é montado no afterEach com o storeName real
// vindo do backend (Configurações). Aqui só define o sufixo descritivo de cada rota.
const routes = [
  { path: '/',                  component: () => import('./views/Home.vue'),            meta: { title: 'Início',                 description: 'Loja online — produtos personalizados com qualidade e prazo.' } },
  { path: '/sobre',             component: () => import('./views/Sobre.vue'),           meta: { title: 'Sobre',                  description: 'Conheça nossa história, equipe e valores.' } },
  { path: '/catalogo',          component: () => import('./views/Catalogo.vue'),        meta: { title: 'Catálogo',               description: 'Veja todos os produtos disponíveis na loja.' } },
  { path: '/cliente',           component: () => import('./views/Cliente.vue'),         meta: { title: 'Área do Cliente',        description: 'Acompanhe pedidos, endereços e avaliações.' } },
  { path: '/login',             component: () => import('./views/Login.vue'),           meta: { title: 'Entrar',                 description: 'Acesse sua conta.' } },
  { path: '/recuperar-senha',   component: () => import('./views/RecuperarSenha.vue'),  meta: { title: 'Recuperar senha' } },
  { path: '/redefinir-senha',   component: () => import('./views/RedefinirSenha.vue'),  meta: { title: 'Redefinir senha' } },
  { path: '/verificar-email',   component: () => import('./views/VerificarEmail.vue'),  meta: { title: 'Verificar email' } },
  { path: '/faq',               component: () => import('./views/Faq.vue'),             meta: { title: 'FAQ',                    description: 'Perguntas frequentes.' } },
  { path: '/contato',           component: () => import('./views/Contato.vue'),         meta: { title: 'Contato',                description: 'Fale com a gente.' } },
  { path: '/produto/:id',       component: () => import('./views/Produto.vue'),         meta: { title: 'Produto' } },
  { path: '/checkout',          component: () => import('./views/Checkout.vue'),        meta: { title: 'Checkout',               description: 'Finalize seu pedido.' } },
  { path: '/pedido/:id',        component: () => import('./views/PedidoConfirmado.vue'),meta: { title: 'Pedido confirmado' } },
  { path: '/pedido/:id/acompanhar', component: () => import('./views/AcompanharPedido.vue'), meta: { title: 'Acompanhar pedido' } },
  { path: '/blog',              component: () => import('./views/Blog.vue'),            meta: { title: 'Blog',                   description: 'Dicas e novidades.' } },
  { path: '/blog/:slug',        component: () => import('./views/BlogPost.vue'),        meta: { title: 'Blog' } },
  // Páginas legais — conteúdo gerenciado pelo admin em ERP → Conteúdo do site.
  // Uma única view (Legal.vue) decide qual seção exibir conforme a rota.
  { path: '/politica-de-trocas', component: () => import('./views/Legal.vue'),          props: { kind: 'returns' }, meta: { title: 'Política de Troca e Devolução', description: 'Condições para troca e devolução de produtos.' } },
  { path: '/privacidade',        component: () => import('./views/Legal.vue'),          props: { kind: 'privacy' }, meta: { title: 'Política de Privacidade',       description: 'Como tratamos seus dados.' } },
  { path: '/termos',             component: () => import('./views/Legal.vue'),          props: { kind: 'terms' },   meta: { title: 'Termos de Uso',                  description: 'Termos e condições de uso da loja.' } },
  { path: '/:pathMatch(.*)*',   component: () => import('./views/NotFound.vue'),        meta: { title: 'Página não encontrada' } },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior() { return { top: 0, behavior: 'smooth' } }
})

router.afterEach(async (to) => {
  // Carrega lazy o storeName do backend pra montar o título dinâmico
  const { content } = await import('./stores/content.js')
  const storeName = content.config.storeName || window.__STORE_NAME__ || 'Loja'
  const pageTitle = to.meta.title ? `${to.meta.title} · ${storeName}` : storeName
  const description = to.meta.description || content.config.storeDescription || ''

  document.title = pageTitle

  const desc = document.querySelector('meta[name="description"]')
  if (desc && description) desc.setAttribute('content', description)

  const ogTitle = document.querySelector('meta[property="og:title"]')
  if (ogTitle) ogTitle.setAttribute('content', pageTitle)

  const ogDesc = document.querySelector('meta[property="og:description"]')
  if (ogDesc && description) ogDesc.setAttribute('content', description)

  const ogUrl = document.querySelector('meta[property="og:url"]')
  if (ogUrl) ogUrl.setAttribute('content', `${window.location.origin}${to.path}`)
})

// ─── Bootstrap async ─────────────────────────────────────────────────────────
// Resolve o tenantId pelo hostname antes de montar a SPA. Se falhar, mostra
// uma tela de erro estática — não monta o app, evita renderizar dados parciais.
async function bootstrap() {
  try {
    await ensureTenant()
    createApp(App)
      .use(router)
      .directive('lazy-bg', vLazyBg)
      .directive('click-outside', vClickOutside)
      .mount('#app')
  } catch (e) {
    const err = getTenantResolveError() || e.message || 'Erro ao carregar a loja.'
    const root = document.getElementById('app')
    if (root) {
      root.innerHTML = `
        <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#f8f9fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
          <div style="max-width:480px;text-align:center;background:white;padding:40px;border:1px solid #e5e7eb;border-radius:12px">
            <div style="width:48px;height:48px;border-radius:50%;background:#fef3c7;color:#92400e;margin:0 auto 20px;display:flex;align-items:center;justify-content:center;font-size:24px">!</div>
            <h1 style="font-size:18px;color:#0f172a;margin:0 0 8px">Loja indisponível</h1>
            <p style="color:#64748b;font-size:14px;margin:0 0 16px;line-height:1.5">${err}</p>
            <p style="color:#94a3b8;font-size:12px;margin:0">
              Domínio: <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px;font-family:ui-monospace,monospace">${window.location.hostname}</code>
            </p>
          </div>
        </div>
      `
    }
  }
}

bootstrap()
