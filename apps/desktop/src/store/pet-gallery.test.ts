import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $connectionsRegistry } from './connection-registry-state'
import { $petInfo, setPetInfo } from './pet'
import {
  $petGallery,
  $petGalleryError,
  $petGalleryStatus,
  adoptPet,
  findKnownGalleryPet,
  type GatewayRequest,
  loadPetGallery,
  removePet,
  resetPetGallery,
  setPetEnabled,
  setPetScale
} from './pet-gallery'
import { $petGenError, generateDrafts, resetPetGen } from './pet-generate'
import { $activeGatewayProfile, $newChatProfile, $newChatRoute, pinNewChatProfile } from './profile'
import { $selectedStoredSessionId, setConnection, setSessions } from './session'

function localGallery() {
  return {
    enabled: true,
    active: 'boba',
    pets: [{ slug: 'boba', displayName: 'Boba', installed: true }]
  }
}

describe('pet gallery pet.info sync', () => {
  beforeEach(() => {
    resetPetGallery()
    setPetInfo({ enabled: false })
  })

  afterEach(() => {
    resetPetGallery()
    setPetInfo({ enabled: false })
    vi.restoreAllMocks()
  })

  it('uses pet.info.meta and keeps the cached spritesheet when the revision is current', async () => {
    setPetInfo({
      enabled: true,
      slug: 'boba',
      displayName: 'Old Boba',
      scale: 0.33,
      spritesheetBase64: 'large-sprite-payload',
      spritesheetRevision: '100:2048',
      frameW: 192,
      frameH: 208
    })

    const requestMock = vi.fn(async (method: string) => {
      if (method === 'pet.gallery') {
        return localGallery()
      }

      if (method === 'pet.info.meta') {
        return {
          enabled: true,
          slug: 'boba',
          displayName: 'Boba',
          scale: 0.5,
          spritesheetRevision: '100:2048'
        }
      }

      if (method === 'pet.info') {
        throw new Error('full pet.info should not be called for an unchanged sprite')
      }

      throw new Error(`unexpected method: ${method}`)
    })

    const request = requestMock as unknown as GatewayRequest

    await loadPetGallery(request)

    const methods = requestMock.mock.calls.map(([method]) => method)
    expect(methods).toContain('pet.info.meta')
    expect(methods).not.toContain('pet.info')
    expect($petInfo.get()).toMatchObject({
      enabled: true,
      slug: 'boba',
      displayName: 'Boba',
      scale: 0.5,
      spritesheetBase64: 'large-sprite-payload',
      spritesheetRevision: '100:2048',
      frameW: 192,
      frameH: 208
    })
  })

  it('fetches full pet.info when metadata reports a new spritesheet revision', async () => {
    setPetInfo({
      enabled: true,
      slug: 'boba',
      displayName: 'Boba',
      scale: 0.33,
      spritesheetBase64: 'old-sprite-payload',
      spritesheetRevision: '100:2048'
    })

    const requestMock = vi.fn(async (method: string) => {
      if (method === 'pet.gallery') {
        return localGallery()
      }

      if (method === 'pet.info.meta') {
        return {
          enabled: true,
          slug: 'boba',
          displayName: 'Boba',
          scale: 0.33,
          spritesheetRevision: '101:4096'
        }
      }

      if (method === 'pet.info') {
        return {
          enabled: true,
          slug: 'boba',
          displayName: 'Boba',
          scale: 0.33,
          spritesheetBase64: 'new-sprite-payload',
          spritesheetRevision: '101:4096'
        }
      }

      throw new Error(`unexpected method: ${method}`)
    })

    const request = requestMock as unknown as GatewayRequest

    await loadPetGallery(request)

    const methods = requestMock.mock.calls.map(([method]) => method)
    expect(methods).toContain('pet.info.meta')
    expect(methods).toContain('pet.info')
    expect($petInfo.get().spritesheetBase64).toBe('new-sprite-payload')
    expect($petInfo.get().spritesheetRevision).toBe('101:4096')
  })

  it('falls back to full pet.info when an older gateway lacks metadata', async () => {
    const requestMock = vi.fn(async (method: string) => {
      if (method === 'pet.gallery') {
        return localGallery()
      }

      if (method === 'pet.info.meta') {
        throw new Error('JSON-RPC -32601: Method not found')
      }

      if (method === 'pet.info') {
        return {
          enabled: true,
          slug: 'boba',
          displayName: 'Boba from legacy gateway',
          scale: 0.4,
          spritesheetBase64: 'legacy-full-payload',
          spritesheetRevision: '99:1024'
        }
      }

      throw new Error(`unexpected method: ${method}`)
    })

    const request = requestMock as unknown as GatewayRequest

    await loadPetGallery(request)

    const methods = requestMock.mock.calls.map(([method]) => method)
    expect(methods).toContain('pet.info.meta')
    expect(methods).toContain('pet.info')
    expect($petInfo.get()).toMatchObject({
      enabled: true,
      slug: 'boba',
      displayName: 'Boba from legacy gateway',
      spritesheetBase64: 'legacy-full-payload',
      spritesheetRevision: '99:1024'
    })
  })

  it('keeps mutation sync on metadata when the selected pet sprite is unchanged', async () => {
    $petGallery.set(localGallery())
    setPetInfo({
      enabled: true,
      slug: 'boba',
      displayName: 'Boba',
      scale: 0.33,
      spritesheetBase64: 'large-sprite-payload',
      spritesheetRevision: '100:2048'
    })

    const requestMock = vi.fn(async (method: string) => {
      if (method === 'pet.select') {
        return { ok: true, slug: 'boba', displayName: 'Boba' }
      }

      if (method === 'pet.info.meta') {
        return {
          enabled: true,
          slug: 'boba',
          displayName: 'Boba',
          scale: 0.33,
          spritesheetRevision: '100:2048'
        }
      }

      if (method === 'pet.info') {
        throw new Error('full pet.info should not be called after an unchanged select')
      }

      throw new Error(`unexpected method: ${method}`)
    })

    const request = requestMock as unknown as GatewayRequest

    await expect(adoptPet(request, 'boba', 'Could not adopt pet.')).resolves.toBe(true)

    const methods = requestMock.mock.calls.map(([method]) => method)
    expect(methods).toEqual(['pet.select', 'pet.info.meta'])
    expect($petInfo.get().spritesheetBase64).toBe('large-sprite-payload')
  })
})

