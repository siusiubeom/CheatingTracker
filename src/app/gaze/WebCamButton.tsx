"use client";
import { useRef, useState } from "react";

export default function WebcamButton() {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const [error, setError] = useState<string | null>(null);

    const startWebcam = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true });

            if (videoRef.current) {
                videoRef.current.srcObject = stream as MediaStream;
            }
        } catch (err: unknown) {
            if (err instanceof Error) {
                setError(err.message);
            } else {
                setError("Unknown error occurred");
            }
        }
    };

    return (
        <div>
            <button onClick={startWebcam}>Enable Webcam</button>

            {error && <p>Error: {error}</p>}

            <video ref={videoRef} autoPlay playsInline />
        </div>
    );
}
