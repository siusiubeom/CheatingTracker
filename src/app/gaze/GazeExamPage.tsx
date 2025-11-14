"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import type { GazeSample, SuspiciousSegment, GazeRegion } from "@/lib/gazeTypes";

interface Question {
    id: number;
    text: string;
    side: "left" | "right";
}

const QUESTIONS: Question[] = [
    { id: 1, text: "1+1은?", side: "right" },
    { id: 2, text: "오늘 수고 많으셨습니다", side: "left" },
    { id: 3, text: "남은 RISE 사업 화이팅!", side: "right" },
    { id: 4, text: "37*63은?", side: "left" },
    { id: 5, text: "5184의 약수의 개수는", side: "right" },
    { id: 6, text: "x+7=12 x는?", side: "left" },
    { id: 7, text: "좋은 하루 보내세요", side: "left" },
];

interface WebGazerPrediction {
    x: number;
    y: number;
}

interface WebGazerInstance {
    setGazeListener(
        listener: (data: WebGazerPrediction | null, elapsedTime: number) => void
    ): WebGazerInstance;
    begin(): Promise<void>;
    end(): Promise<void>;
    clearGazeListener(): void;
    showVideo(show: boolean): WebGazerInstance;
    showFaceOverlay(show: boolean): WebGazerInstance;
    showFaceFeedbackBox(show: boolean): WebGazerInstance;
}

declare global {
    interface Window {
        webgazer?: WebGazerInstance;
    }
}

const REQUIRED_CALIB_CLICKS = 15;

