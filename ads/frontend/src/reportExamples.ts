// Read-only training aggregates, separate from the delivery API, real ledger and approvals.
// Each integer amount uses the same millionths-of-a-yuan unit as DashboardDao.
const placements = [
  ['news', 'NEWS_FEED', 212],
  ['news', 'NEWS_BOTTOM', 103],
  ['reels', 'REELS_CARD', 242],
] as const

export function reportExamples(days: number, media: string, plan: string | number, today = new Date()) {
  const rows = []
  for (let age = Math.min(days, 30) - 1; age >= 0; age--) {
    const date = new Date(today)
    date.setDate(date.getDate() - age)
    const day = [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-')
    const weekend = date.getDay() === 0 || date.getDay() === 6
    for (const [site, slot, base] of placements) {
      if (media && media !== site) continue
      for (let campaign = 1; campaign <= 4; campaign++) {
        if (plan && Number(plan) !== campaign) continue
        const wave = 1 + 0.16 * Math.sin((age + campaign) / 2) + (weekend ? 0.22 : 0)
        const requests = Math.round((base + (age*71 + campaign*47 + base) % 89) * wave * (1 - age / 115))
        const filled = Math.floor(requests * (0.83 + ((age + campaign + base) % 13)/100))
        const displays = Math.floor(filled * 0.96)
        const views = Math.floor(displays * ((site === 'reels' ? 0.74 : 0.58) + (age*3 + campaign) % 11 / 100))
        const clicks = Math.floor(views * (0.026 + ((base + age*5 + campaign*3) % 25) / 1000))
        const amount = campaign <= 2 ? clicks*500000 : views*10000
        const fee = amount / 5
        rows.push({ day, site, slot, campaign, requests, filled, displays, views, clicks, matchedClicks:clicks,
          matchedViews:views, amount, fee, income:amount-fee })
      }
    }
  }
  return rows
}