describe('pet RPCs stay with the agent they started for (HADESK-675)', () => {
  afterEach(() => {
    vi.useRealTimers()
    resetPetGallery()
    setPetInfo({ enabled: false })
    $newChatProfile.set(null)
    $newChatRoute.set(null)
    $selectedStoredSessionId.set(null)
    $activeGatewayProfile.set('default')
    setConnection(null)
  })

  it('a debounced resize persists to the pet that was resized, not the chat focused 200 ms later', async () => {
    vi.useFakeTimers()
    setConnection({ mode: 'local' } as never)
    $activeGatewayProfile.set('default')
    setPetInfo({ enabled: true, scale: 0.33, slug: 'dot', spritesheetBase64: 'x' })

    const calls: Array<[string, Record<string, unknown>]> = []
    const request = (async (method: string, params: Record<string, unknown> = {}) => {
      calls.push([method, params])

      return { ok: true, scale: params.scale }
    }) as unknown as GatewayRequest

    setPetScale(request, 0.5)
    // Another agent's chat takes focus before the debounce fires.
    pinNewChatProfile('bravo')
    await vi.advanceTimersByTimeAsync(250)

    expect(calls).toEqual([['pet.scale', { profile: 'default', scale: 0.5 }]])
  })

  it("drops a gallery reply that lands after another agent's pet took the screen", async () => {
    setConnection({ mode: 'local' } as never)
    $activeGatewayProfile.set('default')

    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => (release = resolve))
    const request = (async (method: string) => {
      if (method === 'pet.gallery') {
        await gate

        return localGallery()
      }

      return { enabled: false }
    }) as unknown as GatewayRequest

    const load = loadPetGallery(request)
    pinNewChatProfile('bravo')
    release()
    await load

    expect($petGallery.get()).toBeNull()
  })

  describe('with a stored chat in front', () => {
    const unnamed = { baseUrl: 'http://env-box:9119/', mode: 'remote' }
    const machines = [
      { id: 'local', kind: 'local', label: 'This device' },
      { id: 'homelab', kind: 'remote', label: 'Studio box', url: 'http://studio:9119' },
      { id: 'env-box', kind: 'remote', label: 'Env box', url: 'http://env-box:9119' }
    ]

    const change = async (connection: object | null, owner?: string) => {
      setConnection(connection as never)
      $connectionsRegistry.set({ connections: machines } as never)
      setSessions([{ connection_id: owner, id: 'chat-1', profile: 'default' }] as never)
      $selectedStoredSessionId.set('chat-1')
      const request = vi.fn(async (_method: string, _params?: object) => ({ ok: true }))
      const done: boolean[] = []

      for (const run of [adoptPet, removePet]) {
        $petGallery.set(localGallery())
        done.push(await run(request as unknown as GatewayRequest, 'boba', 'failed'))
      }

      return { done, error: $petGalleryError.get(), sent: request.mock.calls.map(([method]) => method) }
    }

    afterEach(() => {
      $selectedStoredSessionId.set(null)
      $newChatRoute.set(null)
      setSessions([])
      $connectionsRegistry.set(null)
      setConnection(null)
    })

    it.each([
      ['homelab', 'Studio box'],
      ['local', 'This device']
    ])('a remote primary without a name gets no pet change for a chat of %s', async (owner, label) => {
      const { done, error, sent } = await change(unnamed, owner)

      expect(done).toEqual([false, false])
      expect(error).toContain(label)
      expect(sent).toEqual([])
    })

    it.each([
      ['an untagged chat of the unnamed remote', unnamed, undefined],
      ['a chat of the same remote, saved by address', unnamed, 'env-box'],
      ['a chat of the named primary', { baseUrl: 'http://studio:9119', connectionId: 'homelab', mode: 'remote' }, 'homelab'],
      ["the Webapp's local id", { baseUrl: 'http://served:9119', connectionId: 'local', mode: 'remote' }, 'local'],
      ['a connection that is not known yet', null, 'homelab']
    ])('%s still changes its pet', async (_name, connection, owner) => {
      const { done, sent } = await change(connection, owner)

      expect(done).toEqual([true, true])
      expect(sent).toEqual(expect.arrayContaining(['pet.select', 'pet.remove']))
    })

    it('a plain draft on the unnamed remote still changes its pet, whatever machine is saved for startup', async () => {
      setConnection(unnamed as never)
      $connectionsRegistry.set({ connections: machines, launchMode: 'primary', primary: 'homelab' } as never)
      $petGallery.set(localGallery())
      const request = vi.fn(async () => ({ ok: true }))

      await expect(adoptPet(request as unknown as GatewayRequest, 'boba', 'failed')).resolves.toBe(true)
    })
  })

  it('sends no selection while the focused chat belongs to another connection', async () => {
    setConnection({ mode: 'local' } as never)
    $connectionsRegistry.set({ connections: [{ id: 'homelab', label: 'Studio box' }] } as never)
    $newChatRoute.set({ connectionId: 'homelab', profile: 'default' })
    $petGallery.set(localGallery())
    const request = vi.fn(async () => ({ ok: true }))

    const send = request as unknown as GatewayRequest
    await expect(adoptPet(send, 'boba', 'failed')).resolves.toBe(false)
    await expect(generateDrafts(send, { prompt: 'a fox' })).resolves.toBe(false)

    expect(request).not.toHaveBeenCalled()
    expect($petGalleryError.get()).toContain('Studio box')
    expect($petGenError.get()).toContain('Studio box')

    // Back on a chat of this window's machine the picker works again and the notice is gone.
    $newChatRoute.set(null)
    await loadPetGallery(send)
    $petGallery.set(localGallery())
    $petGalleryStatus.set('ready')
    $petGalleryError.set('old notice')
    await loadPetGallery(send)
    expect($petGalleryError.get()).toBeNull()
    await expect(adoptPet(send, 'boba', 'failed')).resolves.toBe(true)
    expect(request).toHaveBeenCalledWith('pet.select', { profile: 'default', slug: 'boba' })

    resetPetGen()
    $connectionsRegistry.set(null)
    setConnection(null)
  })
})

