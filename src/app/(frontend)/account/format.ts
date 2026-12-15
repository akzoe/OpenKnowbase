const date = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function beijingTime(iso: string) {
  return date.format(Date.parse(iso))
}

export function price(fen: number) {
  return `¥${(fen / 100).toFixed(2)}`
}
