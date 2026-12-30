<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { init, use, type ECharts } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])

const props = defineProps<{
  rows: Record<string, any>[]
  config: { keys: string[]; labels: string[]; color: string }
  money: boolean
}>()

const el = ref<HTMLDivElement>()
let chart: ECharts | null = null
let resize: ResizeObserver | null = null
let lastNarrow: boolean | null = null

function hexAlpha(color: string, alphaHex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}${alphaHex}` : color
}

const primaryKey = computed(() => props.config.keys[0] || '')

function rawVal(row: Record<string, any>, key: string): number {
  const v = Number(row?.[key] || 0)
  return props.money ? v / 1e6 : v
}

function formatNum(val: number): string {
  if (props.money) {
    return '¥' + val.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
  return Math.round(val).toLocaleString('zh-CN')
}

function formatAxisVal(val: number): string {
  if (props.money) {
    if (val >= 10000) return '¥' + (val / 10000).toFixed(1) + '万'
    return '¥' + (Number.isInteger(val) ? String(val) : val.toFixed(1))
  }
  if (val >= 10000) return (val / 10000).toFixed(1) + '万'
  return String(val)
}

const summary = computed(() => {
  const k = primaryKey.value
  const list = props.rows || []
  if (!k || list.length === 0) {
    return { total: formatNum(0), avg: formatNum(0), peak: formatNum(0), peakDate: '' }
  }
  const vals = list.map((r) => rawVal(r, k))
  const total = vals.reduce((a, b) => a + b, 0)
  const avg = total / vals.length
  let peakIdx = 0
  for (let i = 1; i < vals.length; i++) {
    if (vals[i] > vals[peakIdx]) peakIdx = i
  }
  const peakRow = list[peakIdx]
  return {
    total: formatNum(total),
    avg: formatNum(avg),
    peak: formatNum(vals[peakIdx]),
    peakDate: peakRow?.date ? String(peakRow.date).slice(5).replace('-', '/') : ''
  }
})

function escapeHtml(text: string): string {
  return String(text).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch)
  )
}

function draw() {
  if (!chart || !el.value) return
  const rows = props.rows || []
  const singleDay = rows.length <= 1
  const narrow = el.value.clientWidth > 0 && el.value.clientWidth < 430
  lastNarrow = narrow
  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const colors = [props.config.color, '#0ea58a']
  const dates = rows.map((x) => (x.date ? String(x.date).slice(5).replace('-', '/') : ''))
  const fullDates = rows.map((x) => String(x.date || ''))

  const seriesData = props.config.keys.map((k, i) => {
    const color = colors[i] || '#2554f0'
    const data = rows.map((x) => {
      const v = rawVal(x, k)
      return props.money ? Number(v.toFixed(4)) : v
    })

    if (singleDay) {
      return {
        name: props.config.labels[i],
        type: 'bar',
        barMaxWidth: 42,
        barGap: '28%',
        itemStyle: {
          color,
          borderRadius: [7, 7, 0, 0]
        },
        label: {
          show: true,
          position: 'top',
          color: '#3b4a66',
          fontSize: 12,
          fontWeight: 600,
          formatter: (p: any) => formatNum(Number(p.value || 0))
        },
        data
      }
    }

    return {
      name: props.config.labels[i],
      type: 'line',
      smooth: 0.28,
      symbol: 'circle',
      symbolSize: rows.length <= 10 ? 6 : 5,
      showSymbol: rows.length <= 10,
      emphasis: {
        focus: 'series',
        scale: true,
        itemStyle: {
          borderColor: '#ffffff',
          borderWidth: 2.5,
          shadowBlur: 10,
          shadowColor: hexAlpha(color, '55')
        }
      },
      lineStyle: {
        width: i === 0 ? 2.6 : 2,
        type: 'solid'
      },
      areaStyle: {
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: hexAlpha(color, i === 0 ? '2b' : '18') },
            { offset: 1, color: hexAlpha(color, '02') }
          ]
        }
      },
      data
    }
  })

  chart.setOption(
    {
      animation: !reducedMotion,
      animationDuration: reducedMotion ? 0 : 320,
      color: colors,
      grid: {
        left: narrow ? 4 : 8,
        right: narrow ? 22 : 24,
        top: 40,
        bottom: 4,
        containLabel: true
      },
      legend: {
        left: 0,
        top: 2,
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        itemGap: narrow ? 14 : 22,
        textStyle: {
          color: '#475569',
          fontSize: 12.5,
          fontWeight: 500
        }
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: '#0f1b33',
        borderColor: 'rgba(148, 179, 232, 0.2)',
        borderWidth: 1,
        padding: [10, 14],
        textStyle: {
          color: '#f8fafc',
          fontSize: 12.5
        },
        axisPointer: {
          type: singleDay ? 'shadow' : 'line',
          lineStyle: {
            color: '#94a3b8',
            width: 1,
            type: 'dashed'
          },
          shadowStyle: {
            color: 'rgba(37, 84, 240, 0.06)'
          }
        },
        formatter: (params: any) => {
          const items = Array.isArray(params) ? params : [params]
          if (!items.length) return ''
          const idx = items[0].dataIndex ?? 0
          const dateLabel = escapeHtml(fullDates[idx] || dates[idx] || '')
          const lines = items.map((it: any) => {
            const val = formatNum(Number(it.value || 0))
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;margin-top:5px;">
              <span style="display:inline-flex;align-items:center;gap:6px;color:#cbd5e1;">
                <i style="width:7px;height:7px;border-radius:50%;background:${escapeHtml(it.color || '#2554f0')};display:inline-block;"></i>
                ${escapeHtml(it.seriesName || '')}
              </span>
              <strong style="font-variant-numeric:tabular-nums;color:#fff;">${escapeHtml(val)}</strong>
            </div>`
          })
          // 真实双指标比率（如有效曝光/展示、填充/请求）
          let ratioLine = ''
          if (items.length === 2 && !props.money) {
            const first = Number(items[0].value || 0)
            const second = Number(items[1].value || 0)
            const k0 = props.config.keys[0]
            if (k0 === 'views' && second > 0) {
              const rate = ((first / second) * 100).toFixed(1)
              ratioLine = `<div style="margin-top:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.12);display:flex;justify-content:space-between;gap:16px;color:#93c5fd;font-size:12px;"><span>当日曝光转化</span><strong>${rate}%</strong></div>`
            } else if (k0 === 'requests' && first > 0) {
              const rate = ((second / first) * 100).toFixed(1)
              ratioLine = `<div style="margin-top:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.12);display:flex;justify-content:space-between;gap:16px;color:#6ee7b7;font-size:12px;"><span>当日填充率</span><strong>${rate}%</strong></div>`
            }
          }
          return `<div style="min-width:154px;">
            <div style="font-size:11.5px;color:#94a3b8;font-weight:600;margin-bottom:2px;">${dateLabel}</div>
            ${lines.join('')}
            ${ratioLine}
          </div>`
        }
      },
      xAxis: {
        type: 'category',
        boundaryGap: singleDay,
        data: dates,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: '#e4e9f2' } },
        axisLabel: {
          color: '#7a89a3',
          fontSize: 11.5,
          margin: 12,
          hideOverlap: true
        }
      },
      yAxis: {
        type: 'value',
        minInterval: props.money ? 0 : 1,
        splitNumber: 4,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#7a89a3',
          fontSize: 11.5,
          formatter: (v: number) => formatAxisVal(v)
        },
        splitLine: {
          lineStyle: {
            color: '#edf1f7',
            type: 'dashed'
          }
        }
      },
      series: seriesData
    },
    { replaceMerge: ['series'] }
  )
}