describe('pet commands on a cold gallery (/pet off, toggle, <slug>)', () => {
  const calls: Array<[string, Record<string, unknown>]> = []

  const request = (async (method: string, params: Record<string, unknown> = {}) => {
    calls.push([method, params])

    if (method === 'pet.gallery') {
      return { enabled: false, active: '', pets: [{ slug: 'boba', displayName: 'Boba', installed: true }] }
    }

    if (method === 'pet.info.meta' || method === 'pet.info') {
      return { enabled: true, slug: 'boba', displayName: 'Boba' }
    }

    return { ok: true }
  }) as unknown as GatewayRequest

  beforeEach(() => {
    calls.length = 0
    resetPetGallery()
    setPetInfo({ enabled: false })
    setConnection({ mode: 'local' } as never)
    $activeGatewayProfile.set('default')
  })

  afterEach(() => {
    resetPetGallery()
    setPetInfo({ enabled: false })
    $newChatProfile.set(null)
    $newChatRoute.set(null)
    setConnection(null)
  })

  it('disables a pet that pet.info reports on, with no picker gallery loaded', async () => {
    setPetInfo({ enabled: true, slug: 'boba', displayName: 'Boba' })
    const seen: string[] = []
    const hide = (async (method: string) => {
      seen.push(method)

      // After the disable, the gateway's metadata reports the pet off.
      return method === 'pet.disable' ? { ok: true } : { enabled: false }
    }) as unknown as GatewayRequest

    await expect(setPetEnabled(hide, false, { fallback: 'hide failed', noneAvailable: 'none' })).resolves.toBe(true)

    expect(seen).toEqual(['pet.disable', 'pet.info.meta'])
    expect($petInfo.get().enabled).toBe(false)
  })

  it('enables from the localOnly gallery and activates the first installed pet', async () => {
    await expect(setPetEnabled(request, true, { fallback: 'show failed', noneAvailable: 'none' })).resolves.toBe(true)

    expect(calls[0][0]).toBe('pet.gallery')
    expect(calls[0][1]).toEqual(expect.objectContaining({ localOnly: true }))
    expect(calls.map(([m]) => m)).toContain('pet.select')
  })

  it('a cold /pet notapet lookup leaves the picker able to load the full catalog', async () => {
    // 1. /pet notapet: the lookup answers from a localOnly read and caches nothing.
    await expect(findKnownGalleryPet(request, 'notapet', 'lookup failed')).resolves.toBeNull()
    expect($petGallery.get()).toBeNull()
    expect($petGalleryStatus.get()).toBe('idle')

    // 2. Opening /pet list afterwards must still fetch the full catalog (the picker
    //    only skips its manifest fetch for a ready gallery).
    calls.length = 0
    await loadPetGallery(request)

    expect(calls.filter(([m]) => m === 'pet.gallery')).toHaveLength(2)
    expect($petGallery.get()).not.toBeNull()
  })

  it('drops a slug lookup that lands after the focused chat moved to another agent', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => (release = resolve))

    const late = (async (method: string) => {
      if (method === 'pet.gallery') {
        await gate

        return { enabled: false, active: '', pets: [{ slug: 'boba', displayName: 'Boba', installed: true }] }
      }

      return {}
    }) as unknown as GatewayRequest

    const lookup = findKnownGalleryPet(late, 'boba', 'lookup failed')
    pinNewChatProfile('bravo')
    release()

    await expect(lookup).resolves.toBeNull()
    expect($petGalleryError.get()).toBeNull()
  })
})
