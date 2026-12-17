const options: Intl.DateTimeFormatOptions = {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
}
const date = new Intl.DateTimeFormat('en-US', options)
const adminDate = new Intl.DateTimeFormat('zh-CN', options)

export function beijingTime(iso: string, admin = false) {
  return (admin ? adminDate : date).format(Date.parse(iso))
}

export function price(fen: number) {
  return `¥${(fen / 100).toFixed(2)}`
}
