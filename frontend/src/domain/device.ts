import { freshRows, listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  inspectMaintenanceDate,
  parseStrictDate,
  toLocalIso,
  validateDeviceValues,
} from '@/domain/device-date'

export const MODULE = 'device'
export const ENTITY = '监测设备'
export const NAME = '监测设备'
export const OPERATION_TERM = "登记设备"
export const FIELDS = ["设备编号", "校准日期", "下次维护", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["设备编号", "校准日期", "下次维护"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记设备": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export { inspectMaintenanceDate, isMaintenanceOverdue, isValidMaintenanceDate } from '@/domain/device-date'
export type { DateCheck, DateCheckStatus } from '@/domain/device-date'

export function validate(values: Record<string, string>): string[] {
  return validateDeviceValues(values)
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

// === 跨模块业务逻辑 ===

/** 获取设备关联的标样核查记录（消费者：device→calibration） */
export function getCalibrationsForDevice(deviceCode: string): EntryRow[] {
  return listRows('calibration').filter((r) =>
    String(r['标样编号']).includes(deviceCode.substring(0, 5))
  )
}

export type CalibrationCredential = {
  row: EntryRow
  /** 凭据本身是否可核验（已确认 + 有可解析的日期和登记编号） */
  verified: boolean
  /** 凭据上的真实日期（核查日期或附注里的日期），无法解析则为 null */
  date: string | null
  source: string
}

/** 从标样核查记录里找出能作为设备校准凭据的真实来源。 */
export function getVerifiedCalibrationCredentials(deviceRow: EntryRow): CalibrationCredential[] {
  const deviceCode = String(deviceRow['设备编号'] || '')
  if (!deviceCode) return []
  const candidates = getCalibrationsForDevice(deviceCode)
  const result: CalibrationCredential[] = []
  for (const row of candidates) {
    const note = String(row['附注'] || '')
    const resultText = String(row['核查结果'] || '')
    // 只认已办结、结论可用的核查记录；草稿或不合格结论不能当校准凭据。
    const confirmed = row.status === '已确认'
    const usable = confirmed && !/异常|不合格|失效|超差/.test(resultText)
    if (!usable) continue
    const dateText =
      String(row['核查日期'] || '') ||
      (note.match(/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/) || [''])[0] ||
      (note.match(/\d{4}年\d{1,2}月\d{1,2}日/) || [''])[0]
    const parsed = parseStrictDate(dateText)
    const registration = String(row['登记编号'] || '')
    if (!parsed && !registration) continue
    result.push({
      row,
      verified: Boolean(parsed) && Boolean(registration),
      date: parsed ? toLocalIso(parsed) : null,
      source: `标样核查#${row.id}（${registration || '无登记编号'}）`,
    })
  }
  return result
}

/** 设备维护台账：按日期核验结果给出「实际日期 / 待核验」两类可办状态。 */
export type MaintenanceLedgerEntry = {
  deviceId: number
  deviceCode: string
  owner: string
  check: ReturnType<typeof inspectMaintenanceDate>
  /** 可凭真实凭据恢复的到期事实 */
  recoveredFrom: string | null
  recoveredDate: string | null
  /** 台账结论：实际到期 / 尚未到期 / 待核验 / 无有效日期 */
  verdict: '实际到期' | '尚未到期' | '待核验' | '无有效日期'
  /** 下一班可领取的事项类型 */
  taskKind: '实际维护' | '核查日期' | null
  taskText: string
}

export function buildMaintenanceLedger(deviceRow: EntryRow): MaintenanceLedgerEntry {
  const deviceCode = String(deviceRow['设备编号'] || '')
  const owner = String(deviceRow['负责人'] || '设备管理员')
  const check = inspectMaintenanceDate(deviceRow['下次维护'])
  const credential = getVerifiedCalibrationCredentials(deviceRow).find((item) => item.date) ?? null

  let verdict: MaintenanceLedgerEntry['verdict']
  let taskKind: MaintenanceLedgerEntry['taskKind']
  let taskText: string
  let recoveredFrom: string | null = null
  let recoveredDate: string | null = null

  if (check.status === '有效') {
    if (check.overdue) {
      verdict = '实际到期'
      taskKind = '实际维护'
      taskText = `设备 ${deviceCode} 维护日期 ${check.iso} 已实际逾期，请按实际日期领取维护`
    } else {
      verdict = '尚未到期'
      taskKind = null
      taskText = `设备 ${deviceCode} 维护日期 ${check.iso} 尚未到期，不派发超期任务`
    }
  } else if (credential) {
    // 有可核验的原设备校准凭据：凭真实来源恢复到期事实，让下一班接办维护。
    recoveredFrom = credential.source
    recoveredDate = credential.date
    verdict = '实际到期'
    taskKind = '实际维护'
    taskText = `设备 ${deviceCode} 下次维护待补录，凭 ${credential.source} 的校准日期 ${credential.date} 恢复到期事实，请下一班接办维护`
  } else {
    verdict = '待核验'
    taskKind = '核查日期'
    taskText = `设备 ${deviceCode} 维护日期为「${check.raw || '空'}」，暂无可核验校准凭据，请下一班核查日期后再排维护`
  }

  return {
    deviceId: Number(deviceRow.id),
    deviceCode,
    owner,
    check,
    recoveredFrom,
    recoveredDate,
    verdict,
    taskKind,
    taskText,
  }
}

/** 交班待办去重键：同一设备、同一维护周期只允许一条。 */
function handoverKeyFor(deviceRow: EntryRow, ledger: MaintenanceLedgerEntry): string {
  const cycle =
    ledger.check.status === '有效'
      ? `date:${ledger.check.iso}`
      : ledger.recoveredDate
        ? `recovered:${ledger.recoveredDate}`
        : 'pending-verification'
  return `${ledger.deviceCode}|${cycle}`
}

/**
 * 设备到期时自动生成班次交班待办（写入者：device→handover）。
 * - 真实有效且已逾期的日期：生成「实际维护」待办。
 * - 待补录但存在可核验凭据：恢复到期事实，生成「实际维护」待办并注明凭据来源。
 * - 待补录且无凭据：只生成「核查日期」待办，不写任何有效日期。
 * 同一设备同一周期重复执行不会产生第二份待办。
 */
export function createHandoverTodoForOverdueDevice(deviceRow: EntryRow): EntryRow | null {
  const ledger = buildMaintenanceLedger(deviceRow)
  if (!ledger.taskKind) return null
  const key = handoverKeyFor(deviceRow, ledger)
  // 先用浏览器里的最新数据做去重，避免两个页签各自基于旧缓存重复插入。
  const handoverRows = freshRows('handover')
  const deviceId = Number(deviceRow.id)
  const duplicated = handoverRows.some((r) => {
    const note = String(r['附注'] || '')
    if (note.includes(`周期键${key}`)) return true
    // 兼容旧版已生成、尚未办理的待办：同一设备同一维护事项不再重复派发。
    return Number(r.id) > 0 && note.includes(`由设备#${deviceId}`) && String(r.status) !== '已确认' && String(r.status) !== '已撤回'
  })
  if (duplicated) return null
  const id = Math.max(0, ...handoverRows.map((r) => Number(r.id) || 0)) + 1
  const scope = ledger.verdict === '实际到期'
    ? `维护日期：${ledger.check.iso ?? ledger.recoveredDate ?? '待补录（凭可核验校准凭据恢复）'}`
    : '维护日期：待核验（不作有效日期）'
  const todo: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: true,
    交班人员: ledger.owner,
    接班人员: '维护班组',
    待办事项: `${ledger.taskText}；${scope}`,
    登记编号: `HAND-${String(id).padStart(4, '0')}`,
    负责人: ledger.owner,
    生效版本: `v1.${id}`,
    附注: `由设备#${deviceId}自动生成；周期键${key}；日期核验：${ledger.check.status}；事项类型：${ledger.taskKind}${ledger.recoveredFrom ? `；凭据来源：${ledger.recoveredFrom}` : ''}`,
  }
  saveRows('handover', [...handoverRows, todo])
  settleHandoverDuplicates(key)
  return todo
}

/**
 * 跨页签兜底：两个页签几乎同时写入时，存储里可能出现同周期的两份待办。
 * 写入后再取一次最新数据，同一设备同一周期键只保留最早的一条。
 */
function settleHandoverDuplicates(key: string): void {
  const rows = freshRows('handover')
  const matches = rows.filter((r) => String(r['附注'] || '').includes(`周期键${key}`))
  if (matches.length <= 1) return
  const keepId = Math.min(...matches.map((r) => Number(r.id) || 0))
  const cleaned = rows.filter((r) => {
    if (!String(r['附注'] || '').includes(`周期键${key}`)) return true
    return Number(r.id) === keepId
  })
  if (cleaned.length !== rows.length) saveRows('handover', cleaned)
}

/** 设备维护台账：设备详情页据此展示日期核验结果与实际可办事项。 */
export function buildDeviceMaintenanceView(deviceRow: EntryRow) {
  const ledger = buildMaintenanceLedger(deviceRow)
  const credentials = getVerifiedCalibrationCredentials(deviceRow)
  return {
    ledger,
    credentials,
    summary: [
      { label: '下次维护', value: ledger.check.raw || '未填写' },
      { label: '日期核验', value: ledger.check.status },
      { label: '到期事实', value: ledger.verdict },
      { label: '下一班事项', value: ledger.taskKind ?? '无需派发' },
    ],
  }
}