export default function GazeExamPage() {
    const [gazeSamples, setGazeSamples] = useState<GazeSample[]>([]);
    const [segments, setSegments] = useState<SuspiciousSegment[]>([]);
    const [running, setRunning] = useState(false);
    const [webgazerReady, setWebgazerReady] = useState(false);

    const [debugPoint, setDebugPoint] = useState<{ x: number; y: number } | null>(null);

    const [calibrating, setCalibrating] = useState(false);
    const [calibrationClicks, setCalibrationClicks] = useState(0);
    const calibrationCleanupRef = useRef<(() => void) | null>(null);

    const questionRefs = useRef<Partial<Record<number, HTMLDivElement | null>>>({});
    const questionRectsRef = useRef<Partial<Record<number, DOMRect>>>({});
    const startTimeRef = useRef<number | null>(null);

    const currentOutStartRef = useRef<number | null>(null);
    const THRESHOLD_MS = 5000;

    useEffect(() => {
        const computeRects = () => {
            const rects: Partial<Record<number, DOMRect>> = {};
            QUESTIONS.forEach((q) => {
                const el = questionRefs.current[q.id];
                if (el) {
                    rects[q.id] = el.getBoundingClientRect();
                }
            });
            questionRectsRef.current = rects;
        };

        computeRects();
        window.addEventListener("resize", computeRects);
        return () => window.removeEventListener("resize", computeRects);
    }, []);

    function mapPointToQuestion(
        x: number,
        y: number
    ): { questionId: number | null; region: GazeRegion } {
        if (Number.isNaN(x) || Number.isNaN(y)) {
            return { questionId: null, region: "unknown" };
        }

        const rects = questionRectsRef.current;
        let foundId: number | null = null;
        let side: GazeRegion = "unknown";

        for (const [idStr, rect] of Object.entries(rects)) {
            if (!rect) continue;
            const id = Number(idStr);
            if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
                foundId = id;
                const q = QUESTIONS.find((question) => question.id === id);
                if (q) {
                    side = q.side;
                }
                break;
            }
        }

        if (foundId === null) {
            const centerX = window.innerWidth / 2;
            if (x < 0 || x > window.innerWidth || y < 0 || y > window.innerHeight) {
                return { questionId: null, region: "off" };
            }
            if (x < centerX - 200 || x > centerX + 200) {
                return { questionId: null, region: x < centerX ? "left" : "right" };
            }
            return { questionId: null, region: "unknown" };
        }

        return { questionId: foundId, region: side };
    }

    function handleGaze(x: number | null, y: number | null) {
        if (startTimeRef.current === null) {
            startTimeRef.current = performance.now();
        }
        const t = performance.now() - startTimeRef.current;

        let sample: GazeSample;

        if (x === null || y === null) {
            sample = {
                t,
                x: null,
                y: null,
                region: "off",
                questionId: null,
            };
            setDebugPoint(null);
        } else {
            const { questionId, region } = mapPointToQuestion(x, y);
            sample = {
                t,
                x,
                y,
                region,
                questionId,
            };
            setDebugPoint({ x, y });
        }

        setGazeSamples((prev) => [...prev, sample]);

        const isOut = sample.region === "off" || sample.questionId === null;

        if (isOut) {
            if (currentOutStartRef.current === null) {
                currentOutStartRef.current = sample.t;
            }
        } else {
            if (currentOutStartRef.current !== null) {
                const duration = sample.t - currentOutStartRef.current;
                if (duration >= THRESHOLD_MS) {
                    setSegments((prev) => [
                        ...prev,
                        { start: currentOutStartRef.current!, end: sample.t },
                    ]);
                }
                currentOutStartRef.current = null;
            }
        }
    }

    useEffect(() => {
        if (!running || !webgazerReady) return;

        const webgazer = window.webgazer;

        if (!webgazer) {
            console.warn("WebGazer not on window yet.");
            return;
        }

        webgazer.showVideo(false);
        webgazer.showFaceOverlay(false);
        webgazer.showFaceFeedbackBox(false);

        webgazer.setGazeListener((data, _elapsedTime) => {
            if (!data) {
                handleGaze(null, null);
                return;
            }
            handleGaze(data.x, data.y);
        });

        webgazer
            .begin()
            .then(() => console.log("WebGazer started"))
            .catch((err: unknown) => console.error("Error starting WebGazer", err));

        return () => {
            webgazer.clearGazeListener();
            void webgazer.end();
            setDebugPoint(null);
        };
    }, [running, webgazerReady]);

    function attachSimpleMouseCalibration() {
        const webgazer = window.webgazer;
        if (!webgazer) return;

        const wg: any = webgazer;

        if (typeof wg.clearData === "function") {
            wg.clearData();
        }

        const handler = (e: MouseEvent) => {
            if (typeof wg.recordScreenPosition === "function") {
                wg.recordScreenPosition(e.clientX, e.clientY, "click");
            }
            setCalibrationClicks((prev) =>
                prev < REQUIRED_CALIB_CLICKS ? prev + 1 : prev
            );
        };

        document.addEventListener("click", handler);

        return () => {
            document.removeEventListener("click", handler);
        };
    }

    const startCalibration = () => {
        if (!webgazerReady) return;
        if (calibrationCleanupRef.current) {
            calibrationCleanupRef.current();
        }
        setCalibrationClicks(0);
        const cleanup = attachSimpleMouseCalibration();
        calibrationCleanupRef.current = cleanup || null;
        setCalibrating(true);
    };

    const stopCalibration = () => {
        calibrationCleanupRef.current?.();
        calibrationCleanupRef.current = null;
        setCalibrating(false);
    };

    const handleStartExam = () => {
        if (!webgazerReady || running) return;
        setGazeSamples([]);
        setSegments([]);
        startTimeRef.current = null;
        currentOutStartRef.current = null;
        setDebugPoint(null);
        setRunning(true);
        startCalibration();
    };

    const handleBeginTestAfterCalibration = () => {
        if (calibrationClicks < REQUIRED_CALIB_CLICKS) return;
        stopCalibration();
    };

    const handleEndExam = () => {
        stopCalibration();
        setRunning(false);
    };

    const calibrationProgress =
        calibrationClicks >= REQUIRED_CALIB_CLICKS
            ? `${REQUIRED_CALIB_CLICKS}/${REQUIRED_CALIB_CLICKS}`
            : `${calibrationClicks}/${REQUIRED_CALIB_CLICKS}`;

    const calibrationDone = calibrationClicks >= REQUIRED_CALIB_CLICKS;

    return (
        <div className="min-h-screen bg-white text-black flex flex-col relative">
            <Script
                src="https://webgazer.cs.brown.edu/webgazer.js"
                strategy="afterInteractive"
                onLoad={() => {
                    console.log("WebGazer script loaded");
                    setWebgazerReady(true);
                }}
            />

            {debugPoint && (
                <div
                    className="pointer-events-none fixed z-40 w-3 h-3 rounded-full border border-gray-800 bg-gray-800/40"
                    style={{
                        left: `${debugPoint.x - 6}px`,
                        top: `${debugPoint.y - 6}px`,
                    }}
                />
            )}

            {calibrating && (
                <div className="fixed inset-0 z-30 bg-white text-black flex flex-col items-center justify-center">
                    <p className="mb-2 text-base font-medium">
                        Calibration
                    </p>
                    <p className="mb-4 text-sm text-gray-600 max-w-md text-center">
                        Move the mouse to different positions. Look at the cursor and click.
                        You must make at least {REQUIRED_CALIB_CLICKS} clicks.
                    </p>
                    <p className="mb-6 text-sm font-mono">
                        Clicks: {calibrationProgress}
                    </p>
                    <button
                        onClick={handleBeginTestAfterCalibration}
                        disabled={!calibrationDone}
                        className="px-4 py-2 rounded border border-gray-700 text-sm font-medium disabled:opacity-40"
                    >
                        {calibrationDone ? "시험 시작" : "더 해줘야 됩니다"}
                    </button>
                </div>
            )}

            <header className="border-b border-gray-300 px-4 py-3 flex justify-between items-center bg-white">
                <h1 className="text-sm font-semibold">시험</h1>
                <div className="flex gap-2">
                    <button
                        onClick={handleStartExam}
                        disabled={!webgazerReady || running}
                        className="px-3 py-1.5 rounded border border-gray-800 text-xs font-medium disabled:opacity-50"
                    >
                        시작
                    </button>
                    <button
                        onClick={handleEndExam}
                        disabled={!running}
                        className="px-3 py-1.5 rounded border border-gray-500 text-xs font-medium disabled:opacity-50"
                    >
                        끝
                    </button>
                </div>
            </header>

            <main className="flex-1 px-6 py-8 space-y-24 bg-white">
                {QUESTIONS.map((q) => (
                    <div
                        key={q.id}
                        className={`flex w-full ${
                            q.side === "left" ? "justify-start" : "justify-end"
                        }`}
                    >
                        <div
                            ref={(el) => {
                                questionRefs.current[q.id] = el ?? undefined;
                            }}
                            className="w-1/2 border border-gray-300 rounded px-6 py-8 bg-white"
                        >
                            <p className="text-[11px] text-gray-500 mb-2">Question {q.id}</p>
                            <p className="text-base leading-relaxed">{q.text}</p>
                        </div>
                    </div>
                ))}
            </main>

            <section className="border-t border-gray-300 px-4 py-3 text-[11px] bg-white">
                <p>Total gaze samples: {gazeSamples.length}</p>
                <p>
                    Suspicious segments (&gt; {THRESHOLD_MS / 1000}s out):{" "}
                    {segments.length === 0 ? "none" : ""}
                </p>
                {segments.map((s, i) => (
                    <div key={i}>
                        #{i + 1}: {Math.round(s.start)}ms → {Math.round(s.end)}ms (
                        {Math.round((s.end - s.start) / 1000)}s)
                    </div>
                ))}
            </section>
        </div>
    );
}
