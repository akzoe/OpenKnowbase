import * as migration_20260918_151419_initial from './20260918_151419_initial'
import * as migration_20261214_095900_domain from './20261214_095900_domain'
import * as migration_20261214_100001_subsites from './20261214_100001_subsites'
import * as migration_20261214_101500_site_apis from './20261214_101500_site_apis'
import * as migration_20261214_120000_comments from './20261214_120000_comments'
import * as transactions from './20261216_160000_transactions'
import * as phone from './20261217_010000_phone'
import * as retries from './20261217_020000_retries'
import * as reconciliation from './20261217_030000_reconciliation'
import * as support from './20261217_040000_support'
import * as revenue from './20261217_050000_revenue'
import * as email from './20261218_010000_email'
import * as social from './20261218_020000_social'
import * as airwallex from './20261218_030000_airwallex'
import * as channel from './20261218_040000_channel'
import * as settlements from './20261218_050000_reconciliation'
import * as sections from './20261218_060000_kb_sections'
import * as library from './20261226_010000_reader_library'
import * as reconciliationLookup from './20261226_020000_reconciliation'
import * as publicSamples from './20261226_030000_public_samples'
import * as usersEmailNocase from './20261226_040000_users_email_nocase'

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
  { up: transactions.up, down: transactions.down, name: '20261216_160000_transactions' },
  { up: phone.up, down: phone.down, name: '20261217_010000_phone' },
  { up: retries.up, down: retries.down, name: '20261217_020000_retries' },
  { up: reconciliation.up, down: reconciliation.down, name: '20261217_030000_reconciliation' },
  { up: support.up, down: support.down, name: '20261217_040000_support' },
  { up: revenue.up, down: revenue.down, name: '20261217_050000_revenue' },
  { up: email.up, down: email.down, name: '20261218_010000_email' },
  { up: social.up, down: social.down, name: '20261218_020000_social' },
  { up: airwallex.up, down: airwallex.down, name: '20261218_030000_airwallex' },
  { up: channel.up, down: channel.down, name: '20261218_040000_channel' },
  { up: settlements.up, down: settlements.down, name: '20261218_050000_reconciliation' },
  { up: sections.up, down: sections.down, name: '20261218_060000_kb_sections' },
  { up: library.up, down: library.down, name: '20261226_010000_reader_library' },
  { up: reconciliationLookup.up, down: reconciliationLookup.down, name: '20261226_020000_reconciliation' },
  { up: publicSamples.up, down: publicSamples.down, name: '20261226_030000_public_samples' },
  { up: usersEmailNocase.up, down: usersEmailNocase.down, name: '20261226_040000_users_email_nocase' },
]
