<script setup>
/**
 * OrderArtwork.vue — card de envio de arte e observações pelo cliente.
 *
 * Reutilizável em qualquer página que tenha o UUID do pedido em mãos
 * (PedidoConfirmado, AcompanharPedido). Resolve a promessa do "Próximos
 * passos: envie sua arte" — antes a SPA mandava o cliente "pra Área do
 * Cliente" mas não tinha lugar pra subir arquivo.
 *
 * Feature flags por status:
 *  - PENDING / PRODUCTION: cliente pode subir + remover + editar notes
 *  - FINISHED / DELIVERED: só lista os arquivos enviados (read-only)
 *  - REJECTED (paymentStatus): bloqueia tudo
 *
 * Props:
 *  - orderUuid (String, obrigatório)
 *  - orderStatus (String, opcional) — controla read/write. Sem isso, assume editável.
 *  - initialNotes (String, opcional) — pré-popula textarea (vem de details.customerNotes)
 */
import { ref, computed, onMounted, watch } from 'vue'
import {
  apiListOrderAttachments,
  apiUploadOrderAttachment,
  apiDeleteOrderAttachment,
  apiUpdateOrderNotes,
} from '../api.js'

const props = defineProps({
  orderUuid:    { type: String, required: true },
  orderStatus:  { type: String, default: '' },
  initialNotes: { type: String, default: '' },
})

const attachments = ref([])
const loading     = ref(true)
const uploading   = ref(false)
const uploadProgress = ref(0)
const uploadingName  = ref('')
const error       = ref('')

const notes        = ref(props.initialNotes || '')
const notesSaving  = ref(false)
const notesSavedAt = ref(0)

// Editável só nesses status — depois que loja finaliza pedido, congela
// pra não perder o que foi acordado.
const editable = computed(() =>
  !props.orderStatus || ['PENDING', 'PRODUCTION'].includes(props.orderStatus)
)

const fileInput  = ref(null)
const dragActive = ref(false)

// ── Carregamento inicial ───────────────────────────────────────────────
async function load() {
  if (!props.orderUuid) return
  loading.value = true
  try {
    const list = await apiListOrderAttachments(props.orderUuid)
    attachments.value = Array.isArray(list) ? list : []
  } catch (e) {
    console.warn('[artwork] erro ao listar:', e?.message)
  } finally {
    loading.value = false
  }
}
onMounted(load)

// Sincroniza props.initialNotes se mudar depois (ex: pedido recarregou)
watch(() => props.initialNotes, (val) => {
  if (!notes.value) notes.value = val || ''
})

// ── Upload ─────────────────────────────────────────────────────────────
function pickFile() {
  fileInput.value?.click()
}

async function onFilesSelected(e) {
  const files = e.target?.files || []
  await uploadList([...files])
  // limpa o input pra permitir re-upload do mesmo arquivo
  if (fileInput.value) fileInput.value.value = ''
}

async function onDrop(e) {
  e.preventDefault()
  dragActive.value = false
  const files = e.dataTransfer?.files || []
  await uploadList([...files])
}

async function uploadList(files) {
  if (!files.length || !editable.value) return
  error.value = ''

  for (const file of files) {
    if (!file) continue
    // Validação client-side: tamanho (server faz a real, isso é UX)
    if (file.size > 50 * 1024 * 1024) {
      error.value = `"${file.name}" tem mais de 50 MB. Comprima ou divida em partes.`
      continue
    }
    uploading.value = true
    uploadingName.value = file.name
    uploadProgress.value = 0
    try {
      const created = await apiUploadOrderAttachment(props.orderUuid, file, p => {
        uploadProgress.value = p
      })
      // Insere no topo da lista (mais recente primeiro — bate com orderBy desc do backend)
      if (created?.id) attachments.value = [created, ...attachments.value]
    } catch (e) {
      error.value = e?.message || `Falha ao enviar "${file.name}"`
    } finally {
      uploading.value = false
      uploadingName.value = ''
      uploadProgress.value = 0
    }
  }
}

// ── Remove ─────────────────────────────────────────────────────────────
async function removeAttachment(att) {
  if (!editable.value) return
  if (!confirm(`Remover "${att.originalName}"?`)) return
  try {
    await apiDeleteOrderAttachment(props.orderUuid, att.id)
    attachments.value = attachments.value.filter(a => a.id !== att.id)
  } catch (e) {
    error.value = e?.message || 'Falha ao remover'
  }
}

