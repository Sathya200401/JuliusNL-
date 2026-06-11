"use client";

import React, { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";

const STEPS = [
  "Understanding your question...",
  "Analyzing database schema...",
  "Classifying intent...",
  "Generating query or analysis...",
  "Executing and summarizing results...",
];

export function ThinkingIndicator() {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setStepIndex((prev) => (prev + 1) % STEPS.length);
    }, 2200);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex flex-col gap-2 max-w-[85%] mr-auto items-start">
      <span className="text-[9px] uppercase font-bold text-slate-500 px-1">Data Analyst</span>
      <div className="glass-panel rounded-2xl rounded-tl-none border-white/[0.08] p-4 text-xs">
        <div className="flex items-center gap-2 text-indigo-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span className="font-medium">{STEPS[stepIndex]}</span>
        </div>
        <div className="mt-2 flex gap-1">
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-1 rounded-full transition-all duration-500 ${
                i <= stepIndex ? "w-4 bg-indigo-500/60" : "w-1.5 bg-white/10"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
