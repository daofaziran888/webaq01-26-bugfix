// 维护日期的解析与核验只依赖字符串，单独成文件，
// 让列表服务做登记校验时不必把整块设备业务逻辑带进首屏脚本。
export type DateCheckStatus = '有效' | '待补录' | '无法识别' | '缺失'

export type DateCheck = {
  status: DateCheckStatus
  raw: string
  /** 仅 status === '有效' 时有值，格式 YYYY-MM-DD */
  iso: string | null
  /** 按日粒度算出的到期事实：true 已逾期 / false 未到期 / null 无法判定 */
  overdue: boolean | null
  reason: string
}

const PLACEHOLDER_MARKERS = ['待补录', '待录入', '待核定', '待确认', '待定', '暂缺', '未填写', '未录入', '无法确定', '不详', '未知', '空']

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function toLocalIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function todayIso(): string {
  return toLocalIso(new Date())
}

/** 严格解析 YYYY-MM-DD / YYYY/M/D / YYYY年M月D日，并核对日历真实性（拒绝 2026-02-30）。 */
export function parseStrictDate(raw: string): Date | null {
  const text = raw.trim()
  const match = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  return date
}

/** 统一核验维护日期，输出可直接回写到交班台账的口径。 */
export function inspectMaintenanceDate(value: string | number | boolean | undefined): DateCheck {
  const raw = value === undefined || value === null ? '' : String(value).trim()
  if (!raw) {
    return { status: '缺失', raw, iso: null, overdue: null, reason: '下次维护日期未填写' }
  }
  const parsed = parseStrictDate(raw)
  if (parsed) {
    const iso = toLocalIso(parsed)
    const overdue = iso < todayIso()
    return {
      status: '有效',
      raw,
      iso,
      overdue,
      reason: overdue ? `维护日期 ${iso} 已逾期` : `维护日期 ${iso} 尚未到期`,
    }
  }
  const normalized = raw.replace(/\s+/g, '')
  if (PLACEHOLDER_MARKERS.some((marker) => normalized.includes(marker))) {
    return { status: '待补录', raw, iso: null, overdue: null, reason: '下次维护日期尚待补录，不能按日期判定到期' }
  }
  return { status: '无法识别', raw, iso: null, overdue: null, reason: `下次维护日期「${raw}」无法解析` }
}

/** 只有真实有效的日期才允许作为排班依据。 */
export function isValidMaintenanceDate(value: string | number | boolean | undefined): boolean {
  return inspectMaintenanceDate(value).status === '有效'
}

/** 设备是否「实际逾期」：只有可核验的有效日期早于今天才成立。 */
export function isMaintenanceOverdue(deviceRow: { [field: string]: unknown }): boolean {
  return inspectMaintenanceDate(deviceRow['下次维护'] as string).overdue === true
}

/** 设备登记校验：必填字段 + 明显写错的日期提示；「待补录」是允许的占位写法。 */
export function validateDeviceValues(values: Record<string, string>): string[] {
  const missing = ['设备编号', '校准日期', '下次维护'].filter((field) => !values[field]?.trim())
  if (inspectMaintenanceDate(values['下次维护']).status === '无法识别') {
    missing.push('下次维护日期无法识别，请填写真实日期或标注「待补录」')
  }
  return missing
}
