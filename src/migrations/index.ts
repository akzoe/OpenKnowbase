import * as migration_20260918_151419_initial from './20260918_151419_initial'
import * as migration_20261214_095900_domain from './20261214_095900_domain'
import * as migration_20261214_100001_subsites from './20261214_100001_subsites'
import * as migration_20261214_101500_site_apis from './20261214_101500_site_apis'
import * as migration_20261214_120000_comments from './20261214_120000_comments'

export const migrations = [
  {
    up: migration_20260918_151419_initial.up,
    down: migration_20260918_151419_initial.down,
    name: '20260918_151419_initial',
  },
  {
    up: migration_20261214_095900_domain.up,
    down: migration_20261214_095900_domain.down,
    name: '20261214_095900_domain',
  },
  {
    up: migration_20261214_100001_subsites.up,
    down: migration_20261214_100001_subsites.down,
    name: '20261214_100001_subsites',
  },
  {
    up: migration_20261214_101500_site_apis.up,
    down: migration_20261214_101500_site_apis.down,
    name: '20261214_101500_site_apis',
  },
  {
    up: migration_20261214_120000_comments.up,
    down: migration_20261214_120000_comments.down,
    name: '20261214_120000_comments',
  },
]
