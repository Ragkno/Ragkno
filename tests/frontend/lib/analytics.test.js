// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  analyticsConfig,
  identifyUser,
  loadAnalytics,
  resetAnalyticsForTests,
  trackGoal,
} from '../../../frontend/src/lib/analytics.js'

const env = {
  VITE_MINILYTICS_SITE_ID: '0t4g2y3w0e2n6t4o',
  VITE_MINILYTICS_HOST: 'https://minilytics.example.com',
}

function scriptTag() {
  return document.querySelector('script[data-ragkno-analytics]')
}

describe('Minilytics analytics', () => {
  beforeEach(() => {
    resetAnalyticsForTests()
    document.head.innerHTML = ''
    delete window.minilytics
  })

  afterEach(() => {
    delete window.minilytics
  })

  it('stays off unless both build variables are valid', () => {
    expect(analyticsConfig({})).toBeNull()
    expect(analyticsConfig({ VITE_MINILYTICS_SITE_ID: 'abc12345' })).toBeNull()
    expect(analyticsConfig({ ...env, VITE_MINILYTICS_HOST: 'http://minilytics.example.com' })).toBeNull()
    expect(analyticsConfig({ ...env, VITE_MINILYTICS_HOST: 'not a url' })).toBeNull()
    expect(analyticsConfig({ ...env, VITE_MINILYTICS_SITE_ID: 'bad id"><script>' })).toBeNull()
    expect(loadAnalytics({ env: {} })).toBe(false)
    expect(scriptTag()).toBeNull()
  })

  it('injects one deferred script with the site id', () => {
    expect(loadAnalytics({ env: { ...env, VITE_MINILYTICS_HOST: 'https://minilytics.example.com/some/path' } })).toBe(true)
    expect(loadAnalytics({ env })).toBe(true)

    const scripts = document.querySelectorAll('script[data-ragkno-analytics]')
    expect(scripts).toHaveLength(1)
    expect(scripts[0].src).toBe('https://minilytics.example.com/js/script.js')
    expect(scripts[0].getAttribute('data-website-id')).toBe('0t4g2y3w0e2n6t4o')
    expect(scripts[0].defer).toBe(true)
  })

  it('queues calls until the script loads, then replays them', () => {
    loadAnalytics({ env })
    trackGoal('signup', { method: 'password' })
    identifyUser({ id: 'user-123', email: 'alice@example.com', name: 'Alice' })

    const tracker = vi.fn()
    window.minilytics = tracker
    scriptTag().dispatchEvent(new Event('load'))

    expect(tracker.mock.calls).toEqual([
      ['goal', 'signup', { method: 'password' }],
      ['identify', { user_id: 'user-123' }],
    ])

    trackGoal('question_asked')
    expect(tracker).toHaveBeenLastCalledWith('goal', 'question_asked')
  })

  it('never sends email or name, and ignores signed-out users', () => {
    loadAnalytics({ env })
    const tracker = vi.fn()
    window.minilytics = tracker
    scriptTag().dispatchEvent(new Event('load'))

    identifyUser(null)
    identifyUser({ email: 'no-id@example.com' })
    identifyUser({ id: 42, email: 'bob@example.com', name: 'Bob' })

    expect(tracker.mock.calls).toEqual([['identify', { user_id: '42' }]])
  })

  it('swallows tracker failures', () => {
    loadAnalytics({ env })
    window.minilytics = () => { throw new Error('blocked') }
    scriptTag().dispatchEvent(new Event('load'))

    expect(() => trackGoal('document_upload', { files: 1 })).not.toThrow()
  })
})
