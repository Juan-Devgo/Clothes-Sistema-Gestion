import { useEffect, useRef, useState } from 'react';
import { CameraIcon } from '@/components/icons';
import { Modal } from '@/components/ui/modal';

const COUNTDOWN_SECONDS = 3;

interface CameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (photo: File) => void;
}

/** Foto con la cámara del dispositivo, con cuenta regresiva como la app anterior */
export function CameraModal({ isOpen, onClose, onConfirm }: CameraModalProps) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Captura de Foto">
      {isOpen && <CameraBody onClose={onClose} onConfirm={onConfirm} />}
    </Modal>
  );
}

const button = 'flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50';

function CameraBody({ onClose, onConfirm }: Omit<CameraModalProps, 'isOpen'>) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [failed, setFailed] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);

  // La cámara se pide al abrir y se apaga al cerrar.
  useEffect(() => {
    if (photo) return;
    let active: MediaStream | null = null;
    let cancelled = false;
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) {
      setFailed(true);
      return;
    }
    media
      .getUserMedia({ video: true })
      .then((opened) => {
        if (cancelled) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        active = opened;
        setStream(opened);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      active?.getTracks().forEach((track) => track.stop());
      setStream(null);
    };
  }, [photo]);

  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
  }, [stream]);

  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url);
    },
    [photo],
  );

  useEffect(() => {
    if (countdown === null) return;
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
    setCountdown(null);
    capture();
  }, [countdown]);

  function capture() {
    const source = video.current;
    if (!source) return;
    const canvas = document.createElement('canvas');
    canvas.width = source.videoWidth;
    canvas.height = source.videoHeight;
    canvas.getContext('2d')?.drawImage(source, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], 'camera-photo.png', { type: 'image/png' });
      setPhoto({ file, url: URL.createObjectURL(file) });
    }, 'image/png');
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-gray-900 text-gray-400">
        {photo && <img src={photo.url} alt="Foto capturada" className="size-full object-contain" />}
        {!photo && stream && <video ref={video} autoPlay playsInline muted className="size-full object-cover" />}
        {!photo && !stream && (failed ? <p className="px-4 text-center text-sm">No se pudo acceder a la cámara.</p> : <CameraIcon className="size-12" />)}
        {countdown !== null && countdown > 0 && (
          <span className="absolute text-6xl font-bold text-white drop-shadow" aria-live="assertive">
            {countdown}
          </span>
        )}
      </div>
      <div className="flex gap-2">
        {photo ? (
          <>
            <button type="button" className={`${button} border border-gray-300 text-gray-700 hover:bg-gray-50`} onClick={() => setPhoto(null)}>
              Volver a tomar
            </button>
            <button
              type="button"
              className={`${button} bg-green-700 text-white hover:bg-green-800`}
              onClick={() => {
                onConfirm(photo.file);
                onClose();
              }}
            >
              Usar esta foto
            </button>
          </>
        ) : (
          <>
            <button type="button" className={`${button} border border-gray-300 text-gray-700 hover:bg-gray-50`} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              className={`${button} bg-pink-600 text-white hover:bg-pink-700`}
              disabled={!stream || countdown !== null}
              onClick={() => setCountdown(COUNTDOWN_SECONDS)}
            >
              <CameraIcon className="size-4" />
              {countdown === null ? 'Tomar foto' : `${countdown}...`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
