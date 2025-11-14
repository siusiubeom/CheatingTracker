"use client";

import { useEffect } from "react";

export default function GazePage() {
    useEffect(() => {
        const script = document.createElement("script");
        script.src = "https://webgazer.cs.brown.edu/webgazer.js";
        script.async = true;
        script.onload = () => {
            console.log("WebGazer loaded");
        };
        document.body.appendChild(script);

        return () => {
            document.body.removeChild(script);
        };
    }, []);

    return <div>...</div>;
}