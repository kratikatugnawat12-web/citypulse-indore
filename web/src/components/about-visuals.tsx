"use client";

import { motion } from "framer-motion";
import { MoveHorizontal } from "lucide-react";
import { useState } from "react";

/**
 * Restrained Gond & Madhubani inspired geometric filigree divider.
 * Fine dot-and-diamond architectural line art in antique gold and terracotta.
 */
export function GondFiligreeDivider({
  tone = "light",
  className = "",
}: {
  tone?: "light" | "dark";
  className?: string;
}) {
  const lineColor = tone === "dark" ? "#B99A62" : "#B99A62";
  const accentColor = tone === "dark" ? "#D6C1A0" : "#A75F43";
  return (
    <div
      aria-hidden="true"
      className={`flex items-center justify-center gap-3 ${className}`}
    >
      <span
        className="h-px flex-1"
        style={{ backgroundColor: lineColor, opacity: tone === "dark" ? 0.28 : 0.45 }}
      />
      <svg viewBox="0 0 120 18" className="h-4 w-28 shrink-0" fill="none">
        {/* Central lotus-diamond medallion */}
        <path
          d="M60 2L67 9L60 16L53 9L60 2Z"
          stroke={lineColor}
          strokeWidth="1.1"
        />
        <circle cx="60" cy="9" r="1.8" fill={accentColor} />
        {/* Gond dot rhythm */}
        <circle cx="44" cy="9" r="1.3" fill={lineColor} opacity="0.75" />
        <circle cx="36" cy="9" r="1" fill={accentColor} opacity="0.7" />
        <circle cx="28" cy="9" r="0.9" fill={lineColor} opacity="0.55" />
        <circle cx="76" cy="9" r="1.3" fill={lineColor} opacity="0.75" />
        <circle cx="84" cy="9" r="1" fill={accentColor} opacity="0.7" />
        <circle cx="92" cy="9" r="0.9" fill={lineColor} opacity="0.55" />
        {/* Delicate side arches */}
        <path
          d="M12 9C16 4.5 20 4.5 24 9C20 13.5 16 13.5 12 9Z"
          stroke={lineColor}
          strokeWidth="0.9"
          opacity="0.65"
        />
        <path
          d="M96 9C100 4.5 104 4.5 108 9C104 13.5 100 13.5 96 9Z"
          stroke={lineColor}
          strokeWidth="0.9"
          opacity="0.65"
        />
      </svg>
      <span
        className="h-px flex-1"
        style={{ backgroundColor: lineColor, opacity: tone === "dark" ? 0.28 : 0.45 }}
      />
    </div>
  );
}

/**
 * Subtle animated silhouette birds gliding gently across the golden-hour hero sky.
 */
export function FloatingBirdsLayer() {
  const birds = [
    { top: "14%", left: "58%", scale: 1, delay: 0, duration: 16 },
    { top: "18%", left: "63%", scale: 0.78, delay: 1.8, duration: 19 },
    { top: "12%", left: "69%", scale: 0.65, delay: 3.1, duration: 22 },
    { top: "23%", left: "75%", scale: 0.85, delay: 0.9, duration: 18 },
    { top: "16%", left: "82%", scale: 0.6, delay: 4.2, duration: 21 },
  ];

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {birds.map((b, idx) => (
        <motion.svg
          key={idx}
          viewBox="0 0 28 12"
          fill="none"
          className="absolute h-3 w-7 text-[#F2EBDD]/75"
          style={{ top: b.top, left: b.left, scale: b.scale }}
          animate={{
            x: [-16, 26, -16],
            y: [0, -7, 2, -4, 0],
            opacity: [0.45, 0.85, 0.55],
          }}
          transition={{
            duration: b.duration,
            delay: b.delay,
            repeat: Infinity,
            ease: "easeInOut",
          }}
        >
          <path
            d="M1 8C5.5 2 10.5 2.5 14 7.5C17.5 2.5 22.5 2 27 8"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </motion.svg>
      ))}
    </div>
  );
}

/**
 * Gently swaying botanical neem / banyan leaf silhouette in the top corner.
 */
export function SwayingLeavesAccent() {
  return (
    <motion.svg
      aria-hidden="true"
      viewBox="0 0 220 180"
      fill="none"
      className="pointer-events-none absolute -left-4 -top-4 h-44 w-56 text-[#20382C]/70 sm:h-56 sm:w-72"
      style={{ transformOrigin: "0% 0%" }}
      animate={{ rotate: [0, 2.2, -1.2, 1.4, 0] }}
      transition={{ duration: 11, repeat: Infinity, ease: "easeInOut" }}
    >
      <path
        d="M0 0C42 28 84 62 135 112"
        stroke="#B99A62"
        strokeOpacity="0.45"
        strokeWidth="1.3"
      />
      <path
        d="M36 26C52 10 74 14 76 34C56 42 40 38 36 26Z"
        fill="#20382C"
        fillOpacity="0.78"
        stroke="#B99A62"
        strokeOpacity="0.4"
        strokeWidth="0.8"
      />
      <path
        d="M66 52C86 38 106 46 104 66C84 72 68 64 66 52Z"
        fill="#20382C"
        fillOpacity="0.72"
        stroke="#B99A62"
        strokeOpacity="0.4"
        strokeWidth="0.8"
      />
      <path
        d="M52 54C32 62 24 82 38 96C56 90 62 72 52 54Z"
        fill="#20382C"
        fillOpacity="0.65"
        stroke="#B99A62"
        strokeOpacity="0.35"
        strokeWidth="0.8"
      />
      <path
        d="M96 80C118 68 138 78 134 98C114 102 98 92 96 80Z"
        fill="#20382C"
        fillOpacity="0.6"
        stroke="#B99A62"
        strokeOpacity="0.35"
        strokeWidth="0.8"
      />
    </motion.svg>
  );
}

