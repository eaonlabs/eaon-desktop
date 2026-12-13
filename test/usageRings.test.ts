import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_RINGS, ringTarget, toggleRing } from '@shared/providerUsage'
import { cursorPlan } from '../src/main/features/providerUsage/readers'

/**
 * The plan rings: what a ring names (a provider, or one account of a CLI),
 * picking up to two, and the plan Cursor's ring and card show.
 */

test('a ring names a provider, which follows the account in use, or one account of it', () => {
  assert.deepEqual(ringTarget('claude'), { provider: 'claude', account: null })
  assert.deepEqual(ringTarget('claude:a1b2c3d4'), { provider: 'claude', account: 'a1b2c3d4' })
  assert.deepEqual(ringTarget('codex:default'), { provider: 'codex', account: 'default' })
  assert.deepEqual(ringTarget('cursor'), { provider: 'cursor', account: null })
  assert.equal(ringTarget('nonsense'), null)
  assert.equal(ringTarget('nonsense:x'), null)
})

test('up to two rings: a third replaces the oldest, turning one off keeps the order', () => {
  assert.equal(MAX_RINGS, 2)
  assert.deepEqual(toggleRing(['codex', 'claude'], 'claude:work', true), ['claude', 'claude:work'])
  assert.deepEqual(toggleRing(['codex', 'claude'], 'codex', false), ['claude'])
  assert.deepEqual(toggleRing(['claude'], 'claude', true), ['claude'], 'turning on what is on changes nothing')
  assert.deepEqual(toggleRing([], 'cursor', true), ['cursor'])
})

test('Cursor’s plan comes from its server profile: its membership, and a team seat over a free own plan', () => {
  assert.equal(cursorPlan({ membershipType: 'pro', subscriptionStatus: 'active' }), 'Pro')
  assert.equal(cursorPlan({ membershipType: 'ultra', subscriptionStatus: 'active' }), 'Ultra')
  assert.equal(cursorPlan({ membershipType: 'pro_plus', subscriptionStatus: 'active' }), 'Pro+')
  // On a team: the person's own subscription is free or cancelled, the seat is what they have.
  assert.equal(cursorPlan({ membershipType: 'free', subscriptionStatus: 'canceled', isTeamMember: true, teamMembershipType: 'enterprise' }), 'Enterprise')
  assert.equal(cursorPlan({ membershipType: 'free', isTeamMember: true }), 'Teams')
  assert.equal(cursorPlan({ membershipType: 'free_trial', daysRemainingOnTrial: 9 }), 'Pro trial')
  assert.equal(cursorPlan({ membershipType: 'pro', subscriptionStatus: 'canceled' }), 'Pro', 'the membership is what counts, not an old subscription’s status')
  assert.equal(cursorPlan({ membershipType: 'free' }), 'Free')
  assert.equal(cursorPlan({ individualMembershipType: 'pro' }), 'Pro', 'the older field name')
  assert.equal(cursorPlan({}), null, 'no plan named: the cached one stands')
  assert.equal(cursorPlan('nonsense'), null)
})
