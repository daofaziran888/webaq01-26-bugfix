<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
        <button
          v-if="hasCrossModules"
          class="btn"
          data-testid="toggle-cross"
          type="button"
          @click="showCrossPanel = !showCrossPanel"
        >
          {{ showCrossPanel ? '收起' : '展开' }}关联数据
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <div class="module-links">
      <a href="/device" data-testid="link-device">设备登记</a>
      <a href="/calibration" data-testid="link-calibration">标样核查</a>
      <a href="/handover" data-testid="link-handover">班次交班台账</a>
    </div>

    <!-- 设备维护详情：日期核验结果、凭据来源与下一班可办事项 -->
    <div v-if="moduleKey === 'device' && deviceDetail" class="detail-panel" data-testid="device-detail">
      <h4>设备 {{ deviceDetail.row['设备编号'] }} · {{ deviceDetail.row['校准日期'] ? `校准日期 ${deviceDetail.row['校准日期']}` : '校准日期未登记' }}</h4>
      <div class="detail-grid">
        <div v-for="item in deviceDetail.summary" :key="item.label" class="detail-item">
          <span>{{ item.label }}</span>
          <strong>{{ item.value }}</strong>
        </div>
      </div>
      <p class="detail-note" data-testid="device-date-check">
        日期核验：{{ deviceDetail.ledger.check.status }} — {{ deviceDetail.ledger.check.reason }}
      </p>
      <p v-if="deviceDetail.ledger.recoveredFrom" class="detail-note" data-testid="device-credential">
        可核验凭据：{{ deviceDetail.ledger.recoveredFrom }}，校准日期 {{ deviceDetail.ledger.recoveredDate }}，已据此恢复到期事实
      </p>
      <p class="detail-note" data-testid="device-next-action">
        下一班可办：{{ deviceDetail.ledger.taskKind ? `${deviceDetail.ledger.taskKind} — ${deviceDetail.ledger.taskText}` : '无需派发维护任务' }}
      </p>
      <h5>关联标样核查凭据 ({{ deviceDetail.credentials.length }} 条)</h5>
      <table v-if="deviceDetail.credentials.length" class="data-table compact">
        <thead><tr><th>标样编号</th><th>核查结果</th><th>登记编号</th><th>凭据日期</th><th>可核验</th></tr></thead>
        <tbody>
          <tr v-for="cred in deviceDetail.credentials" :key="cred.row.id">
            <td>{{ cred.row['标样编号'] }}</td>
            <td>{{ cred.row['核查结果'] }}</td>
            <td>{{ cred.row['登记编号'] }}</td>
            <td>{{ cred.date ?? '—' }}</td>
            <td>{{ cred.verified ? '是' : '否' }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="cross-empty">暂无可核验的原设备校准凭据</p>
    </div>

    <!-- 交班台账：日期核验结论回写与可办结果 -->
    <div v-if="moduleKey === 'handover' && handoverLedger.length" class="detail-panel" data-testid="handover-ledger">
      <h4>交班台账 · 日期核验回写</h4>
      <table class="data-table compact">
        <thead><tr><th>待办</th><th>状态</th><th>日期核验</th><th>事项类型</th><th>设备当前核验</th><th>可办结果</th></tr></thead>
        <tbody>
          <tr v-for="item in handoverLedger" :key="item.id" :data-testid="`ledger-${item.id}`">
            <td>{{ item.task }}</td>
            <td>{{ item.status }}</td>
            <td>{{ item.annotation.dateCheckStatus ?? '—' }}</td>
            <td>{{ item.taskKind ?? '—' }}</td>
            <td>{{ item.currentCheck ?? '—' }}</td>
            <td>{{ item.taskKind === '实际维护' ? '按实际日期领取维护' : item.taskKind === '核查日期' ? '继续核验日期' : '仅确认交班' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 跨模块关联面板 -->
    <div v-if="showCrossPanel && crossModules.length > 0" class="cross-panel" data-testid="cross-panel">
      <h4>跨模块关联数据</h4>
      <div v-for="mod in crossModules" :key="mod.moduleKey" class="cross-section">
        <h5>{{ mod.label }} ({{ mod.rows.length }} 条)</h5>
        <table v-if="mod.rows.length > 0" class="data-table compact">
          <thead>
            <tr>
              <th v-for="col in mod.columns" :key="col">{{ col }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in mod.rows.slice(0, 5)" :key="i">
              <td v-for="col in mod.columns" :key="col">{{ r[col] ?? '—' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="cross-empty">暂无关联数据</p>
      </div>
    </div>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)" @click="moduleKey === 'device' && selectDevice(row)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-if="moduleKey === 'device'"
              class="link"
              type="button"
              :data-testid="`detail-${row.id}`"
              @click.stop="selectDevice(row)"
            >
              查看详情
            </button>
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runActionWithSideEffect(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="sideEffectNote" class="side-effect-note">{{ sideEffectNote }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import type { CrossSection } from '@/domain/cross-module'
import type { buildDeviceMaintenanceView } from '@/domain/device'
import type { HandoverLedgerRow } from '@/domain/handover'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const sideEffectNote = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const showCrossPanel = ref(false)
const selectedDeviceId = ref<number | null>(null)
type DeviceDetail = ReturnType<typeof buildDeviceMaintenanceView> & { row: EntryRow }
const deviceDetail = ref<DeviceDetail | null>(null)
const handoverLedger = ref<HandoverLedgerRow[]>([])

// 跨模块关联
const hasCrossModules = computed(() => {
  return ['station', 'patrol', 'flow', 'transfer', 'handover'].includes(props.moduleKey)
})

const crossModules = ref<CrossSection[]>([])

async function buildCrossPanelData() {
  crossModules.value = await (await import('@/domain/cross-module')).buildCrossPanel(props.moduleKey, rows.value)
}

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runActionWithSideEffect(action: string, row: EntryRow) {
  errorMessage.value = ''
  sideEffectNote.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)

    // 执行跨模块副作用
    const note = await applyCrossModuleSideEffect(action, row)
    if (note) sideEffectNote.value = note

    await reload()
    if (showCrossPanel.value) await buildCrossPanelData()
    await refreshDetailPanels()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

async function applyCrossModuleSideEffect(action: string, row: EntryRow): Promise<string> {
  return (await import('@/domain/cross-module')).runCrossModuleSideEffect(props.moduleKey, action, row)
}

async function refreshDetailPanels() {
  if (props.moduleKey === 'device') {
    const { buildDeviceMaintenanceView } = await import('@/domain/device')
    const picked = selectedDeviceId.value !== null
      ? rows.value.find((row) => Number(row.id) === selectedDeviceId.value)
      : rows.value[0]
    deviceDetail.value = picked ? { ...buildDeviceMaintenanceView(picked), row: picked } : null
  } else {
    deviceDetail.value = null
  }
  if (props.moduleKey === 'handover') {
    const { buildHandoverLedger } = await import('@/domain/handover')
    handoverLedger.value = buildHandoverLedger()
  } else {
    handoverLedger.value = []
  }
}

function selectDevice(row: EntryRow) {
  selectedDeviceId.value = Number(row.id)
  void refreshDetailPanels()
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    if (showCrossPanel.value) await buildCrossPanelData()
    await refreshDetailPanels()
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

watch(showCrossPanel, (val) => {
  if (val) void buildCrossPanelData()
})

onMounted(reload)
</script>