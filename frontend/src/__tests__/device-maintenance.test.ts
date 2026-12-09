import { beforeEach, describe, expect, it } from 'vitest'

import { allRows, saveRows } from '@/data/local-store'
import { SEED_ROWS } from '@/data/seed'
import type { EntryRow } from '@/data/types'
import { inspectMaintenanceDate, isMaintenanceOverdue, validateDeviceValues } from '@/domain/device-date'
import {
  buildDeviceMaintenanceView,
  buildMaintenanceLedger,
  createHandoverTodoForOverdueDevice,
} from '@/domain/device'
import { buildHandoverLedger } from '@/domain/handover'
import { handoverActionGuard } from '@/domain/handover-task'

function resetAll() {
  for (const [key, rows] of Object.entries(SEED_ROWS)) {
    saveRows(key, rows.map((row) => ({ ...row })))
  }
}

function deviceRow(overrides: Partial<EntryRow>): EntryRow {
  return {
    id: 501,
    status: '已确认',
    pending: false,
    abnormal: false,
    设备编号: 'MT-77',
    校准日期: '2026-01-10',
    下次维护: '待补录',
    登记编号: 'MT-77-REG',
    负责人: '张工',
    生效版本: 'v1',
    附注: '',
    ...overrides,
  }
}

function addDevice(row: EntryRow) {
  saveRows('device', [...allRows()['device'], row])
}

function addCalibration(overrides: Partial<EntryRow>) {
  const rows = allRows()['calibration']
  saveRows('calibration', [
    ...rows,
    {
      id: Math.max(0, ...rows.map((r) => Number(r.id) || 0)) + 1,
      status: '已确认',
      pending: false,
      abnormal: false,
      标样编号: 'CALI-MT-77-1',
      标样浓度: '100mg/L',
      核查结果: '合格',
      登记编号: 'CALI-77-REG',
      负责人: '质控员',
      生效版本: 'v1',
      附注: '原设备校准凭据 2025-11-20',
      ...overrides,
    },
  ])
}

function handoverCount() {
  return allRows()['handover'].length
}

beforeEach(() => resetAll())

describe('维护日期核验', () => {
  it('真实日期可以按日判断是否到期', () => {
    expect(inspectMaintenanceDate('2025-01-15').status).toBe('有效')
    expect(inspectMaintenanceDate('2025-01-15').overdue).toBe(true)
    expect(inspectMaintenanceDate('2099-12-31').overdue).toBe(false)
  })

  it('「待补录」被识别为待补录而不是有效日期', () => {
    const check = inspectMaintenanceDate('待补录')
    expect(check.status).toBe('待补录')
    expect(check.iso).toBeNull()
    expect(check.overdue).toBeNull()
    expect(check.reason).toContain('待补录')
  })

  it('非法日期不会被当成已到期', () => {
    expect(inspectMaintenanceDate('2026-02-30').status).toBe('无法识别')
    expect(isMaintenanceOverdue(deviceRow({ 下次维护: '2026-02-30' }))).toBe(false)
    expect(isMaintenanceOverdue(deviceRow({ 下次维护: '待补录' }))).toBe(false)
  })

  it('登记校验允许待补录、拒绝无法识别的日期', () => {
    expect(validateDeviceValues({ 设备编号: 'MT-77', 校准日期: '2026-01-01', 下次维护: '待补录' })).toEqual([])
    expect(validateDeviceValues({ 设备编号: 'MT-77', 校准日期: '2026-01-01', 下次维护: '随便' }).length).toBeGreaterThan(0)
  })
})

