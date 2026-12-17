import assert from 'node:assert/strict'

export async function checkRole(role, statusFor) {
  assert.ok(['admin', 'creator', 'reader'].includes(role))
  for (const [resource, required] of [['/admin/reviews', 'admin'], ['/creator/dashboard', 'creator']]) {
    const expected = role === required ? 200 : 403
    assert.equal(await statusFor(resource, expected), expected, `${role} ${resource}`)
  }
}
