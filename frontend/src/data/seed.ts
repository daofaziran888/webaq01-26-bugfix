import { MODULES } from './modules'
import type { EntryRow } from './types'

// 示例数据：首次打开时播种，之后浏览器里的改动优先，重置才会回到这份。
// 54 条示例记录字段结构固定，这里只登记每类样例的编号前缀和日期列，
// 播种时按模块字段清单展开，避免把大段重复文本写进首屏脚本。

const STATUSES = ['草稿', '待确认', '已确认'] as const
const STATUS_FLAGS = [
  { pending: true, abnormal: false },
  { pending: true, abnormal: true },
  { pending: false, abnormal: false },
]

// [模块, 样例文本, 登记编号前缀, 带编号字段及前缀, 日期字段]
const SAMPLE_SPECS: Array<[string, string, string, Array<[string, string]>, string[]]> = [
  ['station', '监测站点样例', 'STAT-', [['站点编号', 'STAT-']], []],
  ['water', '水质记录样例', 'WATE-', [], []],
  ['noise', '噪声监测样例', 'NOIS-', [], ['监测时段']],
  ['air', '气体分析样例', 'AIR-', [], []],
  ['soil', '土壤检测样例', 'SOIL-', [['采样编号', 'SOIL-']], []],
  ['patrol', '巡查路径样例', 'PATR-', [['起点编号', 'PATR-'], ['终点编号', 'PATR-']], []],
  ['device', '监测设备样例', 'DEVI-', [['设备编号', 'DEVI-']], ['校准日期']],
  ['lab', '分析报告样例', 'LAB-', [['样本编号', 'LAB-']], []],
  ['photo', '现场照片样例', 'PHOT-', [], ['拍摄时段']],
  ['flow', '流量测定样例', 'FLOW-', [['断面编号', 'FLOW-']], []],
  ['plankton', '浮游生物样例', 'PLAN-', [['采样编号', 'PLAN-']], []],
  ['sediment', '底泥记录样例', 'SEDI-', [['断面编号', 'SEDI-']], []],
  ['alert', '超标报警样例', 'ALER-', [], []],
  ['transfer', '样品流转样例', 'TRAN-', [['样品编号', 'SAMPLE-']], ['送样日期']],
  ['calibration', '标样核查样例', 'CALI-', [['标样编号', 'CALI-']], []],
  ['monthly', '监测月报样例', 'MONT-', [], []],
  ['handover', '班次交班样例', 'HAND-', [], []],
  ['audit', '数据审核样例', 'AUDI-', [['审核编号', 'AUDI-']], ['审核日期']],
]

const FIELDS_BY_KEY = new Map(MODULES.map((item) => [item.key, item.fields]))

function serial(prefix: string, index: number): string {
  return `${prefix}${String(index).padStart(4, '0')}`
}

function buildRows(): Record<string, EntryRow[]> {
  const result: Record<string, EntryRow[]> = {}
  for (const [key, sample, codePrefix, codeFields, dateFields] of SAMPLE_SPECS) {
    const fields = FIELDS_BY_KEY.get(key) ?? []
    const codeFieldMap = new Map(codeFields)
    result[key] = [1, 2, 3].map((index) => {
      const row: EntryRow = {
        id: index,
        status: STATUSES[index - 1],
        pending: STATUS_FLAGS[index - 1].pending,
        abnormal: STATUS_FLAGS[index - 1].abnormal,
      }
      for (const field of fields) {
        if (field === '登记编号' || codeFieldMap.has(field)) {
          row[field] = serial(codeFieldMap.get(field) ?? codePrefix, index)
        } else if (dateFields.includes(field)) {
          row[field] = `2026-09-0${index}`
        } else {
          row[field] = `${sample}${index}`
        }
      }
      return row
    })
  }
  return result
}

export const SEED_ROWS: Record<string, EntryRow[]> = buildRows()