describe('设备详情与交班台账一致', () => {
  it('待补录且无可核验凭据时只生成核查日期事项，不写有效日期', () => {
    addDevice(deviceRow({}))
    const todo = createHandoverTodoForOverdueDevice(deviceRow({}))
    expect(todo).not.toBeNull()
    expect(String(todo?.['待办事项'])).toContain('核查日期')
    expect(String(todo?.['待办事项'])).toContain('待核验')
    expect(String(todo?.['待办事项'])).not.toContain('维护日期：20')
    expect(String(todo?.['附注'])).toContain('事项类型：核查日期')
    expect(buildDeviceMaintenanceView(deviceRow({})).ledger.taskKind).toBe('核查日期')
    const ledger = buildHandoverLedger().find((row) => row.id === Number(todo?.id))
    expect(ledger?.taskKind).toBe('核查日期')
    expect(ledger?.currentCheck).toBe('待补录')
  })

  it('存在可核验校准凭据时恢复到期事实并按实际日期派维护', () => {
    addCalibration({})
    addDevice(deviceRow({}))
    const view = buildDeviceMaintenanceView(deviceRow({}))
    expect(view.ledger.verdict).toBe('实际到期')
    expect(view.ledger.recoveredDate).toBe('2025-11-20')
    const todo = createHandoverTodoForOverdueDevice(deviceRow({}))
    expect(String(todo?.['附注'])).toContain('事项类型：实际维护')
    expect(String(todo?.['附注'])).toContain('凭据来源')
    expect(String(todo?.['待办事项'])).toContain('2025-11-20')
  })

  it('未确认或不合格的核查记录不能作为校准凭据', () => {
    addCalibration({ status: '草稿' })
    expect(buildMaintenanceLedger(deviceRow({})).taskKind).toBe('核查日期')
    saveRows('calibration', [])
    addCalibration({ 核查结果: '不合格' })
    expect(buildMaintenanceLedger(deviceRow({})).taskKind).toBe('核查日期')
  })

  it('设备详情与交班台账对同一设备给出同样的可办结论', () => {
    addCalibration({})
    addDevice(deviceRow({}))
    const todo = createHandoverTodoForOverdueDevice(deviceRow({}))
    const deviceTask = buildMaintenanceLedger(deviceRow({})).taskKind
    const handoverTask = buildHandoverLedger().find((row) => row.id === Number(todo?.id))?.taskKind
    expect(deviceTask).toBe('实际维护')
    expect(handoverTask).toBe('实际维护')
  })
})

describe('待到期的另一台设备', () => {
  it('未来维护日期不生成超期任务', () => {
    const future = deviceRow({ id: 502, 设备编号: 'MT-99', 下次维护: '2099-06-01', 登记编号: 'MT-99-REG' })
    addDevice(future)
    const before = handoverCount()
    expect(createHandoverTodoForOverdueDevice(future)).toBeNull()
    expect(handoverCount()).toBe(before)
    expect(buildMaintenanceLedger(future).verdict).toBe('尚未到期')
  })
})

describe('重复执行去重', () => {
  it('同一设备的同一维护周期不会生成第二份待办', () => {
    addDevice(deviceRow({ 下次维护: '2025-01-15' }))
    const first = createHandoverTodoForOverdueDevice(deviceRow({ 下次维护: '2025-01-15' }))
    expect(first).not.toBeNull()
    const second = createHandoverTodoForOverdueDevice(deviceRow({ 下次维护: '2025-01-15' }))
    expect(second).toBeNull()
    expect(buildHandoverLedger().filter((row) => String(row.task).includes('MT-77')).length).toBe(1)
  })

  it('已有同设备旧待办时不再重复派发', () => {
    saveRows('handover', [
      ...allRows()['handover'],
      { id: 90, status: '草稿', pending: true, abnormal: true, 交班人员: '张工', 接班人员: '维护班组', 待办事项: '设备 MT-77 已过期未维护', 登记编号: 'HAND-0090', 负责人: '张工', 生效版本: 'v1', 附注: '由设备#501自动生成' },
    ])
    addDevice(deviceRow({ 下次维护: '2025-01-15' }))
    expect(createHandoverTodoForOverdueDevice(deviceRow({ 下次维护: '2025-01-15' }))).toBeNull()
  })
})

describe('交班动作约束', () => {
  it('核查日期事项不能按实际日期领取维护', () => {
    const verifyRow = { 附注: '事项类型：核查日期', 待办事项: '请下一班核查日期' }
    expect(handoverActionGuard(verifyRow, '领取维护')).toContain('核对日期')
    expect(handoverActionGuard(verifyRow, '核对日期')).toBeNull()
  })

  it('实际维护事项无需再做日期核验', () => {
    const maintainRow = { 附注: '事项类型：实际维护', 待办事项: '按实际日期领取维护' }
    expect(handoverActionGuard(maintainRow, '核对日期')).toContain('无需')
    expect(handoverActionGuard(maintainRow, '领取维护')).toBeNull()
  })

  it('旧版已办待办仍可兼容交班确认', () => {
    expect(handoverActionGuard({ 附注: '', 待办事项: '班次交班样例1' }, '确认交班')).toBeNull()
  })
})
