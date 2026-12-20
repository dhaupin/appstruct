import { describe, it, expect } from 'vitest';
import { Escrow } from '../src/index';

describe('Escrow', () => {
  it('creates escrow', () => {
    const escrow = new Escrow();
    expect(escrow).toBeDefined();
  });
});

describe('Escrow approvals', () => {
  it('issues an id outside a browser (self is not defined in Node)', () => {
    const escrow = new Escrow();
    const id = escrow.requestApproval('delete', 'needs a human');
    expect(typeof id).toBe('string')
    expect(id.length).toBeGreaterThan(0)
    expect(escrow.isApproved(id)).toBe(false)
    expect(escrow.approve(id)).toBe(true)
    expect(escrow.isApproved(id)).toBe(true)
  })

  it('refuses an operation on the approval list', async () => {
    const escrow = new Escrow({ approvalRequired: ['delete'] })
    const check = escrow.beforeExecute({ agentId: 'a', operation: 'delete', cost: 1 })
    expect(check).toMatchObject({ allowed: false })
    await expect(
      escrow.execute({ agentId: 'a', operation: 'delete', cost: 1 }, async () => 'ran'),
    ).rejects.toThrow(/Approval required/)
  })
})
