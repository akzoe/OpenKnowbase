import type { CollectionConfig, Field, NumberField } from 'payload'
import { privateAccess } from './access'

function money(name: string): NumberField {
  return {
    name,
    type: 'number',
    required: true,
    validate: (value: number | null | undefined) =>
      (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ||
      '金额须为非负整数，单位为分',
  }
}

function productFields(): Field[] {
  return [
    { name: 'title', type: 'text', required: true },
    { name: 'description', type: 'textarea', required: true },
    { name: 'category', type: 'text', required: true },
    money('price30'),
    money('price365'),
  ]
}

export const KnowledgeBases: CollectionConfig = {
  slug: 'knowledge-bases',
  typescript: { interface: 'KnowledgeBase' },
  access: privateAccess,
  admin: { useAsTitle: 'title' },
  fields: [
    ...productFields(),
    { name: 'creator', type: 'relationship', relationTo: 'users', required: true, index: true },
    {
      name: 'saleStatus',
      type: 'select',
      options: ['stopped', 'active'],
      required: true,
      defaultValue: 'stopped',
    },
    { name: 'saleBlocked', type: 'checkbox', required: true, defaultValue: false },
    { name: 'restricted', type: 'checkbox', required: true, defaultValue: false },
    { name: 'effectiveVersion', type: 'relationship', relationTo: 'product-versions' },
    { name: 'archivedAt', type: 'date' },
    { name: 'cover', type: 'text' },
    { name: 'draft', type: 'json' },
  ],
}

export const ProductVersions: CollectionConfig = {
  slug: 'product-versions',
  typescript: { interface: 'ProductVersion' },
  access: privateAccess,
  admin: { useAsTitle: 'title' },
  fields: [
    { name: 'base', type: 'relationship', relationTo: 'knowledge-bases', required: true, index: true },
    ...productFields(),
    {
      name: 'status',
      type: 'select',
      options: ['pending', 'approved', 'rejected'],
      required: true,
      defaultValue: 'pending',
      index: true,
    },
    { name: 'reason', type: 'text' },
  ],
}

export const Notes: CollectionConfig = {
  slug: 'notes',
  typescript: { interface: 'Note' },
  access: privateAccess,
  admin: { useAsTitle: 'title' },
  indexes: [{ fields: ['base', 'status', 'position'] }],
  fields: [
    { name: 'base', type: 'relationship', relationTo: 'knowledge-bases', required: true },
    { name: 'title', type: 'text', required: true },
    { name: 'summary', type: 'textarea', required: true },
    { name: 'body', type: 'textarea', required: true },
    { name: 'audience', type: 'select', options: ['public', 'members'], required: true },
    {
      name: 'status',
      type: 'select',
      options: ['draft', 'published', 'withdrawn'],
      required: true,
      defaultValue: 'draft',
    },
    { name: 'sectionId', type: 'number' },
    { name: 'position', type: 'number', required: true },
    { name: 'restricted', type: 'checkbox', required: true, defaultValue: false },
    { name: 'publishedAt', type: 'date' },
    { name: 'withdrawnAt', type: 'date' },
    { name: 'draft', type: 'json' },
  ],
}

export const Orders: CollectionConfig = {
  slug: 'orders',
  typescript: { interface: 'Order' },
  access: privateAccess,
  admin: { useAsTitle: 'reference' },
  fields: [
    { name: 'reference', type: 'text', unique: true, required: true },
    { name: 'buyer', type: 'relationship', relationTo: 'users', required: true, index: true },
    { name: 'base', type: 'relationship', relationTo: 'knowledge-bases', required: true, index: true },
    { name: 'title', type: 'text', required: true },
    { name: 'version', type: 'relationship', relationTo: 'product-versions', required: true },
    money('amount'),
    {
      name: 'termDays',
      type: 'number',
      required: true,
      validate: (value: number | null | undefined) =>
        value === 30 || value === 365 || '请选择 30 天或 365 天',
    },
    {
      name: 'status',
      type: 'select',
      options: ['pending', 'paid', 'cancelled', 'refunded'],
      required: true,
      defaultValue: 'pending',
    },
    { name: 'provider', type: 'text', required: true },
    { name: 'paidAt', type: 'date' },
  ],
}

export const Grants: CollectionConfig = {
  slug: 'grants',
  typescript: { interface: 'Grant' },
  access: privateAccess,
  indexes: [{ fields: ['buyer', 'base', 'endsAt'] }],
  fields: [
    { name: 'buyer', type: 'relationship', relationTo: 'users', required: true },
    { name: 'base', type: 'relationship', relationTo: 'knowledge-bases', required: true },
    { name: 'order', type: 'relationship', relationTo: 'orders', required: true, unique: true },
    { name: 'startsAt', type: 'date', required: true },
    { name: 'endsAt', type: 'date', required: true },
    { name: 'revokedAt', type: 'date' },
  ],
}

export const ReadingHistory: CollectionConfig = {
  slug: 'reading-history',
  typescript: { interface: 'ReadingHistory' },
  access: privateAccess,
  fields: [
    { name: 'reader', type: 'relationship', relationTo: 'users', required: true, index: true },
    { name: 'base', type: 'relationship', relationTo: 'knowledge-bases', required: true, index: true },
    { name: 'note', type: 'relationship', relationTo: 'notes', required: true },
    { name: 'openedAt', type: 'date', required: true },
    { name: 'key', type: 'text', required: true, unique: true },
  ],
}

export const AuditEvents: CollectionConfig = {
  slug: 'audit-events',
  typescript: { interface: 'AuditEvent' },
  access: privateAccess,
  fields: [
    { name: 'actor', type: 'relationship', relationTo: 'users', required: true, index: true },
    { name: 'action', type: 'text', required: true },
    { name: 'target', type: 'text', required: true },
    { name: 'reason', type: 'textarea' },
  ],
}
