import { useCallback, useEffect, useRef, useState } from 'react'

export const MAX_VOICE_MESSAGE_SECONDS = 120

export interface VoiceMessagePreview {
  blob: Blob
  url: string
  durationSeconds: number
  mimeType: string
}

interface RecordingSession {
  recorder: MediaRecorder
  stream: MediaStream
  chunks: BlobPart[]
  startedAt: number
  timer: number
  failed: boolean
}

interface UseVoiceMessageRecorderOptions {
  onError: (reason: unknown, fallback: string) => void
  onNotice: (message: string) => void
}

export function useVoiceMessageRecorder({ onError, onNotice }: UseVoiceMessageRecorderOptions) {
  const [isStarting, setIsStarting] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [preview, setPreview] = useState<VoiceMessagePreview | null>(null)
  const held = useRef(false)
  const starting = useRef(false)
  const recording = useRef<RecordingSession | null>(null)
  const previewRef = useRef<VoiceMessagePreview | null>(null)
  const callbacks = useRef({ onError, onNotice })
  callbacks.current = { onError, onNotice }

  const discardPreview = useCallback(() => {
    const current = previewRef.current
    if (current) URL.revokeObjectURL(current.url)
    previewRef.current = null
    setPreview(null)
  }, [])

  const stopRecording = useCallback(() => {
    held.current = false
    const current = recording.current
    if (current?.recorder.state === 'recording') current.recorder.stop()
  }, [])

  const startRecording = useCallback(async () => {
    if (starting.current || recording.current || previewRef.current) return
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      callbacks.current.onError(new Error('Microphone access requires a secure browser context.'), 'Allow microphone access over HTTPS or a supported local network address.')
      return
    }
    if (typeof MediaRecorder === 'undefined') {
      callbacks.current.onError(new Error('MediaRecorder is not supported by this browser.'), 'Voice messages are not supported in this browser.')
      return
    }

    held.current = true
    starting.current = true
    setIsStarting(true)
    let stream: MediaStream | null = null
    let activeSession: RecordingSession | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      if (!held.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
        .find((type) => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64_000,
      })
      const session: RecordingSession = {
        recorder,
        stream,
        chunks: [],
        startedAt: Date.now(),
        timer: 0,
        failed: false,
      }
      activeSession = session
      recording.current = session
      recorder.ondataavailable = (event) => {
        if (event.data.size) session.chunks.push(event.data)
      }
      recorder.onerror = (event) => {
        session.failed = true
        callbacks.current.onError(event, 'The browser encountered an error while recording.')
        if (recorder.state === 'recording') recorder.stop()
      }
      recorder.onstop = () => {
        window.clearInterval(session.timer)
        session.stream.getTracks().forEach((track) => track.stop())
        if (recording.current === session) recording.current = null
        setIsRecording(false)
        if (session.failed) return

        const type = recorder.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(session.chunks, { type })
        if (!blob.size) {
          callbacks.current.onError(new Error('The recording is empty.'), 'No audio was recorded. Please try again.')
          return
        }
        const durationSeconds = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000))
        const nextPreview = {
          blob,
          url: URL.createObjectURL(blob),
          durationSeconds: Math.min(durationSeconds, MAX_VOICE_MESSAGE_SECONDS),
          mimeType: type,
        }
        previewRef.current = nextPreview
        setPreview(nextPreview)
      }
      recorder.start(250)
      setIsRecording(true)
      setElapsedSeconds(0)
      session.timer = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - session.startedAt) / 1000)
        setElapsedSeconds(Math.min(elapsed, MAX_VOICE_MESSAGE_SECONDS))
        if (elapsed >= MAX_VOICE_MESSAGE_SECONDS) {
          held.current = false
          callbacks.current.onNotice('Voice recording reached the 2-minute limit.')
          if (recorder.state === 'recording') recorder.stop()
        }
      }, 250)
    } catch (reason) {
      held.current = false
      if (activeSession) {
        window.clearInterval(activeSession.timer)
        if (recording.current === activeSession) recording.current = null
      }
      stream?.getTracks().forEach((track) => track.stop())
      callbacks.current.onError(reason, 'Could not start voice recording.')
    } finally {
      starting.current = false
      setIsStarting(false)
    }
  }, [])

  useEffect(() => () => {
    held.current = false
    const current = recording.current
    if (current) {
      window.clearInterval(current.timer)
      current.recorder.ondataavailable = null
      current.recorder.onstop = null
      current.recorder.onerror = null
      if (current.recorder.state === 'recording') current.recorder.stop()
      current.stream.getTracks().forEach((track) => track.stop())
    }
    if (previewRef.current) URL.revokeObjectURL(previewRef.current.url)
  }, [])

  return { isStarting, isRecording, elapsedSeconds, preview, startRecording, stopRecording, discardPreview }
}
