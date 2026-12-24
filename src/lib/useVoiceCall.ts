import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Thread } from './types'
import { createUuid } from './uuid'

type SignalKind = 'offer' | 'answer' | 'candidate' | 'reject' | 'hangup'
type CallStatus = 'ringing' | 'calling' | 'connecting' | 'connected'
type CallDirection = 'incoming' | 'outgoing'
type CallMedia = 'audio' | 'video'

interface CallSignal {
  callId: string
  conversationId: string
  fromId: string
  toId: string
  kind: SignalKind
  media?: CallMedia
  description?: RTCSessionDescriptionInit
  candidate?: RTCIceCandidateInit
}

interface CallView {
  thread: Thread
  direction: CallDirection
  status: CallStatus
  media: CallMedia
  muted: boolean
  videoMuted: boolean
}

interface CallSession {
  view: CallView
  callId: string
  offer?: RTCSessionDescriptionInit
  peerConnection?: RTCPeerConnection
  localStream?: MediaStream
  pendingCandidates: RTCIceCandidateInit[]
  pendingLocalCandidates: RTCIceCandidateInit[]
  localDescriptionSent: boolean
  timeout?: number
}

interface UseVoiceCallOptions {
  userId: string
  threads: Thread[]
  enabled: boolean
  onError: (reason: unknown, fallback: string) => void
  onIncoming: (thread: Thread) => void
  onNotice: (message: string) => void
}

function isCallSignal(value: unknown): value is CallSignal {
  if (!value || typeof value !== 'object') return false
  const signal = value as Partial<CallSignal>
  return typeof signal.callId === 'string'
    && typeof signal.conversationId === 'string'
    && typeof signal.fromId === 'string'
    && typeof signal.toId === 'string'
    && ['offer', 'answer', 'candidate', 'reject', 'hangup'].includes(signal.kind ?? '')
    && (signal.media === undefined || signal.media === 'audio' || signal.media === 'video')
}

