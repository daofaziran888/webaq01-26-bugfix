import type { EntryRow } from '@/data/types'
import { allRows } from '@/data/local-store'

// 各模块之间联动较多，集中放在这里，由工作台按需动态加载，
// 这样首次直达监测设备时不必把全部业务域脚本都下载下来。

export type CrossSection = {
  moduleKey: string
  label: string
  columns: string[]
  rows: EntryRow[]
}

/** 构建首页面的跨模块关联面板。 */
export async function buildCrossPanel(moduleKey: string, rows: EntryRow[]): Promise<CrossSection[]> {
  const data = allRows()
  if (moduleKey === 'station') {
    const { getWaterRecordsForStation, getAirRecordsForStation, getNoiseRecordsForStation, getPatrolPathsForStation, getAlertSummaryForStation, getDevicesForStation } = await import('@/domain/station')
    const confirmedStation = rows.find((r) => r.status === '已确认')
    if (!confirmedStation) return []
    const code = String(confirmedStation['站点编号'] || '')
    const sections: CrossSection[] = [
      { moduleKey: 'water', label: '关联水质记录', columns: ['采样点位', '溶解氧值', '浊度读数', 'status'], rows: getWaterRecordsForStation(code) },
      { moduleKey: 'air', label: '关联气体分析', columns: ['监测点位', '二氧化硫', '氮氧化物', 'status'], rows: getAirRecordsForStation(code) },
      { moduleKey: 'noise', label: '关联噪声监测', columns: ['监测点位', '分贝读数', '监测时段', 'status'], rows: getNoiseRecordsForStation(code) },
      { moduleKey: 'patrol', label: '关联巡查路径', columns: ['起点编号', '终点编号', '路径长度', 'status'], rows: getPatrolPathsForStation(code) },
      { moduleKey: 'device', label: '关联监测设备', columns: ['设备编号', '校准日期', '下次维护', 'status'], rows: getDevicesForStation(code) },
    ]
    const alertSummary = getAlertSummaryForStation(code)
    if (alertSummary.total > 0) {
      sections.push({ moduleKey: 'alert', label: `超标报警汇总 (共${alertSummary.total}条)`, columns: [], rows: [] })
    }
    return sections
  }
  if (moduleKey === 'patrol') {
    const confirmedPatrol = rows.find((r) => r.status === '已确认')
    if (!confirmedPatrol) return []
    const start = String(confirmedPatrol['起点编号'] || '')
    const end = String(confirmedPatrol['终点编号'] || '')
    return [{
      moduleKey: 'water',
      label: '路径覆盖水质记录',
      columns: ['采样点位', '溶解氧值', '浊度读数', 'status'],
      rows: (data['water'] || []).filter((r) => {
        const pt = String(r['采样点位'] || '')
        return pt.includes(start) || pt.includes(end)
      }),
    }]
  }
  if (moduleKey === 'flow') {
    const { sectionMonitoringSnapshot } = await import('@/domain/flow')
    const confirmedFlow = rows.find((r) => r.status === '已确认')
    if (!confirmedFlow) return []
    const section = String(confirmedFlow['断面编号'] || '')
    sectionMonitoringSnapshot(section)
    return [{ moduleKey: 'summary', label: `断面 ${section} 综合监测`, columns: [], rows: [] }]
  }
  if (moduleKey === 'transfer') {
    const { buildSampleTrace } = await import('@/domain/transfer')
    const confirmedTransfer = rows.find((r) => r.status === '已确认')
    if (!confirmedTransfer) return []
    const sampleCode = String(confirmedTransfer['样品编号'] || '')
    const trace = buildSampleTrace(sampleCode)
    return [{ moduleKey: 'trace', label: `样品 ${sampleCode} 追溯链路 (${trace.totalTransferSteps}步流转)`, columns: [], rows: [] }]
  }
  if (moduleKey === 'handover') {
    const { handoverSummaryForPerson } = await import('@/domain/handover')
    const handover = rows[rows.length - 1]
    if (!handover) return []
    const person = String(handover['交班人员'] || '')
    const summary = handoverSummaryForPerson(person)
    return [{ moduleKey: 'summary', label: `交班汇总：待处理 ${summary.totalPendingItems} 项`, columns: [], rows: [] }]
  }
  return []
}

