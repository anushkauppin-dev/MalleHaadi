import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, RefreshCw, ShieldAlert, Loader2, X, SwitchCamera } from 'lucide-react'
import { btnCls, btnPrimary } from '../shared/ui'

type Phase = 'idle' | 'starting' | 'live' | 'unavailable'
interface Problem { kind: 'insecure' | 'denied' | 'nocamera' | 'busy' | 'other'; title: string; body: string }

const MAX_DIM = 1600

function describe(e: unknown): Problem {
  const name = (e as { name?: string })?.name ?? ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError')
    return { kind: 'denied', title: 'Camera permission was denied', body: 'Allow camera access for this site in your browser settings (the lock icon near the address bar), then try again.' }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError')
    return { kind: 'nocamera', title: 'No camera found', body: 'This device has no usable camera. Open MalleHaadi on a phone to take a photo report.' }
  if (name === 'NotReadableError' || name === 'AbortError')
    return { kind: 'busy', title: 'Camera is in use', body: 'Another app may be using the camera. Close it and try again.' }
  return { kind: 'other', title: 'Camera could not start', body: (e as Error)?.message || 'Unknown camera error.' }
}

/** Camera-only photo capture. Photos must come from the live camera, not the gallery. */
export default function CameraCapture({ blob, onChange }: { blob: Blob | null; onChange: (b: Blob | null) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [cams, setCams] = useState<MediaDeviceInfo[]>([])
  const [camIdx, setCamIdx] = useState(0)

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  useEffect(() => stop, [stop])
  useEffect(() => {
    if (!blob) { setPreview(null); return }
    const u = URL.createObjectURL(blob)
    setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])

  const start = useCallback(async (deviceId?: string) => {
    setProblem(null)
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setProblem(!window.isSecureContext
        ? { kind: 'insecure', title: 'Camera needs a secure connection', body: 'Browsers only allow camera access on HTTPS or on localhost. Open this app over HTTPS (or localhost on this device) to use the camera on a phone.' }
        : { kind: 'nocamera', title: 'Camera not supported', body: 'This browser does not expose a camera API.' })
      setPhase('unavailable'); return
    }
    setPhase('starting')
    try {
      stop()
      const stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }, audio: false })
      streamRef.current = stream
      const v = videoRef.current
      if (!v) { stop(); return }
      v.srcObject = stream
      await v.play().catch(() => undefined)
      setPhase('live')
      try {
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
        setCams(list)
        const cur = stream.getVideoTracks()[0]?.getSettings().deviceId
        const i = list.findIndex((d) => d.deviceId === cur)
        if (i >= 0) setCamIdx(i)
      } catch { /* enumerate is optional */ }
    } catch (e) {
      stop(); setProblem(describe(e)); setPhase('unavailable')
    }
  }, [stop])

  const switchCamera = () => {
    if (cams.length < 2) return
    const next = (camIdx + 1) % cams.length
    setCamIdx(next)
    void start(cams[next].deviceId)
  }

  const capture = () => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const scale = Math.min(1, MAX_DIM / Math.max(v.videoWidth, v.videoHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale)
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height)
    c.toBlob((b) => {
      stop(); setPhase('idle')
      if (b) onChange(b)
      else { setProblem({ kind: 'other', title: 'Could not capture the photo', body: 'Please try again.' }); setPhase('unavailable') }
    }, 'image/jpeg', 0.85)
  }
  const cancel = () => { stop(); setPhase('idle') }
  const retake = () => { onChange(null); void start() }

  const live = phase === 'live' || phase === 'starting'
  return (
    <div className="space-y-3">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-line bg-brand-950">
        <video ref={videoRef} playsInline muted autoPlay aria-label="Live camera preview" className={`h-full w-full object-cover ${live && !blob ? '' : 'hidden'}`} />
        {blob && preview && <img src={preview} alt="Captured photo preview" className="h-full w-full object-contain" />}
        {phase === 'starting' && <div className="absolute inset-0 flex items-center justify-center bg-brand-950/70 text-sm text-white"><Loader2 className="mr-2 animate-spin" size={18} />Starting camera</div>}
        {!live && !blob && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-field p-6 text-center">
            {phase === 'unavailable' ? <CameraOff size={30} className="text-ink-mute" /> : <Camera size={30} className="text-ink-mute" />}
            <p className="text-sm font-medium text-ink">{phase === 'unavailable' ? 'Camera unavailable' : 'Take a photo of the condition with your camera'}</p>
            {phase === 'idle' && <p className="max-w-xs text-xs text-ink-soft">Photos are taken live in the app. Gallery uploads are not supported.</p>}
          </div>
        )}
        {live && !blob && <div className="pointer-events-none absolute inset-3 rounded-xl border border-white/40" />}
      </div>

      {problem && (
        <div role="alert" className="rounded-2xl border border-uncertain/40 bg-uncertain-soft p-3.5 text-sm text-uncertain-strong">
          <div className="flex items-center gap-2 font-semibold"><ShieldAlert size={16} />{problem.title}</div>
          <p className="mt-1 text-sm">{problem.body}</p>
          {phase === 'unavailable' && <TestingFile onFile={(b) => { setProblem(null); setPhase('idle'); onChange(b) }} />}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {blob ? (
          <button type="button" className={btnCls} onClick={retake}><RefreshCw size={15} />Retake photo</button>
        ) : phase === 'live' ? (
          <>
            <button type="button" className={btnPrimary} onClick={capture}><Camera size={16} />Capture photo</button>
            {cams.length > 1 && <button type="button" className={btnCls} onClick={switchCamera}><SwitchCamera size={15} />Switch camera</button>}
            <button type="button" className={btnCls} onClick={cancel}><X size={15} />Close camera</button>
          </>
        ) : phase === 'starting' ? null : (
          <button type="button" className={btnPrimary} onClick={() => void start()}><Camera size={16} />{phase === 'unavailable' ? 'Try camera again' : 'Open camera'}</button>
        )}
      </div>
    </div>
  )
}

/** Secondary, testing-only path, only offered once the camera is confirmed unavailable. */
function TestingFile({ onFile }: { onFile: (b: Blob) => void }) {
  return (
    <div className="mt-2 border-t border-uncertain/30 pt-2 text-xs">
      The camera is the supported way to add a photo.{' '}
      <label className="cursor-pointer font-semibold underline underline-offset-2">
        Choose file (testing only)
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f) }} />
      </label>
    </div>
  )
}