/**
 * Editorial Haveli Jharokha Portrait / Monogram Frame.
 * Never fabricates a human face; showcases an architectural monogram & jharokha arch
 * with authentic Indian craft detailing.
 */
export function JharokhaMonogramFrame() {
  return (
    <div className="relative mx-auto w-full max-w-sm">
      {/* Subtle architectural offset backing */}
      <div
        aria-hidden="true"
        className="absolute -bottom-3 -right-3 inset-0 rounded-t-[160px] border border-[#B99A62]/50 bg-[#D6C1A0]/25"
      />

      <div className="relative overflow-hidden rounded-t-[160px] border border-[#B99A62]/70 bg-[#20382C] px-7 pb-8 pt-10 text-[#F2EBDD] shadow-forest-panel">
        {/* Fine architectural stonework backdrop */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/indore-cartography-atlas.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-28 mix-blend-lighten"
        />

        {/* Inner scalloped jharokha arch hairline SVG */}
        <svg
          aria-hidden="true"
          viewBox="0 0 320 410"
          fill="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <path
            d="M22 388V152C22 72 82 22 160 22C238 22 298 72 298 152V388H22Z"
            stroke="#B99A62"
            strokeOpacity="0.55"
            strokeWidth="1"
          />
          <path
            d="M34 378V156C34 86 88 38 160 38C232 38 286 86 286 156V378H34Z"
            stroke="#D6C1A0"
            strokeOpacity="0.28"
            strokeWidth="0.8"
            strokeDasharray="3 4"
          />
          {/* Gond dot accent at crown of arch */}
          <circle cx="160" cy="22" r="3" fill="#A75F43" />
          <circle cx="148" cy="24" r="1.4" fill="#B99A62" />
          <circle cx="172" cy="24" r="1.4" fill="#B99A62" />
        </svg>

        <div className="relative z-10 flex min-h-[340px] flex-col items-center justify-between text-center">
          <div className="pt-4 font-mono text-[10px] uppercase tracking-[0.26em] text-[#B99A62]">
            Indore · 22.7196N 75.8577E
          </div>

          <div className="my-6 flex flex-col items-center">
            <div className="font-serif text-7xl font-medium leading-none tracking-tight text-[#F2EBDD] sm:text-8xl">
              K<span className="mx-1 italic text-[#B99A62]">/</span>T
            </div>
            <div className="mt-4 h-px w-16 bg-[#A75F43]" />
            <div className="mt-4 font-serif text-lg tracking-wide text-[#F2EBDD]">
              Kratika Tugnawat
            </div>
            <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.2em] text-[#D6C1A0]">
              Creator of CityPulse
            </div>
          </div>

          <div className="w-full border-t border-[#B99A62]/30 pt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-[#D6C1A0]/80">
            Computer Science &amp; Data Science
          </div>
        </div>
      </div>

      {/* Editorial handwritten-style margin annotation */}
      <div className="mt-4 flex items-center justify-between px-1 font-serif text-xs italic text-[#747B58]">
        <span>Archival Crest — Indore Edition</span>
        <span className="font-mono text-[10px] not-italic uppercase tracking-wider text-[#A75F43]">
          Founder Note
        </span>
      </div>
    </div>
  );
}

/**
 * Interactive Before / After Storytelling Reveal Slider.
 * Explicitly framed as an illustrative urban vision — never claims CityPulse cleaned a site.
 */
export function BeforeAfterStreetStory() {
  const [split, setSplit] = useState(50);

  return (
    <div className="space-y-3">
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-sm border border-[#B99A62]/60 bg-[#20382C] shadow-editorial-lg select-none">
        {/* Base Layer (Right side): Envisioned Cleaner Streetscape */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/about-street-envisioned.jpg"
          alt="Illustrative vision of a clean, well-maintained Indian heritage street"
          className="h-full w-full object-cover"
          draggable={false}
        />

        {/* Clipped Layer (Left side): Everyday Civic Challenge */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/about-street-challenge.jpg"
            alt="Illustration of everyday urban sanitation, waste, and road challenges on an Indian street"
            className="h-full w-full object-cover"
            draggable={false}
          />
        </div>

        {/* Editorial corner labels */}
        <div className="pointer-events-none absolute left-3 top-3 rounded-sm border border-[#D6C1A0]/50 bg-[#20382C]/85 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#F2EBDD] backdrop-blur-xs">
          Unnoticed &amp; Untracked
        </div>
        <div className="pointer-events-none absolute right-3 top-3 rounded-sm border border-[#B99A62]/60 bg-[#F2EBDD]/92 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#20382C] backdrop-blur-xs">
          Envisioned Civic Care
        </div>

        {/* Vertical antique-gold divider hairline & handle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-[#F2EBDD] shadow-sm"
          style={{ left: `${split}%` }}
        >
          <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#B99A62] bg-[#20382C] text-[#F2EBDD] shadow-editorial">
            <MoveHorizontal className="h-4 w-4 text-[#B99A62]" strokeWidth={1.6} />
          </div>
        </div>

        {/* Accessible range input spanning the entire visual for drag, touch, and keyboard */}
        <input
          type="range"
          min={8}
          max={92}
          value={split}
          onChange={(e) => setSplit(Number(e.target.value))}
          aria-label="Compare urban challenge illustration with envisioned cleaner streetscape"
          className="absolute inset-0 z-20 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4A524C]">
        <span className="font-serif italic text-[#20382C]">
          Drag the divider to explore the visual shift from overlooked streets to timely civic care.
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#747B58]">
          Illustrative storytelling — not a claimed site record
        </span>
      </div>
    </div>
  );
}

/**
 * Five bespoke minimalist editorial glyphs for the five impact stages.
 */
export function ImpactStageGlyph({ index }: { index: number }) {
  const stroke = "#B99A62";
  const accent = "#A75F43";

  if (index === 0) {
    // 01 — Sightline Pin
    return (
      <svg viewBox="0 0 48 48" className="h-11 w-11" fill="none" aria-hidden="true">
        <circle cx="24" cy="20" r="10" stroke={stroke} strokeWidth="1.3" />
        <circle cx="24" cy="20" r="3.5" fill={accent} />
        <path d="M24 30V42M16 42H32" stroke={stroke} strokeWidth="1.3" strokeLinecap="round" />
        <path d="M8 20H12M36 20H40M24 4V8" stroke={stroke} strokeOpacity="0.6" strokeWidth="1.1" />
      </svg>
    );
  }
  if (index === 1) {
    // 02 — Spatial H3 Hex Grid
    return (
      <svg viewBox="0 0 48 48" className="h-11 w-11" fill="none" aria-hidden="true">
        <path
          d="M24 7L35 13.5V26.5L24 33L13 26.5V13.5L24 7Z"
          stroke={stroke}
          strokeWidth="1.3"
        />
        <path
          d="M24 14L30 17.5V24.5L24 28L18 24.5V17.5L24 14Z"
          stroke={accent}
          strokeWidth="1.2"
        />
        <circle cx="24" cy="21" r="2.2" fill={accent} />
        <path d="M13 26.5L7 30V38L13 41.5L19 38" stroke={stroke} strokeOpacity="0.55" strokeWidth="1.1" />
        <path d="M35 26.5L41 30V38L35 41.5L29 38" stroke={stroke} strokeOpacity="0.55" strokeWidth="1.1" />
      </svg>
    );
  }
  if (index === 2) {
    // 03 — Predictive Horizon Wave
    return (
      <svg viewBox="0 0 48 48" className="h-11 w-11" fill="none" aria-hidden="true">
        <path d="M6 34C13 34 15 16 23 16C30 16 32 28 42 12" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" />
        <path d="M6 38H42" stroke={stroke} strokeOpacity="0.45" strokeWidth="1.1" />
        <circle cx="23" cy="16" r="2.6" fill={stroke} />
        <circle cx="42" cy="12" r="3" fill={accent} />
        <path d="M23 16V38" stroke={stroke} strokeOpacity="0.4" strokeDasharray="2 3" strokeWidth="1" />
      </svg>
    );
  }
  if (index === 3) {
    // 04 — Weighted Priority Compass
    return (
      <svg viewBox="0 0 48 48" className="h-11 w-11" fill="none" aria-hidden="true">
        <rect x="8" y="11" width="32" height="5" stroke={stroke} strokeWidth="1.2" />
        <rect x="8" y="11" width="24" height="5" fill={accent} fillOpacity="0.8" />
        <rect x="8" y="21.5" width="32" height="5" stroke={stroke} strokeWidth="1.2" />
        <rect x="8" y="21.5" width="17" height="5" fill={stroke} fillOpacity="0.7" />
        <rect x="8" y="32" width="32" height="5" stroke={stroke} strokeWidth="1.2" />
        <rect x="8" y="32" width="11" height="5" fill={stroke} fillOpacity="0.45" />
      </svg>
    );
  }
  // 05 — Accountability Ledger Timeline
  return (
    <svg viewBox="0 0 48 48" className="h-11 w-11" fill="none" aria-hidden="true">
      <path d="M12 10V38" stroke={stroke} strokeWidth="1.3" />
      <circle cx="12" cy="13" r="3" fill={stroke} />
      <circle cx="12" cy="24" r="3" fill={accent} />
      <circle cx="12" cy="35" r="3" stroke={stroke} strokeWidth="1.4" fill="#20382C" />
      <path d="M20 13H38M20 24H34M20 35H38" stroke={stroke} strokeOpacity="0.7" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