// ── Notes auto-save (debounced) ───────────────────────────────────────
let notesDebounce = null
watch(notes, () => {
  if (!editable.value) return
  if (notes.value === (props.initialNotes || '') && !notesSavedAt.value) return
  if (notesDebounce) clearTimeout(notesDebounce)
  notesDebounce = setTimeout(saveNotes, 800)
})

async function saveNotes() {
  if (!editable.value) return
  notesSaving.value = true
  try {
    await apiUpdateOrderNotes(props.orderUuid, notes.value)
    notesSavedAt.value = Date.now()
  } catch (e) {
    error.value = e?.message || 'Falha ao salvar observações'
  } finally {
    notesSaving.value = false
  }
}

// ── Helpers ────────────────────────────────────────────────────────────
function fmtSize(bytes) {
  if (!bytes) return '0 KB'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
function fmtDate(d) {
  if (!d) return ''
  return new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** Ícone por mimetype/extensão — visual mais cru sem precisar pacote de ícones */
function fileIcon(att) {
  const ext = (att.originalName || '').split('.').pop()?.toLowerCase()
  if (['pdf'].includes(ext))                            return 'pdf'
  if (['jpg','jpeg','png','gif','webp','bmp'].includes(ext)) return 'img'
  if (['ai','eps','svg'].includes(ext))                 return 'vector'
  if (['psd','xd','fig','sketch'].includes(ext))        return 'design'
  if (['zip','rar','7z'].includes(ext))                 return 'zip'
  return 'file'
}

/** URL de download do anexo (rota pública /api/files servida pelo backend) */
function downloadUrl(att) {
  const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
  // att.filename é o storedPath relativo (`<tenantUuid>/<filename>`).
  // O endpoint /api/files/* é @Public no backend (cf. CLAUDE.md).
  return `${apiBase}/api/files/${att.filename}`
}

const recentlySaved = computed(() =>
  notesSavedAt.value && (Date.now() - notesSavedAt.value < 3000)
)
</script>

<template>
  <section class="oa-card">
    <header class="oa-head">
      <div>
        <div class="oa-eyebrow">Sua arte</div>
        <h2 class="oa-title">Envie os arquivos do pedido</h2>
      </div>
      <span v-if="!editable" class="oa-locked-badge">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        Pedido finalizado
      </span>
    </header>

    <p v-if="editable" class="oa-hint">
      Envie a arte final (PDF, JPG, PNG, AI, PSD…) e qualquer observação que ajude
      na produção. Aceita arquivos de até 50 MB cada, máximo 10 arquivos.
    </p>
    <p v-else class="oa-hint">
      Esses são os arquivos que você enviou. Como o pedido já foi finalizado,
      pra trocar a arte é só falar com a gente pelo WhatsApp.
    </p>

    <!-- Drop zone (só editável) ─────────────────────────────────────── -->
    <label
      v-if="editable"
      :class="['oa-drop', { 'is-active': dragActive, 'is-uploading': uploading }]"
      @dragover.prevent="dragActive = true"
      @dragleave="dragActive = false"
      @drop="onDrop"
    >
      <input ref="fileInput" type="file" multiple class="oa-file-input"
        @change="onFilesSelected"
        accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.ai,.eps,.svg,.psd,.zip,.rar,application/*,image/*" />
      <template v-if="!uploading">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        <strong>Arraste arquivos aqui</strong>
        <span>ou <button type="button" class="oa-link" @click.prevent="pickFile">selecione do seu computador</button></span>
      </template>
      <template v-else>
        <div class="oa-prog-wrap">
          <div class="oa-prog-name">Enviando: {{ uploadingName }}</div>
          <div class="oa-prog-bar"><div class="oa-prog-fill" :style="{ width: uploadProgress + '%' }"></div></div>
          <div class="oa-prog-pct">{{ uploadProgress }}%</div>
        </div>
      </template>
    </label>

    <!-- Erro ─────────────────────────────────────────────────────────── -->
    <p v-if="error" class="oa-error">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
      {{ error }}
    </p>

    <!-- Lista de anexos ───────────────────────────────────────────────── -->
    <div v-if="loading" class="oa-loading">
      <div class="oa-spinner"></div>
      <span>Carregando arquivos…</span>
    </div>
    <div v-else-if="attachments.length" class="oa-list">
      <div v-for="att in attachments" :key="att.id" class="oa-item">
        <div :class="['oa-icon', `oa-icon--${fileIcon(att)}`]">
          <svg v-if="fileIcon(att) === 'pdf'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><text x="6" y="18" font-size="6" font-weight="700" fill="currentColor" stroke="none">PDF</text></svg>
          <svg v-else-if="fileIcon(att) === 'img'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
          <svg v-else-if="fileIcon(att) === 'vector'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><line x1="9" y1="6" x2="15" y2="6"/><line x1="9" y1="18" x2="15" y2="18"/><line x1="6" y1="9" x2="6" y2="15"/><line x1="18" y1="9" x2="18" y2="15"/></svg>
          <svg v-else-if="fileIcon(att) === 'design'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><circle cx="6" cy="6" r="2"/></svg>
          <svg v-else-if="fileIcon(att) === 'zip'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="11" x2="12" y2="22"/><line x1="9" y1="14" x2="15" y2="14"/></svg>
          <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        </div>
        <div class="oa-meta">
          <a :href="downloadUrl(att)" target="_blank" rel="noopener" class="oa-name">{{ att.originalName }}</a>
          <div class="oa-sub">
            <span>{{ fmtSize(att.size) }}</span>
            <span>·</span>
            <span>{{ fmtDate(att.createdAt) }}</span>
          </div>
        </div>
        <a :href="downloadUrl(att)" target="_blank" rel="noopener" class="oa-action" title="Abrir">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        </a>
        <button v-if="editable" @click="removeAttachment(att)" class="oa-action oa-action--danger" title="Remover">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg>
        </button>
      </div>
    </div>
    <div v-else-if="!editable" class="oa-empty">Nenhum arquivo anexado.</div>

    <!-- Observações do pedido ─────────────────────────────────────────── -->
    <div class="oa-notes">
      <div class="oa-notes-head">
        <label for="oa-notes-input" class="oa-notes-label">Observações pro pedido</label>
        <span v-if="notesSaving" class="oa-saving">Salvando…</span>
        <span v-else-if="recentlySaved" class="oa-saving is-saved">Salvo ✓</span>
      </div>
      <textarea
        id="oa-notes-input"
        v-model="notes"
        :readonly="!editable"
        rows="3"
        maxlength="2000"
        placeholder="Cor preferida, prazo desejado, instruções de personalização, etc."
        class="oa-notes-input"
      />
      <div v-if="editable" class="oa-notes-meta">{{ notes.length }} / 2000 caracteres</div>
    </div>
  </section>
</template>

<style scoped>
.oa-card {
  background: var(--paper);
  border: 1.5px solid var(--line-soft);
  padding: 28px;
  display: flex; flex-direction: column; gap: 18px;
}

.oa-head {
  display: flex; justify-content: space-between; align-items: flex-start;
  gap: 12px; flex-wrap: wrap;
}
.oa-eyebrow {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; font-weight: 600;
  color: var(--muted);
  margin-bottom: 4px;
}
.oa-title {
  font-family: 'Instrument Serif', serif;
  font-size: 24px; font-weight: 400;
  margin: 0; line-height: 1.2;
  color: var(--ink);
}
.oa-locked-badge {
  display: inline-flex; align-items: center; gap: 5px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; font-weight: 600;
  color: var(--muted);
  background: var(--paper-2);
  border: 1px solid var(--line-soft);
  padding: 5px 10px;
  border-radius: 999px;
}

.oa-hint {
  margin: 0;
  font-size: 13px; line-height: 1.6; color: var(--ink-2);
}

/* Drop zone */
.oa-drop {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 8px;
  padding: 32px 20px;
  border: 2px dashed var(--line-soft);
  border-radius: 6px;
  background: var(--paper-2);
  color: var(--muted);
  cursor: pointer;
  transition: border-color .15s, background .15s, color .15s;
  text-align: center;
}
.oa-drop:hover { border-color: var(--ink); color: var(--ink) }
.oa-drop.is-active {
  border-color: var(--brand, #1D9E75);
  background: rgba(29, 158, 117, 0.06);
  color: var(--brand, #1D9E75);
}
.oa-drop.is-uploading { cursor: wait; border-style: solid }
.oa-drop strong {
  font-family: 'Instrument Serif', serif;
  font-size: 17px; font-weight: 400;
  color: var(--ink);
}
.oa-drop span { font-size: 13px }
.oa-link {
  background: none; border: none; padding: 0;
  color: var(--brand, #1D9E75);
  text-decoration: underline; cursor: pointer;
  font: inherit;
}
.oa-file-input { display: none }

/* Progress */
.oa-prog-wrap { width: 100%; max-width: 320px }
.oa-prog-name {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; color: var(--ink); margin-bottom: 8px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.oa-prog-bar {
  height: 6px; background: var(--line-soft);
  border-radius: 3px; overflow: hidden; margin-bottom: 6px;
}
.oa-prog-fill {
  height: 100%; background: var(--brand, #1D9E75);
  transition: width .15s ease-out;
}
.oa-prog-pct {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; color: var(--muted);
}

/* Erro inline */
.oa-error {
  display: flex; align-items: center; gap: 8px;
  margin: 0;
  padding: 10px 12px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 4px;
  color: #991b1b;
  font-size: 13px;
}

/* Loading + empty */
.oa-loading, .oa-empty {
  display: flex; align-items: center; gap: 10px;
  padding: 20px;
  color: var(--muted); font-size: 13px;
}
.oa-empty { justify-content: center; font-style: italic }
.oa-spinner {
  width: 16px; height: 16px;
  border: 2px solid var(--line-soft);
  border-top-color: var(--ink);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

/* Lista de arquivos */
.oa-list { display: flex; flex-direction: column; gap: 8px }
.oa-item {
  display: flex; align-items: center; gap: 14px;
  padding: 12px 14px;
  background: var(--paper-2);
  border: 1px solid var(--line-soft);
  border-radius: 4px;
  transition: border-color .15s;
}
.oa-item:hover { border-color: var(--ink) }
.oa-icon {
  width: 38px; height: 38px;
  border-radius: 4px;
  display: flex; align-items: center; justify-content: center;
  background: var(--paper);
  color: var(--ink);
  border: 1px solid var(--line-soft);
  flex-shrink: 0;
}
.oa-icon--pdf    { background: #fef2f2; color: #991b1b; border-color: #fecaca }
.oa-icon--img    { background: #ecfdf5; color: #065f46; border-color: #a7f3d0 }
.oa-icon--vector { background: #eff6ff; color: #1e40af; border-color: #bfdbfe }
.oa-icon--design { background: #fdf4ff; color: #7c2d92; border-color: #f5d0fe }

.oa-meta { flex: 1; min-width: 0 }
.oa-name {
  display: block;
  font-size: 14px; font-weight: 500;
  color: var(--ink);
  text-decoration: none;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.oa-name:hover { text-decoration: underline }
.oa-sub {
  display: flex; gap: 6px;
  margin-top: 2px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; color: var(--muted); letter-spacing: 0.04em;
}

.oa-action {
  display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 30px;
  background: transparent;
  border: 1px solid var(--line-soft);
  border-radius: 4px;
  color: var(--ink);
  cursor: pointer;
  transition: border-color .15s, color .15s, background .15s;
  flex-shrink: 0;
}
.oa-action:hover { border-color: var(--ink); background: var(--paper) }
.oa-action--danger:hover { border-color: #991b1b; color: #991b1b }

/* Notes textarea */
.oa-notes {
  padding-top: 18px;
  border-top: 1px dashed var(--line-soft);
}
.oa-notes-head {
  display: flex; align-items: center; gap: 10px;
  margin-bottom: 8px;
}
.oa-notes-label {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; font-weight: 600;
  color: var(--muted);
}
.oa-saving {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; color: var(--muted); letter-spacing: 0.06em;
}
.oa-saving.is-saved { color: var(--brand, #1D9E75) }
.oa-notes-input {
  width: 100%;
  padding: 12px 14px;
  background: var(--paper-2);
  border: 1.5px solid var(--line-soft);
  border-radius: 4px;
  font: inherit;
  font-size: 14px; line-height: 1.5;
  color: var(--ink);
  resize: vertical;
  min-height: 80px;
  transition: border-color .15s, background .15s;
}
.oa-notes-input:focus {
  outline: none;
  border-color: var(--ink);
  background: var(--paper);
}
.oa-notes-input[readonly] { background: var(--paper-2); cursor: default }
.oa-notes-meta {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px; color: var(--muted);
  margin-top: 6px;
  text-align: right;
}

@keyframes spin { to { transform: rotate(360deg) } }

@media (max-width: 640px) {
  .oa-card { padding: 20px }
  .oa-title { font-size: 20px }
  .oa-drop { padding: 24px 12px }
  .oa-drop strong { font-size: 16px }
}
</style>
