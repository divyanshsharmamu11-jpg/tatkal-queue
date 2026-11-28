'use client';

import { useEffect, useRef, useState } from 'react';

export default function FaceScanner({ buttonLabel = 'Capture Selfie', onDescriptorReady, disabled = false }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const faceApiRef = useRef(null);

  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [statusMsg, setStatusMsg] = useState('Loading face detection models...');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadModels() {
      try {
        const faceapi = await import('face-api.js');
        faceApiRef.current = faceapi;

        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
          faceapi.nets.faceLandmark68TinyNet.loadFromUri('/models'),
          faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
        ]);

        if (!cancelled) {
          setModelsLoaded(true);
          setStatusMsg('Models ready. Open camera to scan your face.');
        }
      } catch {
        if (!cancelled) {
          setErrorMsg('Failed to load face models. Refresh and try again.');
        }
      }
    }

    loadModels();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, []);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      setStatusMsg('Center your face inside the frame with good lighting.');
    } catch {
      setErrorMsg('Camera access denied. Please enable camera permissions in your browser.');
    }
  }

  async function captureAndExtract() {
    if (!videoRef.current || !faceApiRef.current || scanning) return;
    setScanning(true);
    setErrorMsg('');
    setStatusMsg('Extracting 128-point facial signature...');

    try {
      const faceapi = faceApiRef.current;
      const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 });
      const detection = await faceapi
        .detectSingleFace(videoRef.current, options)
        .withFaceLandmarks(true)
        .withFaceDescriptor();

      if (!detection) {
        setErrorMsg('No clear face detected. Ensure good light and look straight at the camera.');
        setScanning(false);
        return;
      }

      const descriptorArray = Array.from(detection.descriptor);
      stopCamera();
      setStatusMsg('Face signature captured.');
      await onDescriptorReady(descriptorArray);
    } catch (err) {
      setErrorMsg(err.message || 'Face scan failed. Try again.');
    } finally {
      setScanning(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="relative mx-auto aspect-square w-full max-w-[280px] overflow-hidden rounded-xl bg-slate-900">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`h-full w-full object-cover -scale-x-100 ${cameraActive ? 'block' : 'hidden'}`}
        />

        {!cameraActive && (
          <div className="flex h-full flex-col items-center justify-center p-4 text-center text-slate-300">
            <svg className="mb-2 h-12 w-12 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
            </svg>
            <p className="text-xs leading-relaxed">
              Privacy-first biometric check: only a mathematical 128-float descriptor is saved—never your photo.
            </p>
          </div>
        )}

        {cameraActive && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-48 w-48 rounded-full border-2 border-dashed border-emerald-400/80" />
          </div>
        )}
      </div>

      <p className="mt-3 text-center text-xs text-slate-600">{statusMsg}</p>

      {errorMsg && (
        <p className="mt-2 rounded-lg bg-red-50 p-2 text-center text-xs font-medium text-red-700">{errorMsg}</p>
      )}

      <div className="mt-3 flex gap-2">
        {!cameraActive ? (
          <button
            type="button"
            onClick={startCamera}
            disabled={!modelsLoaded || disabled}
            className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {modelsLoaded ? 'Open Camera' : 'Loading AI Models...'}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={captureAndExtract}
              disabled={scanning || disabled}
              className="flex-1 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:bg-slate-400"
            >
              {scanning ? 'Scanning...' : buttonLabel}
            </button>
            <button
              type="button"
              onClick={stopCamera}
              disabled={scanning}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
}