onMounted(() => {
  if (!el.value) return
  chart = init(el.value, undefined, { renderer: 'canvas' })
  draw()
  resize = new ResizeObserver(() => {
    if (!el.value || !chart) return
    chart.resize()
    const isNarrow = el.value.clientWidth > 0 && el.value.clientWidth < 430
    if (lastNarrow !== null && isNarrow !== lastNarrow) {
      draw()
    }
  })
  resize.observe(el.value)
})

watch(() => [props.rows, props.config, props.money], draw, { deep: true })

onBeforeUnmount(() => {
  resize?.disconnect()
  chart?.dispose()
  chart = null
})
</script>

<template>
  <div class="trend-box">
    <div class="trend-summary" aria-label="趋势区间摘要">
      <div class="ts-item">
        <span class="ts-label">
          <i class="ts-dot" :style="{ background: config.color }"></i>
          {{ config.labels[0] }}合计
        </span>
        <strong class="ts-val">{{ summary.total }}</strong>
      </div>
      <div v-if="rows.length > 1" class="ts-item">
        <span class="ts-label">日均水平</span>
        <strong class="ts-val">{{ summary.avg }}</strong>
      </div>
      <div v-if="rows.length > 1" class="ts-item">
        <span class="ts-label">单日峰值{{ summary.peakDate ? ' · ' + summary.peakDate : '' }}</span>
        <strong class="ts-val">{{ summary.peak }}</strong>
      </div>
    </div>

    <div
      ref="el"
      class="trend-canvas"
      role="img"
      :aria-label="config.labels.join('与') + '趋势'"
    ></div>
  </div>
</template>

<style scoped>
.trend-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.trend-summary {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
  padding: 9px 12px;
  border-radius: 10px;
  background: #f8fafd;
  border: 1px solid #edf1f7;
}

.ts-item {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  font-size: 12px;
}

.ts-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #66758f;
  font-weight: 500;
}

.ts-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
  flex: none;
}

.ts-val {
  font-size: 13.5px;
  font-weight: 700;
  color: #0f1b33;
  font-variant-numeric: tabular-nums;
}

.trend-canvas {
  height: 236px;
  width: 100%;
  min-width: 0;
}

@media (max-width: 740px) {
  .trend-summary {
    gap: 8px 14px;
    padding: 8px 10px;
  }
  .trend-canvas {
    height: 212px;
  }
}
</style>
