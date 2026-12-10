"use client";

import { useEffect, useRef, useState } from "react";
import { isBarcode } from "@/lib/stores/parse";
import { createDetector } from "./detector";
import styles from "./CameraView.module.css";

export type CameraProblem = "denied" | "missing";

type Props = {
  onCode: (barcode: string) => void;
  onProblem: (problem: CameraProblem) => void;
  /** Just handled: not read again until the camera has moved off it for a moment. */
  ignore: string | null;
};

const BETWEEN_FRAMES_MS = 150;
const IGNORE_MS = 3000;

/** The live camera with a frame to aim at. Stops the camera when it goes away. */
export default function CameraView({ onCode, onProblem, ignore }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState(false);
  // The camera starts once; these are read from the running loop.
  const latest = useRef({ onCode, onProblem, ignore });
  useEffect(() => {
    latest.current = { onCode, onProblem, ignore };
  });

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const startedAt = Date.now();

    const start = async () => {
      // Also missing on a page that is not served over HTTPS.
      if (!navigator.mediaDevices?.getUserMedia) return latest.current.onProblem("missing");
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch (error) {
        const name = error instanceof Error ? error.name : "";
        const missing = name === "NotFoundError" || name === "OverconstrainedError";
        if (!stopped) latest.current.onProblem(missing ? "missing" : "denied");
        return;
      }
      const element = video.current;
      if (stopped || !element) return stream.getTracks().forEach((track) => track.stop());
      element.srcObject = stream;
      // Rejects when the element goes away first, which is fine.
      await element.play().catch(() => {});

      let detector;
      try {
        detector = await createDetector();
      } catch (error) {
        console.error("could not load the barcode reader", error);
        if (!stopped) latest.current.onProblem("denied");
        return;
      }

      const read = async () => {
        if (stopped) return;
        // A frame that cannot be read yet is not an error.
        const found = await detector.detect(element).catch(() => []);
        if (stopped) return;
        const code = found.find(({ rawValue }) => isBarcode(rawValue))?.rawValue;
        const skip = code === latest.current.ignore && Date.now() - startedAt < IGNORE_MS;
        if (code && !skip) return latest.current.onCode(code);
        timer = setTimeout(read, BETWEEN_FRAMES_MS);
      };
      void read();
    };
    void start();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className={styles.camera}>
      {/* iOS Safari only plays inline, muted video without a tap. */}
      <video
        ref={video}
        className={styles.video}
        autoPlay
        muted
        playsInline
        aria-label="Cámara"
        onPlaying={() => setLive(true)}
      />
      <div className={styles.aim}>
        <div className={styles.frame} aria-hidden="true">
          {!live && (
            <span className={styles.bars}>
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
        <p className={styles.hint}>Apuntá al código de barras</p>
      </div>
    </div>
  );
}
