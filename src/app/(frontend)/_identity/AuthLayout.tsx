import Image from 'next/image'
import { cn } from '@/lib/cn'
import type { ReactNode } from 'react'
import styles from './identity.module.css'

/** Split layout for sign-in, recovery and guest order lookup. The form comes
 *  first in the DOM; the image rail is purely decorative and hidden on small screens. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className={cn('wrap page', styles.frame)}>
      <div className={styles.authGrid}>
        <div className={cn('panel stack', styles.card)}>{children}</div>
        <aside className={styles.promo} aria-hidden="true">
          <figure className={styles.promoFigure}>
            <Image src="/clay/reading.webp" alt="" width={1200} height={900} unoptimized />
          </figure>
        </aside>
      </div>
    </main>
  )
}
