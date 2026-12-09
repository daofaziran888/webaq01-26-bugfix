// 交班待办的纯文本解析：只依赖字段字符串，供列表校验和台账展示共用。
// 自动生成的待办在附注里写入「周期键」「日期核验」「事项类型」「凭据来源」，
// 旧版已办待办没有这些标记，就按待办事项原文兼容识别。

export type HandoverTaskKind = '实际维护' | '核查日期' | null

export type HandoverAnnotation = {
  deviceId: number | null
  cycleKey: string | null
  dateCheckStatus: string | null
  taskKind: HandoverTaskKind
  recoveredFrom: string | null
}

export function parseHandoverAnnotation(note: string): HandoverAnnotation {
  const deviceMatch = note.match(/由设备#(\d+)/)
  const cycleMatch = note.match(/周期键([^；;]+)/)
  const statusMatch = note.match(/日期核验：([^；;]+)/)
  const kindMatch = note.match(/事项类型：([^；;]+)/)
  const sourceMatch = note.match(/凭据来源：([^；;]+)/)
  const rawKind = kindMatch ? kindMatch[1].trim() : ''
  const taskKind: HandoverTaskKind =
    rawKind === '实际维护' || rawKind === '核查日期' ? rawKind : null
  return {
    deviceId: deviceMatch ? Number(deviceMatch[1]) : null,
    cycleKey: cycleMatch ? cycleMatch[1].trim() : null,
    dateCheckStatus: statusMatch ? statusMatch[1].trim() : null,
    taskKind,
    recoveredFrom: sourceMatch ? sourceMatch[1].trim() : null,
  }
}

/** 推断待办类型：优先看新附注，其次兼容旧版待办原文。 */
export function handoverTaskKind(row: { [field: string]: unknown }): HandoverTaskKind {
  const annotation = parseHandoverAnnotation(String(row['附注'] || ''))
  if (annotation.taskKind) return annotation.taskKind
  const task = String(row['待办事项'] || '')
  if (task.includes('核查日期')) return '核查日期'
  if (task.includes('待核验')) return '核查日期'
  if (task.includes('已过期未维护') || task.includes('实际维护') || task.includes('已实际逾期')) return '实际维护'
  return null
}

/** 只有「实际维护」类待办可以按实际日期领取维护。 */
export function canClaimMaintenance(row: { [field: string]: unknown }): boolean {
  return handoverTaskKind(row) === '实际维护'
}

/** 只有「核查日期」类待办可以继续核验日期。 */
export function canVerifyDate(row: { [field: string]: unknown }): boolean {
  return handoverTaskKind(row) === '核查日期'
}

/** 交班动作的前置校验，防止把待核验事项当成有效日期领取维护。 */
export function handoverActionGuard(
  row: { [field: string]: unknown },
  action: string,
): string | null {
  if (action === '领取维护' && !canClaimMaintenance(row)) {
    return '该待办不是按真实日期确定的维护事项，请先核对日期再领取维护'
  }
  if (action === '核对日期' && !canVerifyDate(row)) {
    return '该待办已按实际日期确定维护，无需再做日期核验'
  }
  return null
}
