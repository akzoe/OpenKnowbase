import type { ReactNode } from 'react'

export const metadata = {
  description: '每个人的随身知识库。独立创作者按主题整理笔记。你可以先读公开笔记，再决定是否订阅。',
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children
}