export function useVoiceCall({ userId, threads, enabled, onError, onIncoming, onNotice }: UseVoiceCallOptions) {
  const [call, setCall] = useState<CallView | null>(null)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [audioNeedsTap, setAudioNeedsTap] = useState(false)
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user')
  const facingModeRef = useRef<'user' | 'environment'>('user')
  const remoteAudio = useRef<HTMLAudioElement>(null)
  const remoteVideo = useRef<HTMLVideoElement>(null)
  const channels = useRef(new Map<string, RealtimeChannel>())
  const channelOwnerId = useRef<string | null>(null)
  const channelReady = useRef(new Set<string>())
  const channelStatus = useRef(new Map<string, string>())
  const channelCleanupTimers = useRef(new Map<string, number>())
  const channelReadyWaiters = useRef(new Map<string, Set<() => void>>())
  const session = useRef<CallSession | null>(null)
  const threadsRef = useRef(threads)
  const signalHandler = useRef<(payload: unknown) => void>(() => undefined)
  const callbacks = useRef({ onError, onIncoming, onNotice })
  threadsRef.current = threads
  callbacks.current = { onError, onIncoming, onNotice }
  const topicKey = threads.map((thread) => thread.id).sort().join('|')

  const waitForChannelReady = useCallback((conversationId: string) => {
    if (channelReady.current.has(conversationId) && channels.current.has(conversationId)) return Promise.resolve()

    return new Promise<void>((resolve, reject) => {
      const ready = () => {
        if (!channelReady.current.has(conversationId) || !channels.current.has(conversationId)) return
        window.clearTimeout(timeout)
        const waiters = channelReadyWaiters.current.get(conversationId)
        waiters?.delete(ready)
        if (!waiters?.size) channelReadyWaiters.current.delete(conversationId)
        resolve()
      }
      const timeout = window.setTimeout(() => {
        const waiters = channelReadyWaiters.current.get(conversationId)
        waiters?.delete(ready)
        if (!waiters?.size) channelReadyWaiters.current.delete(conversationId)
        const status = channelStatus.current.get(conversationId) ?? 'CLOSED'
        reject(new Error(`Voice signaling for conversation ${conversationId} did not subscribe within 15 seconds (last status: ${status}).`))
      }, 15_000)
      const waiters = channelReadyWaiters.current.get(conversationId) ?? new Set<() => void>()
      waiters.add(ready)
      channelReadyWaiters.current.set(conversationId, waiters)
      ready()
    })
  }, [])

  const updateSession = useCallback((current: CallSession, update: Partial<CallView>) => {
    if (session.current !== current) return
    current.view = { ...current.view, ...update }
    setCall(current.view)
  }, [])

  const closeSession = useCallback((current: CallSession) => {
    if (session.current !== current) return
    if (current.timeout) window.clearTimeout(current.timeout)
    current.peerConnection?.close()
    current.localStream?.getTracks().forEach((track) => track.stop())
    if (remoteAudio.current) remoteAudio.current.srcObject = null
    if (remoteVideo.current) remoteVideo.current.srcObject = null
    setRemoteStream(null)
    setLocalStream(null)
    setAudioNeedsTap(false)
    facingModeRef.current = 'user'
    setFacingMode('user')
    session.current = null
    setCall(null)
  }, [])

  const sendSignal = useCallback(async (current: CallSession, kind: SignalKind, details: Pick<CallSignal, 'description' | 'candidate'> = {}) => {
    const conversationId = current.view.thread.id
    const activeChannel = channels.current.get(conversationId)
    if (!activeChannel || !channelReady.current.has(conversationId)) {
      const status = channelStatus.current.get(conversationId) ?? 'CLOSED'
      throw new Error(`Voice signaling channel is not subscribed (last status: ${status}).`)
    }
    const response = await activeChannel.send({
      type: 'broadcast',
      event: 'call-signal',
      payload: {
        callId: current.callId,
        conversationId: current.view.thread.id,
        fromId: userId,
        toId: current.view.thread.peer.id,
        kind,
        media: current.view.media,
        ...details,
      } satisfies CallSignal,
    })
    if (response !== 'ok') throw new Error('Could not send call signal. Check your connection and try again.')
  }, [userId])

  const drainCandidates = useCallback(async (current: CallSession) => {
    const peerConnection = current.peerConnection
    if (!peerConnection?.remoteDescription) return
    const candidates = current.pendingCandidates.splice(0)
    for (const candidate of candidates) await peerConnection.addIceCandidate(candidate)
  }, [])

  const createPeerConnection = useCallback((current: CallSession) => {
    const peerConnection = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    })
    current.peerConnection = peerConnection
    current.localStream?.getTracks().forEach((track) => peerConnection.addTrack(track, current.localStream!))
    peerConnection.onicecandidate = (event) => {
      if (!event.candidate || session.current !== current) return
      const candidate = event.candidate.toJSON()
      if (!current.localDescriptionSent) {
        current.pendingLocalCandidates.push(candidate)
        return
      }
      void sendSignal(current, 'candidate', { candidate }).catch((reason: unknown) => {
        callbacks.current.onError(reason, 'Could not send a voice call connection update.')
      })
    }
    peerConnection.ontrack = (event) => {
      const stream = event.streams[0]
      if (!stream || session.current !== current) return
      setRemoteStream(stream)
    }
    peerConnection.onconnectionstatechange = () => {
      if (session.current !== current) return
      if (peerConnection.connectionState === 'connected') updateSession(current, { status: 'connected' })
      if (peerConnection.connectionState === 'failed') {
        callbacks.current.onNotice('The call could not connect. Check your network and try again.')
        closeSession(current)
      }
    }
    return peerConnection
  }, [closeSession, sendSignal, updateSession])

  const handleSignal = useCallback(async (payload: unknown) => {
    if (!isCallSignal(payload) || payload.toId !== userId || payload.fromId === userId) return
    const thread = threadsRef.current.find((item) => item.id === payload.conversationId && item.peer.id === payload.fromId)
    if (!thread) return

    let current = session.current
    if (payload.kind === 'offer') {
      if (current) {
        if (current.callId !== payload.callId) {
          const busyCall: CallSession = {
            callId: payload.callId,
            view: { thread, direction: 'incoming', status: 'ringing', media: payload.media ?? 'audio', muted: false, videoMuted: false },
            pendingCandidates: [],
            pendingLocalCandidates: [],
            localDescriptionSent: false,
          }
          await sendSignal(busyCall, 'reject')
        }
        return
      }
      if (!payload.description) return
      const incoming: CallSession = {
        callId: payload.callId,
        view: { thread, direction: 'incoming', status: 'ringing', media: payload.media ?? 'audio', muted: false, videoMuted: false },
        offer: payload.description,
        pendingCandidates: [],
        pendingLocalCandidates: [],
        localDescriptionSent: false,
      }
      current = incoming
      session.current = incoming
      setCall(incoming.view)
      callbacks.current.onIncoming(thread)
      incoming.timeout = window.setTimeout(() => {
        if (session.current !== incoming) return
        void sendSignal(incoming, 'reject').catch((reason: unknown) => {
          callbacks.current.onError(reason, 'Could not decline the unanswered call.')
        })
        closeSession(incoming)
      }, 45_000)
      return
    }

    if (!current || current.callId !== payload.callId || current.view.thread.id !== payload.conversationId) return
    if (payload.kind === 'candidate' && payload.candidate) {
      if (current.peerConnection?.remoteDescription) await current.peerConnection.addIceCandidate(payload.candidate)
      else current.pendingCandidates.push(payload.candidate)
      return
    }
    if (payload.kind === 'answer' && payload.description && current.view.direction === 'outgoing' && current.peerConnection) {
      await current.peerConnection.setRemoteDescription(payload.description)
      await drainCandidates(current)
      updateSession(current, { status: 'connecting' })
      return
    }
    if (payload.kind === 'reject') {
      callbacks.current.onNotice('The call was declined or could not be answered.')
      closeSession(current)
      return
    }
    if (payload.kind === 'hangup') {
      callbacks.current.onNotice('The voice call has ended.')
      closeSession(current)
    }
  }, [closeSession, drainCandidates, sendSignal, updateSession, userId])
  signalHandler.current = (payload) => {
    void handleSignal(payload).catch((reason: unknown) => {
      callbacks.current.onError(reason, 'Could not process the incoming voice call.')
    })
  }

  useEffect(() => {
    if (!enabled || !supabase) return
    const client = supabase
    if (channelOwnerId.current !== null && channelOwnerId.current !== userId) {
      for (const [conversationId, activeChannel] of channels.current) {
        const timer = channelCleanupTimers.current.get(conversationId)
        if (timer !== undefined) window.clearTimeout(timer)
        channelCleanupTimers.current.delete(conversationId)
        void client.removeChannel(activeChannel)
      }
      channels.current.clear()
      channelReady.current.clear()
      channelStatus.current.clear()
      const current = session.current
      if (current) closeSession(current)
    }
    channelOwnerId.current = userId

    const scheduleCleanup = (conversationId: string, activeChannel: RealtimeChannel) => {
      const existingTimer = channelCleanupTimers.current.get(conversationId)
      if (existingTimer !== undefined) window.clearTimeout(existingTimer)
      const timer = window.setTimeout(() => {
        channelCleanupTimers.current.delete(conversationId)
        if (channels.current.get(conversationId) !== activeChannel) return
        channels.current.delete(conversationId)
        channelReady.current.delete(conversationId)
        channelStatus.current.set(conversationId, 'CLOSED')
        const current = session.current
        if (current?.view.thread.id === conversationId) closeSession(current)
        void client.removeChannel(activeChannel).then((status) => {
          if (status !== 'ok') console.error('[Kotha voice signaling] Failed to remove channel:', `call:${conversationId}`, status)
        }).catch((reason: unknown) => {
          console.error('[Kotha voice signaling] Failed to remove channel:', `call:${conversationId}`, reason)
        })
      }, 0)
      channelCleanupTimers.current.set(conversationId, timer)
    }

    const desiredConversationIds = new Set(threadsRef.current.map((thread) => thread.id))
    for (const conversationId of desiredConversationIds) {
      const existingTimer = channelCleanupTimers.current.get(conversationId)
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer)
        channelCleanupTimers.current.delete(conversationId)
      }
      if (channels.current.has(conversationId)) continue

      const topic = `call:${conversationId}`
      const activeChannel = client.channel(topic)
        .on('broadcast', { event: 'call-signal' }, ({ payload }) => signalHandler.current(payload))
      channels.current.set(conversationId, activeChannel)
      channelStatus.current.set(conversationId, 'JOINING')
      activeChannel.subscribe((status, error) => {
        if (channels.current.get(conversationId) !== activeChannel) return
        channelStatus.current.set(conversationId, status)
        if (status === 'SUBSCRIBED') {
          channelReady.current.add(conversationId)
          console.info('[Kotha voice signaling] Realtime channel status:', topic, status, 'error:', error ?? null)
          channelReadyWaiters.current.get(conversationId)?.forEach((notify) => notify())
          return
        }
        channelReady.current.delete(conversationId)
        console.error('[Kotha voice signaling] Realtime channel status:', topic, status, 'error:', error ?? null)
      })
    }
    for (const [conversationId, activeChannel] of channels.current) {
      if (!desiredConversationIds.has(conversationId)) scheduleCleanup(conversationId, activeChannel)
    }

    return () => {
      for (const [conversationId, activeChannel] of channels.current) {
        scheduleCleanup(conversationId, activeChannel)
      }
    }
  }, [closeSession, enabled, topicKey, userId])

  const startCall = useCallback(async (thread: Thread, media: CallMedia = 'audio') => {
    if (!enabled || !supabase) {
      callbacks.current.onError(new Error('Live calls require a signed-in Supabase account.'), 'Calls are unavailable in demo mode.')
      return
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      const message = media === 'video' ? 'Camera and microphone access requires a secure browser context.' : 'Microphone access requires a secure browser context.'
      callbacks.current.onError(new Error(message), media === 'video' ? 'Allow camera and microphone access over HTTPS or a supported local network address.' : 'Allow microphone access over HTTPS or a supported local network address.')
      return
    }
    if (session.current) {
      callbacks.current.onError(new Error('A call is already active.'), 'End the current call before starting another.')
      return
    }
    callbacks.current.onNotice(`Connecting to ${media === 'video' ? 'video' : 'voice'} call service…`)
    try {
      await waitForChannelReady(thread.id)
    } catch (reason) {
      callbacks.current.onNotice('')
      callbacks.current.onError(reason, 'Calling could not connect to Supabase Realtime.')
      return
    }
    callbacks.current.onNotice('')

    let localStream: MediaStream
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: media === 'video' })
    } catch (reason) {
      callbacks.current.onError(reason, media === 'video' ? 'Camera or microphone access was denied or unavailable.' : 'Microphone access was denied or unavailable.')
      return
    }

    const current: CallSession = {
      callId: createUuid(),
      view: { thread, direction: 'outgoing', status: 'calling', media, muted: false, videoMuted: false },
      localStream,
      pendingCandidates: [],
      pendingLocalCandidates: [],
      localDescriptionSent: false,
    }
    facingModeRef.current = 'user'
    setFacingMode('user')
    session.current = current
    setCall(current.view)
    setLocalStream(localStream)
    try {
      const peerConnection = createPeerConnection(current)
      const offer = await peerConnection.createOffer()
      await peerConnection.setLocalDescription(offer)
      await sendSignal(current, 'offer', { description: peerConnection.localDescription?.toJSON() })
      current.localDescriptionSent = true
      for (const candidate of current.pendingLocalCandidates.splice(0)) {
        await sendSignal(current, 'candidate', { candidate })
      }
      current.timeout = window.setTimeout(() => {
        if (session.current !== current) return
        void sendSignal(current, 'hangup').catch((reason: unknown) => {
          callbacks.current.onError(reason, 'Could not close the unanswered call.')
        })
        callbacks.current.onNotice('No answer. The call has ended.')
        closeSession(current)
      }, 45_000)
    } catch (reason) {
      closeSession(current)
      callbacks.current.onError(reason, `Could not start the ${media} call.`)
    }
  }, [closeSession, createPeerConnection, enabled, sendSignal, waitForChannelReady])

  const answerCall = useCallback(async () => {
    const current = session.current
    if (!current || current.view.direction !== 'incoming' || !current.offer) return
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      const message = current.view.media === 'video' ? 'Camera and microphone access requires a secure browser context.' : 'Microphone access requires a secure browser context.'
      callbacks.current.onError(new Error(message), current.view.media === 'video' ? 'Allow camera and microphone access over HTTPS or a supported local network address.' : 'Allow microphone access over HTTPS or a supported local network address.')
      return
    }
    if (current.timeout) window.clearTimeout(current.timeout)
    try {
      current.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: current.view.media === 'video' })
      facingModeRef.current = 'user'
      setFacingMode('user')
      setLocalStream(current.localStream)
      const peerConnection = createPeerConnection(current)
      await peerConnection.setRemoteDescription(current.offer)
      await drainCandidates(current)
      const answer = await peerConnection.createAnswer()
      await peerConnection.setLocalDescription(answer)
      await sendSignal(current, 'answer', { description: peerConnection.localDescription?.toJSON() })
      current.localDescriptionSent = true
      for (const candidate of current.pendingLocalCandidates.splice(0)) {
        await sendSignal(current, 'candidate', { candidate })
      }
      updateSession(current, { status: 'connecting' })
    } catch (reason) {
      try {
        await sendSignal(current, 'reject')
      } catch (signalReason) {
        callbacks.current.onError(signalReason, 'Could not notify the caller.')
      }
      closeSession(current)
      callbacks.current.onError(reason, current.view.media === 'video' ? 'Could not answer the video call.' : 'Could not answer the voice call.')
    }
  }, [closeSession, createPeerConnection, drainCandidates, sendSignal, updateSession])

  const declineCall = useCallback(async () => {
    const current = session.current
    if (!current) return
    try {
      await sendSignal(current, 'reject')
    } catch (reason) {
      callbacks.current.onError(reason, 'Could not decline the call.')
    } finally {
      closeSession(current)
    }
  }, [closeSession, sendSignal])

  const hangUp = useCallback(async () => {
    const current = session.current
    if (!current) return
    try {
      await sendSignal(current, 'hangup')
    } catch (reason) {
      callbacks.current.onError(reason, 'Could not send the call end signal.')
    } finally {
      closeSession(current)
    }
  }, [closeSession, sendSignal])

  const toggleMute = useCallback(() => {
    const current = session.current
    if (!current) return
    const muted = !current.view.muted
    current.localStream?.getAudioTracks().forEach((track) => { track.enabled = !muted })
    updateSession(current, { muted })
  }, [updateSession])

  const toggleVideo = useCallback(() => {
    const current = session.current
    if (!current || current.view.media !== 'video') return
    const videoMuted = !current.view.videoMuted
    current.localStream?.getVideoTracks().forEach((track) => { track.enabled = !videoMuted })
    updateSession(current, { videoMuted })
  }, [updateSession])

  const flipCamera = useCallback(async () => {
    const current = session.current
    if (!current || current.view.media !== 'video' || !current.localStream) return
    const activeTrack = current.localStream.getVideoTracks()[0]
    if (!activeTrack) return
    const nextFacing = facingModeRef.current === 'environment' ? 'user' : 'environment'
    let replacement: MediaStream | null = null

    activeTrack.stop()
    current.localStream.removeTrack(activeTrack)

    try {
      replacement = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: nextFacing } },
        audio: false,
      })
    } catch {
      try {
        replacement = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing },
          audio: false,
        })
      } catch {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices()
          const videoDevices = devices.filter((device) => device.kind === 'videoinput')
          const oldDeviceId = activeTrack.getSettings().deviceId
          const alternateDevice = videoDevices.find((device) => device.deviceId && device.deviceId !== oldDeviceId)
            ?? videoDevices.find((device) => device.deviceId)
          if (alternateDevice?.deviceId) {
            replacement = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: alternateDevice.deviceId } },
              audio: false,
            })
          }
        } catch (reason) {
          callbacks.current.onError(reason, 'Could not switch the camera.')
          return
        }
      }
    }

    const replacementTrack = replacement?.getVideoTracks()[0]
    if (!replacementTrack) {
      replacement?.getTracks().forEach((track) => track.stop())
      callbacks.current.onError(new Error('No replacement video track was available.'), 'Could not switch the camera.')
      return
    }
    const sender = current.peerConnection?.getSenders().find((item) => item.track?.kind === 'video')
    if (!sender) {
      replacementTrack.stop()
      callbacks.current.onError(new Error('The active video sender is unavailable.'), 'Could not switch the camera.')
      return
    }
    try {
      await sender.replaceTrack(replacementTrack)
    } catch (reason) {
      replacementTrack.stop()
      callbacks.current.onError(reason, 'Could not switch the camera.')
      return
    }
    current.localStream.addTrack(replacementTrack)
    facingModeRef.current = nextFacing
    setFacingMode(nextFacing)
    setLocalStream(current.localStream)
  }, [])

  useEffect(() => {
    if (!remoteStream) return
    const remoteMedia = call?.media === 'video' ? remoteVideo.current : remoteAudio.current
    if (!remoteMedia) return
    remoteMedia.srcObject = remoteStream
    void remoteMedia.play()
      .then(() => setAudioNeedsTap(false))
      .catch(() => setAudioNeedsTap(true))
  }, [call?.media, remoteStream])

  const enableRemoteAudio = useCallback(async () => {
    const remoteMedia = session.current?.view.media === 'video' ? remoteVideo.current : remoteAudio.current
    if (!remoteMedia) return
    try {
      await remoteMedia.play()
      setAudioNeedsTap(false)
    } catch (reason) {
      setAudioNeedsTap(true)
      callbacks.current.onError(reason, 'Your browser could not play the call audio.')
    }
  }, [])

  return { call, startCall, answerCall, declineCall, hangUp, toggleMute, toggleVideo, flipCamera, facingMode, facingModeRef, remoteAudio, remoteVideo, localStream, remoteStream, audioNeedsTap, enableRemoteAudio }
}
