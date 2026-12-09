import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { inspectMaintenanceDate, isValidMaintenanceDate } from '@/domain/device-date'
import {
  parseHandoverAnnotation,
  handoverTaskKind,
  type HandoverAnnotation,
  type HandoverTaskKind,
} from '@/domain/handover-task'

export const MODULE = 'handover'
export const ENTITY = '班次交班'
export const NAME = '班次交班'
export const OPERATION_TERM = "确认交班"
export const FIELDS = ["交班人员", "接班人员", "待办事项", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["交班人员", "接班人员", "待办事项"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认交班": "已确认", "提交确认": "待确认", "撤回记录": "已撤回", "领取维护": "已确认", "核对日期": "待确认"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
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

/** 获取交班人员的未处理超标报警（消费者：handover→alert） */
export function getUnresolvedAlertsForHandover(personName: string): EntryRow[] {
  return listRows('alert').filter((r) =>
    String(r['通知对象']).includes(personName) && r.pending
  )
}

/** 获取交班人员的设备维护提醒（消费者：handover→device） */
export function getDevicesForHandover(personName: string): EntryRow[] {
  return listRows('device').filter((r) =>
    String(r['负责人']).includes(personName) && r.pending
  )
}

/** 获取待审核列表（消费者：handover→audit） */
export function getPendingAuditsForHandover(): EntryRow[] {
  return listRows('audit').filter((r) => r.pending)
}

/** 交班确认时汇总所有待办（消费者-转换者：handover→多模块聚合） */
export function handoverSummaryForPerson(personName: string) {
  const alerts = getUnresolvedAlertsForHandover(personName)
  const devices = getDevicesForHandover(personName)
  const audits = getPendingAuditsForHandover()

  return {
    personName,
    unmatchedAlerts: alerts.length,
    unmatchedDevices: devices.length,
    pendingAudits: audits.length,
    totalPendingItems: alerts.length + devices.length + audits.length,
  }
}

/** 交班后自动生成对接人巡检提醒（写入者：handover→patrol 间接通知） */
export function generateHandoverPatrolReminder(handoverRow: EntryRow): { message: string; affectedDevices: number } {
  const devices = getDevicesForHandover(String(handoverRow['交班人员'] || ''))
  // 只有日期核验为「有效」且确实逾期才计入超期设备；待补录/无法识别不按日期计入。
  const overdueDevices = devices.filter((d) => isValidMaintenanceDate(d['下次维护']) && inspectMaintenanceDate(d['下次维护']).overdue === true)
  return {
    message: overdueDevices.length > 0
      ? `接班后需优先巡检 ${overdueDevices.length} 台超期设备`
      : '无超期设备，按常规路径巡查',
    affectedDevices: overdueDevices.length,
  }
}

/** 交班台账：把每条待办的日期核验结论（含关联设备最新核验结果）汇总成可核对的口径。 */
export type HandoverLedgerRow = {
  id: number
  status: string
  assignee: string
  task: string
  annotation: HandoverAnnotation
  /** 当前设备的日期核验结果，若设备已不可见则为 null */
  currentCheck: string | null
  taskKind: HandoverTaskKind
}

export function buildHandoverLedger(): HandoverLedgerRow[] {
  const devices = listRows('device')
  return listRows('handover').map((row) => {
    const note = String(row['附注'] || '')
    const annotation = parseHandoverAnnotation(note)
    const device = annotation.deviceId !== null
      ? devices.find((d) => Number(d.id) === annotation.deviceId)
      : devices.find((d) => note.includes(`设备 ${d['设备编号']}`))
    const currentCheck = device ? inspectMaintenanceDate(device['下次维护']).status : null
    return {
      id: Number(row.id),
      status: String(row.status),
      assignee: String(row['接班人员'] || ''),
      task: String(row['待办事项'] || ''),
      annotation,
      currentCheck,
      taskKind: handoverTaskKind(row),
    }
  })
}
