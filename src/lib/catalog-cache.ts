import 'server-only'
import { revalidatePath, revalidateTag } from 'next/cache'

export const CATALOG_TAG = 'discovery-catalog'

// The home catalog is cached by tag. Clear it when a listing, creator or category changes.
export function invalidateCatalog() {
  revalidateTag(CATALOG_TAG, 'max')
  revalidatePath('/')
}
