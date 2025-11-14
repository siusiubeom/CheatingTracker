export type GazeRegion = "left" | "right" | "off" | "unknown";

export interface GazeSample {
    t: number;
    x: number | null;
    y: number | null;
    region: GazeRegion;
    questionId: number | null;
}

export interface SuspiciousSegment {
    start: number;
    end: number;
}