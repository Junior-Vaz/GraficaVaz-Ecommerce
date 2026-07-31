# Gráfica Vaz — Ecommerce

Loja virtual da Gráfica Vaz (Canto do Buriti — PI), em Vue 3 + Vite. Storefront estático que consome a API do [GestorPrint](https://github.com/Junior-Vaz/GestorPrint) (multi-tenant) via `VITE_API_URL` — pedidos, catálogo, checkout, login de cliente e acompanhamento de entrega falam direto com o backend real.

## Rodando local

Precisa do backend do GestorPrint rodando (local ou apontando pra produção via `VITE_API_URL`).

```bash
npm install
npm run dev
```

Abre em `http://localhost:5174` (proxy `/api` → `http://localhost:3000` já configurado no `vite.config.js` pra dev local).

## Build para produção

```bash
npm run build
```

Saída em `dist/` — build estático, pronto pra qualquer hospedagem.

## Variáveis de ambiente

Baked no bundle em build-time (`import.meta.env`), não em runtime:

| Variável | Obrigatória | Descrição |
|---|---|---|
| `VITE_API_URL` | sim em prod | URL da API do GestorPrint, ex: `https://api.gestorprinte.com.br` (sem barra no final) |
| `VITE_TENANT_ID` | não (default `1`) | Id do tenant da Gráfica Vaz no GestorPrint |

## Deploy (Docker / EasyPanel)

Todo push em `main` roda `.github/workflows/build.yml` — builda a imagem e publica em `ghcr.io/junior-vaz/graficavaz-ecommerce:latest`. O `docker-compose.yml` só **puxa** essa imagem pronta (`pull_policy: always`), não builda nada no EasyPanel — evita o build in-place, que não funcionou nesse ambiente.

No EasyPanel: aponte o serviço pra esse `docker-compose.yml`, garanta que o pacote `graficavaz-ecommerce` no GHCR esteja **público** (Package settings → Danger Zone → Change visibility) na primeira vez, e implante.

Pra rodar local sem o CI:
```bash
docker build -t graficavaz-ecommerce --build-arg VITE_API_URL=https://api.gestorprinte.com.br .
docker run -p 80:80 graficavaz-ecommerce
```

## Estrutura

```
src/
  main.js            # bootstrap + router
  App.vue             # shell (header + <router-view/> + footer)
  api.js               # camada de fetch — resolve tenant, catálogo, pedidos, auth de cliente
  services/            # integrações específicas (frete, pagamento, etc)
  stores/               # estado global (carrinho, sessão do cliente)
  directives/
  components/
  views/
    Home, Catalogo, Produto, Checkout, PedidoConfirmado, AcompanharPedido,
    Cliente, Login, RecuperarSenha, RedefinirSenha, VerificarEmail,
    Blog, BlogPost, Sobre, Contato, Faq, Legal, Admin, NotFound
```