/** 执行动作后的跨模块副作用，返回看板提示。 */
export async function runCrossModuleSideEffect(moduleKey: string, action: string, row: EntryRow): Promise<string> {
  const notes: string[] = []

  if (moduleKey === 'water' && action === '提交确认') {
    const { submitWaterWithAlertCheck } = await import('@/domain/water')
    const { alert } = submitWaterWithAlertCheck(row)
    if (alert) notes.push(`自动生成超标报警 #${alert.id}`)
  }

  if (moduleKey === 'noise' && action === '提交确认') {
    const { checkNoiseAndAlert } = await import('@/domain/noise')
    const alert = checkNoiseAndAlert(row)
    if (alert) notes.push(`噪声超标，已生成报警 #${alert.id}`)
  }

  if (moduleKey === 'air' && action === '提交确认') {
    const { checkAirAndAlert } = await import('@/domain/air')
    const alert = checkAirAndAlert(row)
    if (alert) notes.push(`气体超标，已生成报警 #${alert.id}`)
  }

  if (moduleKey === 'calibration' && action === '完成核查') {
    const { checkCalibrationAndAlert, updateDeviceOnCalibration } = await import('@/domain/calibration')
    const alert = checkCalibrationAndAlert(row)
    if (alert) notes.push(`核查异常，已生成报警 #${alert.id}`)
    const { message } = updateDeviceOnCalibration(row)
    notes.push(message)
  }

  if (moduleKey === 'lab' && action === '生成报告') {
    const { createAuditForLabReport } = await import('@/domain/lab')
    const audit = createAuditForLabReport(row)
    if (audit) notes.push(`已生成审核任务 #${audit.id}`)
  }

  if (moduleKey === 'monthly' && action === '提交月报') {
    const { createAuditOnMonthlyConfirm } = await import('@/domain/monthly')
    const audit = createAuditOnMonthlyConfirm(row)
    if (audit) notes.push(`已生成审核任务 #${audit.id}`)
  }

  if (moduleKey === 'alert' && action === '发出报警') {
    const { createHandoverOnAlertConfirm } = await import('@/domain/alert')
    const todo = createHandoverOnAlertConfirm(row)
    if (todo) notes.push(`已生成交班待办 #${todo.id}`)
  }

  if (moduleKey === 'transfer' && action === '提交确认') {
    const { suggestCalibrationForSample } = await import('@/domain/transfer')
    const sampleCode = String(row['样品编号'] || '')
    const cal = suggestCalibrationForSample(sampleCode)
    if (cal) notes.push(`建议标样核查 #${cal.id}`)
  }

  if (moduleKey === 'device' && action === '提交确认') {
    const { createHandoverTodoForOverdueDevice } = await import('@/domain/device')
    const todo = createHandoverTodoForOverdueDevice(row)
    if (todo) {
      const kind = String(todo['附注'] || '').includes('事项类型：核查日期') ? '待核查日期' : '按实际日期维护'
      notes.push(`已生成交班待办 #${todo.id}（${kind}）`)
    }
  }

  if (moduleKey === 'audit' && action === '提交审核') {
    const { rejectAuditAndRevert } = await import('@/domain/audit')
    const { revertCount } = rejectAuditAndRevert(row)
    if (revertCount > 0) notes.push(`审核不通过，已撤回 ${revertCount} 条关联记录`)
  }

  if (moduleKey === 'handover' && action === '确认交班') {
    const { generateHandoverPatrolReminder } = await import('@/domain/handover')
    const { message } = generateHandoverPatrolReminder(row)
    notes.push(message)
  }

  return notes.join('；')
}
