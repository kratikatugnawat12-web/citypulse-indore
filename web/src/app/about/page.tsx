"use client";

import { motion, useScroll, useSpring, useTransform } from "framer-motion";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Compass,
  Github,
  MapPin,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import {
  BeforeAfterStreetStory,
  FloatingBirdsLayer,
  GondFiligreeDivider,
  ImpactStageGlyph,
  JharokhaMonogramFrame,
  SwayingLeavesAccent,
} from "@/components/about-visuals";
import {
  CityPulseEmblem,
  CompassReticle,
  TopographicContours,
} from "@/components/editorial-visuals";
import { IndoreMapCanvas } from "@/components/indore-map-canvas";
import { EDITORIAL_EASE } from "@/components/motion-primitives";
import { TopStatusBar } from "@/components/top-status-bar";
import { getActiveCity, INCIDENT_CATEGORIES } from "@/config/city.config";
import { useIncidents } from "@/lib/incidents";
import { useDataSources } from "@/lib/layers";
import { useRiskCastHexes } from "@/lib/risk";

const IMPACT_STAGES = [
  {
    num: "01",
    title: "MAKE PROBLEMS VISIBLE",
    subtitle: "Citizen Observation & Ground Truth",
    body: "Help identify and report civic issues such as garbage accumulation, sanitation concerns, damaged roads and infrastructure problems.",
    tone: "ivory" as const,
  },
  {
    num: "02",
    title: "UNDERSTAND THE BIGGER PICTURE",
    subtitle: "Spatial Context & Hotspots",
    body: "Use geographic information and visualisations to identify affected areas, recurring problems and potential hotspots.",
    tone: "sand" as const,
  },
  {
    num: "03",
    title: "PREDICT BEFORE PROBLEMS GROW",
    subtitle: "Anticipatory Urban Intelligence",
    body: "Use machine learning to explore patterns in historical data and help anticipate areas that may require attention.",
    tone: "forest" as const,
  },
  {
    num: "04",
    title: "PRIORITISE MEANINGFUL ACTION",
    subtitle: "Transparent Decision Support",
    body: "Help municipal authorities understand which issues may need more urgent attention based on severity, location and potential impact.",
    tone: "ivory" as const,
  },
  {
    num: "05",
    title: "ENCOURAGE ACCOUNTABILITY",
    subtitle: "Auditable Civic Follow-Through",
    body: "Support better tracking of reported issues, their progress and their resolution.",
    tone: "forest" as const,
  },
];

const PLATFORM_CAPABILITIES = [
  {
    index: "I",
    title: "Civic Issue Reporting",
    module: "Field Intake & Privacy Guard",
    summary:
      "Geotagged photo and multilingual note intake with automatic EXIF GPS extraction, face and license-plate redaction, and instant client-side image optimisation.",
    href: "/report",
    cta: "Open Report Flow",
  },
  {
    index: "II",
    title: "Geographic Intelligence",
    module: "CityTwin PostGIS & H3 Grid",
    summary:
      "Live Indore spatial layers combining OpenStreetMap roads, waterways, and critical facilities, Copernicus 90m elevation contours, and Open-Meteo rainfall telemetry.",
    href: "/",
    cta: "Explore Live Map",
  },
  {
    index: "III",
    title: "AI-Based Issue Detection",
    module: "UrbanEye & CivicSense",
    summary:
      "Computer vision and multilingual English, Hindi, and Hinglish text analysis with confidence-gated human moderation so uncertain reports are never misclassified silently.",
    href: "/admin",
    cta: "Inspect Model Registry",
  },
  {
    index: "IV",
    title: "Machine Learning Predictions",
    module: "RiskCast 48h & 7d Forecasts",
    summary:
      "Spatial H3 hexagon risk forecasting trained with geographic cross-validation and paired with exact TreeSHAP explanations showing why each zone is elevated.",
    href: "/",
    cta: "Inspect RiskCast Layer",
  },
  {
    index: "V",
    title: "Urban Hotspots",
    module: "GeoPulse Deduplication & DBSCAN",
    summary:
      "Three-signal duplicate detection merging nearby corroborating reports and spatial clustering to surface recurring neighbourhoods rather than isolated tickets.",
    href: "/",
    cta: "View Active Clusters",
  },
  {
    index: "VI",
    title: "Municipal Decision Support",
    module: "PriorityAI & 5-Stage Dispatch",
    summary:
      "Configurable five-factor urgency scoring (severity, reporters, facility proximity, open age, and 48-hour risk) paired with an auditable officer resolution timeline.",
    href: "/officer",
    cta: "Open Officer Queue",
  },
];

const EXPLORATION_TOPICS = [
  "Artificial Intelligence",
  "Data Science",
  "Machine Learning",
  "Intelligent Systems",
];

function RevealOnScroll({
  children,
  delay = 0,
  className = "",
  y = 22,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
  y?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.18 }}
      transition={{ duration: 0.68, delay, ease: EDITORIAL_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export default function AboutPage() {
  const city = getActiveCity();

  // Live real telemetry (zero fake data)
  const { data: incidentsData } = useIncidents({});
  const { data: sources } = useDataSources();
  const { data: riskcast } = useRiskCastHexes("WTR", 48, true);

  const activeSourceCount = (sources ?? []).filter((s) => s.status === "ok").length;
  const totalSourceCount = sources?.length ?? 4;

  // Global scroll progress indicator
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 160,
    damping: 26,
    restDelta: 0.001,
  });

  // Hero parallax
  const heroRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });
  const heroBgY = useTransform(heroScroll, [0, 1], ["0%", "16%"]);
  const heroBgScale = useTransform(heroScroll, [0, 1], [1.02, 1.1]);

  // Section 6 vision scroll cross-fade (ordinary urban street -> cleaner envisioned streetscape)
  const visionRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress: visionScroll } = useScroll({
    target: visionRef,
    offset: ["start end", "end start"],
  });
  const visionCleanOpacity = useTransform(visionScroll, [0.18, 0.58], [0.15, 1]);
  const visionParallaxY = useTransform(visionScroll, [0, 1], ["-6%", "8%"]);

  // Horizontal impact track controls
  const impactScrollRef = useRef<HTMLDivElement | null>(null);
  const [activeStage, setActiveStage] = useState(0);

  function scrollToStage(index: number) {
    const clamped = Math.max(0, Math.min(IMPACT_STAGES.length - 1, index));
    setActiveStage(clamped);
    const el = impactScrollRef.current;
    if (!el) return;
    const cards = el.querySelectorAll<HTMLElement>("[data-impact-card]");
    const target = cards[clamped];
    if (target) {
      target.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
    }
  }

  function handleImpactScroll() {
    const el = impactScrollRef.current;
    if (!el) return;
    const cards = Array.from(el.querySelectorAll<HTMLElement>("[data-impact-card]"));
    if (cards.length === 0) return;
    const leftEdge = el.scrollLeft + el.clientWidth * 0.25;
    let closest = 0;
    let minDist = Infinity;
    cards.forEach((card, idx) => {
      const dist = Math.abs(card.offsetLeft - leftEdge);
      if (dist < minDist) {
        minDist = dist;
        closest = idx;
      }
    });
    setActiveStage(closest);
  }

  return (
    <div className="min-h-screen bg-[#F2EBDD] text-[#202521]">
      {/* Existing consistent TopStatusBar */}
      <TopStatusBar />

      {/* Refined antique-gold scroll progress indicator */}
      <motion.div
        aria-hidden="true"
        style={{ scaleX }}
        className="fixed left-0 right-0 top-14 z-40 h-[2px] origin-left bg-gradient-to-r from-[#B99A62] via-[#A75F43] to-[#20382C]"
      />

      {/* Editorial chapter navigation sub-bar */}
      <nav
        aria-label="About page chapters"
        className="sticky top-14 z-30 border-b border-[#D6C1A0]/70 bg-[#F2EBDD]/92 backdrop-blur-sm"
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-2.5 sm:px-8">
          <Link
            href="/"
            className="group inline-flex items-center gap-1.5 font-mono text-[11px] text-[#20382C] transition-colors hover:text-[#A75F43]"
          >
            <ArrowLeft
              className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-x-0.5"
              strokeWidth={1.6}
            />
            <span>Live Map</span>
          </Link>

          <div className="hidden items-center gap-6 font-mono text-[10px] uppercase tracking-[0.18em] text-[#4A524C] md:flex">
            {(
              [
                ["#creator", "Creator"],
                ["#problem", "The Problem"],
                ["#platform", "CityPulse"],
                ["#impact", "Impact"],
                ["#vision", "Vision"],
                ["#philosophy", "Philosophy"],
              ] as const
            ).map(([href, label]) => (
              <a
                key={href}
                href={href}
                className="transition-colors hover:text-[#A75F43]"
              >
                {label}
              </a>
            ))}
          </div>

          <Link
            href="/report"
            className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#A75F43] transition-colors hover:text-[#20382C]"
          >
            <span>Report Issue</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.6} />
          </Link>
        </div>
      </nav>

      <main>
        {/* ================================================================
            SECTION 1 — CINEMATIC HERO
        ================================================================ */}
        <section
          ref={heroRef}
          aria-label="About CityPulse Hero"
          className="relative flex min-h-[calc(100vh-6rem)] items-center overflow-hidden bg-[#20382C] text-[#F2EBDD]"
        >
          {/* Parallax hand-painted Indian old-city street artwork */}
          <motion.div
            aria-hidden="true"
            style={{ y: heroBgY, scale: heroBgScale }}
            className="pointer-events-none absolute inset-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/about-old-city-hero.jpg"
              alt=""
              className="h-full w-full object-cover object-center"
            />
            {/* Warm golden-hour atmospheric scrim preserving left-side legibility */}
            <div className="absolute inset-0 bg-gradient-to-r from-[#20382C]/92 via-[#20382C]/68 to-[#20382C]/20" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#20382C]/90 via-transparent to-[#20382C]/45" />
          </motion.div>

          {/* Subtle ambient atmospheric glow + animated birds + swaying leaves */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_32%,rgba(185,154,98,0.18),transparent_52%)]"
          />
          <FloatingBirdsLayer />
          <SwayingLeavesAccent />

          <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col justify-between px-6 py-16 sm:px-10 lg:py-24">
            <div className="max-w-3xl">
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: EDITORIAL_EASE }}
                className="inline-flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.26em] text-[#B99A62]"
              >
                <span className="inline-block h-px w-8 bg-[#B99A62]" />
                <span>About CityPulse · Indore, India</span>
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.08, ease: EDITORIAL_EASE }}
                className="mt-6 font-serif text-4xl font-medium leading-[1.06] tracking-tight text-[#F2EBDD] sm:text-5xl lg:text-[64px]"
              >
                Behind every city, there&apos;s a{" "}
                <span className="italic text-[#D6C1A0]">
                  story waiting to be understood.
                </span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.75, delay: 0.18, ease: EDITORIAL_EASE }}
                className="mt-6 max-w-xl text-sm leading-relaxed text-[#F2EBDD]/85 sm:text-base"
              >
                Meet the mind behind CityPulse and discover the idea driving a smarter, cleaner
                and more informed urban future.
              </motion.p>

              {/* Editorial creator credit plaque */}
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.75, delay: 0.28, ease: EDITORIAL_EASE }}
                className="mt-10 inline-flex flex-col border-l-2 border-[#B99A62] pl-5"
              >
                <span className="font-mono text-xs font-semibold uppercase tracking-[0.28em] text-[#F2EBDD]">
                  KRATIKA TUGNAWAT
                </span>
                <span className="mt-1.5 font-serif text-sm italic text-[#D6C1A0]">
                  Creator of CityPulse
                </span>
                <span className="mt-0.5 font-mono text-[11px] tracking-wider text-[#B99A62]">
                  Computer Science &amp; Data Science
                </span>
              </motion.div>
            </div>

            {/* Bottom minimal scroll cue inspired by editorial monographs */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 0.45 }}
              className="mt-14 flex items-end justify-between border-t border-[#D6C1A0]/25 pt-5"
            >
              <a
                href="#creator"
                className="group inline-flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.24em] text-[#D6C1A0] transition-colors hover:text-[#F2EBDD]"
              >
                <span>Scroll to Read</span>
                <ArrowDown
                  className="h-3.5 w-3.5 text-[#B99A62] transition-transform duration-300 group-hover:translate-y-1"
                  strokeWidth={1.6}
                />
              </a>

              <div className="hidden items-center gap-2 font-mono text-[10px] tabular-nums text-[#D6C1A0]/80 sm:flex">
                <CompassReticle className="h-4 w-4" />
                <span>
                  {city.name.toUpperCase()} · {city.centerLat.toFixed(4)}N{" "}
                  {city.centerLon.toFixed(4)}E
                </span>
              </div>
            </motion.div>
          </div>
        </section>

        {/* ================================================================
            SECTION 2 — MEET THE CREATOR
        ================================================================ */}
        <section
          id="creator"
          aria-labelledby="creator-heading"
          className="relative overflow-hidden bg-[#F2EBDD] py-20 sm:py-28"
        >
          <TopographicContours stroke="#B99A62" opacity={0.12} />

          <div className="relative z-10 mx-auto max-w-6xl px-6 sm:px-10">
            {/* Monumental editorial typographic nameplate */}
            <RevealOnScroll className="mb-12 text-center sm:mb-16">
              <div className="font-mono text-[10px] uppercase tracking-[0.28em] text-[#A75F43]">
                Chapter 01 · The Creator
              </div>
              <div
                aria-hidden="true"
                className="mt-3 select-none font-serif text-[clamp(2.5rem,9vw,7.2rem)] font-semibold uppercase leading-[0.88] tracking-[-0.03em] text-[#20382C]/[0.12]"
              >
                Kratika Tugnawat
              </div>
            </RevealOnScroll>

            <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
              {/* Left 5 cols: Architectural Jharokha Monogram Portrait Area (no fake portrait) */}
              <RevealOnScroll delay={0.08} className="lg:col-span-5">
                <JharokhaMonogramFrame />
              </RevealOnScroll>

              {/* Right 7 cols: Editorial Founder Profile */}
              <RevealOnScroll delay={0.14} className="lg:col-span-7">
                <div className="flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.22em] text-[#747B58]">
                  <span className="inline-block h-px w-6 bg-[#B99A62]" />
                  <span>Founder Profile</span>
                </div>

                <h2
                  id="creator-heading"
                  className="mt-4 font-serif text-3xl font-medium leading-[1.12] tracking-tight text-[#20382C] sm:text-4xl lg:text-5xl"
                >
                  A curious mind.{" "}
                  <span className="block italic text-[#A75F43]">
                    A purpose beyond code.
                  </span>
                </h2>

                <div className="mt-5 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-[#D6C1A0] pb-4">
                  <span className="font-serif text-2xl font-medium text-[#20382C]">
                    Kratika Tugnawat
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#747B58]">
                    Computer Science &amp; Data Science
                  </span>
                </div>

                <div className="mt-7 space-y-5 text-[15px] leading-[1.82] text-[#2C332E]">
                  <p className="first-letter:float-left first-letter:mr-3 first-letter:mt-1 first-letter:font-serif first-letter:text-5xl first-letter:font-medium first-letter:leading-[0.82] first-letter:text-[#A75F43]">
                    Hello, I&apos;m Kratika, a Computer Science and Data Science student
                    passionate about technology, artificial intelligence, and solving problems
                    that exist beyond the digital world.
                  </p>
                  <p>
                    I&apos;ve always been fascinated by how data can reveal things we often
                    overlook and how technology, when used meaningfully, can help improve the way
                    we live.
                  </p>
                  <p className="font-serif text-lg italic text-[#20382C]">
                    That curiosity became the foundation of CityPulse.
                  </p>
                  <p>
                    I believe technology should not exist only to make processes faster. It should
                    help us understand the world around us and create solutions that make a
                    meaningful difference.
                  </p>
                </div>

                {/* Editorial margin note */}
                <div className="mt-8 border-l-2 border-[#A75F43] bg-[#EAE0CD]/65 px-5 py-3.5">
                  <p className="font-serif text-sm italic text-[#20382C]">
                    &ldquo;Built by Kratika Tugnawat. Inspired by the belief that technology can
                    help create better cities.&rdquo;
                  </p>
                </div>
              </RevealOnScroll>
            </div>
          </div>
        </section>

        {/* ================================================================
            SECTION 3 — THE PROBLEM: WHY CITYPULSE?
        ================================================================ */}
        <section
          id="problem"
          aria-labelledby="problem-heading"
          className="relative border-y border-[#D6C1A0] bg-[#EAE0CD]/75 py-20 sm:py-28"
        >
          <div className="mx-auto max-w-6xl px-6 sm:px-10">
            <GondFiligreeDivider className="mb-12" />

            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-end">
              <RevealOnScroll className="lg:col-span-6">
                <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[#A75F43]">
                  Chapter 02 · Why CityPulse
                </div>
                <h2
                  id="problem-heading"
                  className="mt-3 font-serif text-3xl font-medium leading-[1.12] tracking-tight text-[#20382C] sm:text-4xl lg:text-5xl"
                >
                  A cleaner city begins with{" "}
                  <span className="italic text-[#A75F43]">better awareness.</span>
                </h2>
              </RevealOnScroll>

              <RevealOnScroll delay={0.1} className="lg:col-span-6">
                <div className="space-y-4 text-sm leading-[1.82] text-[#2C332E] sm:text-[15px]">
                  <p>
                    Cleanliness and waste management remain major urban challenges in many Indian
                    cities. Overflowing garbage points, unattended waste, poor sanitation, damaged
                    roads and delayed civic responses affect public health, the environment and
                    everyday life.
                  </p>
                  <p>
                    Often, the problem isn&apos;t simply that an issue exists. It&apos;s that it
                    goes unnoticed, unreported, untracked or unresolved for too long.
                  </p>
                  <p>I wanted to explore how technology could help bridge that gap.</p>
                  <p className="font-serif text-lg font-medium italic text-[#20382C]">
                    That&apos;s where CityPulse comes in.
                  </p>
                </div>
              </RevealOnScroll>
            </div>

            {/* Interactive Before / After Storytelling Street Reveal */}
            <RevealOnScroll delay={0.14} className="mt-12">
              <BeforeAfterStreetStory />
            </RevealOnScroll>

            {/* Real civic categories covered by CityPulse */}
            <RevealOnScroll delay={0.18} className="mt-10 border-t border-[#D6C1A0] pt-6">
              <div className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-[#747B58]">
                Five Urban Infrastructure Categories Tracked in CityPulse
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {INCIDENT_CATEGORIES.map((cat) => (
                  <div
                    key={cat.code}
                    className="border border-[#D6C1A0] bg-[#F2EBDD] px-3.5 py-3"
                  >
                    <div className="font-mono text-[11px] font-semibold text-[#A75F43]">
                      {cat.code}
                    </div>
                    <div className="mt-1 font-serif text-sm font-medium text-[#20382C]">
                      {cat.labelEn}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#747B58]">{cat.labelHi}</div>
                  </div>
                ))}
              </div>
            </RevealOnScroll>
          </div>
        </section>

        {/* ================================================================
            SECTION 4 — WHAT IS CITYPULSE?
        ================================================================ */}
        <section
          id="platform"
          aria-labelledby="platform-heading"
          className="relative overflow-hidden bg-[#20382C] py-20 text-[#F2EBDD] sm:py-28"
        >
          {/* Subtle cartographic atlas background */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/indore-cartography-atlas.jpg"
              alt=""
              className="h-full w-full object-cover opacity-22 mix-blend-lighten"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#20382C] via-[#20382C]/80 to-[#20382C]" />
          </div>

          <div className="relative z-10 mx-auto max-w-6xl px-6 sm:px-10">
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-start">
              {/* Left 5 cols: Editorial explanation + Real Live Indore Map Component */}
              <RevealOnScroll className="lg:col-span-5">
                <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[#B99A62]">
                  Chapter 03 · The Platform
                </div>
                <h2
                  id="platform-heading"
                  className="mt-3 font-serif text-3xl font-medium leading-[1.12] tracking-tight text-[#F2EBDD] sm:text-4xl"
                >
                  Understanding cities{" "}
                  <span className="italic text-[#D6C1A0]">beyond what meets the eye.</span>
                </h2>

                <div className="mt-6 space-y-4 text-sm leading-[1.82] text-[#D6C1A0]/92">
                  <p>
                    CityPulse is an urban intelligence platform that brings together civic
                    information, geographic insights, data analytics and machine learning to help
                    understand urban challenges.
                  </p>
                  <p>
                    It aims to make city-level problems more visible, measurable and easier to
                    prioritise.
                  </p>
                  <p>
                    By connecting data with geographic context and predictive intelligence,
                    CityPulse explores how cities can make more informed decisions.
                  </p>
                </div>

                {/* Live embedded Indore map & real API telemetry (zero fabricated numbers) */}
                <div className="mt-8 overflow-hidden rounded-sm border border-[#B99A62]/45 bg-[#102B23] shadow-forest-panel">
                  <div className="flex items-center justify-between border-b border-[#B99A62]/30 px-3.5 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#B99A62]">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-[#A75F43]" strokeWidth={1.6} />
                      <span>Live Indore Spatial Twin</span>
                    </span>
                    <span>H3 RES-{city.h3Resolution}</span>
                  </div>
                  <div className="h-56 w-full">
                    <IndoreMapCanvas
                      interactive={false}
                      incidents={incidentsData?.items ?? []}
                      showIncidentsLayer
                      showBoundaryLayer
                    />
                  </div>
                  <div className="grid grid-cols-3 divide-x divide-[#B99A62]/25 border-t border-[#B99A62]/30 bg-[#173D32]/90 font-mono text-[11px] tabular-nums">
                    <div className="px-3 py-2.5">
                      <div className="text-[9px] uppercase tracking-wider text-[#D6C1A0]/70">
                        Incidents
                      </div>
                      <div className="mt-0.5 font-serif text-lg text-[#F2EBDD]">
                        {incidentsData?.stats ? incidentsData.stats.total : "--"}
                      </div>
                    </div>
                    <div className="px-3 py-2.5">
                      <div className="text-[9px] uppercase tracking-wider text-[#D6C1A0]/70">
                        Live Feeds
                      </div>
                      <div className="mt-0.5 font-serif text-lg text-[#F2EBDD]">
                        {activeSourceCount}/{totalSourceCount}
                      </div>
                    </div>
                    <div className="px-3 py-2.5">
                      <div className="text-[9px] uppercase tracking-wider text-[#D6C1A0]/70">
                        RiskCast 48h
                      </div>
                      <div className="mt-0.5 font-serif text-lg text-[#B99A62]">
                        {riskcast && riskcast.status === "trained" && riskcast.total_hexes > 0
                          ? riskcast.high_risk_hex_count
                          : "--"}
                      </div>
                    </div>
                  </div>
                </div>
              </RevealOnScroll>

              {/* Right 7 cols: Architectural Capability Ledger */}
              <RevealOnScroll delay={0.12} className="lg:col-span-7">
                <div className="divide-y divide-[#B99A62]/28 border-y border-[#B99A62]/35">
                  {PLATFORM_CAPABILITIES.map((cap) => (
                    <div
                      key={cap.index}
                      className="group grid grid-cols-1 gap-3 py-5 transition-colors hover:bg-[#F2EBDD]/[0.03] sm:grid-cols-12 sm:px-3"
                    >
                      <div className="font-serif text-xl italic text-[#B99A62] sm:col-span-1">
                        {cap.index}
                      </div>
                      <div className="sm:col-span-8">
                        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#B99A62]/90">
                          {cap.module}
                        </div>
                        <h3 className="mt-1 font-serif text-xl font-medium text-[#F2EBDD]">
                          {cap.title}
                        </h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#D6C1A0]/85">
                          {cap.summary}
                        </p>
                      </div>
                      <div className="flex items-center sm:col-span-3 sm:justify-end">
                        <Link
                          href={cap.href}
                          className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#F2EBDD] underline-offset-4 transition-colors hover:text-[#B99A62] hover:underline"
                        >
                          <span>{cap.cta}</span>
                          <ArrowUpRight className="h-3 w-3" strokeWidth={1.6} />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </RevealOnScroll>
            </div>
          </div>
        </section>

        {/* ================================================================
            SECTION 5 — HOW CITYPULSE CAN MAKE AN IMPACT (5-STAGE HORIZONTAL STORY)
        ================================================================ */}
        <section
          id="impact"
          aria-labelledby="impact-heading"
          className="relative overflow-hidden bg-[#F2EBDD] py-20 sm:py-28"
        >
          <TopographicContours stroke="#B99A62" opacity={0.1} />

          <div className="relative z-10 mx-auto max-w-6xl px-6 sm:px-10">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <RevealOnScroll className="max-w-2xl">
                <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[#A75F43]">
                  Chapter 04 · Five Stages of Urban Intelligence
                </div>
                <h2
                  id="impact-heading"
                  className="mt-3 font-serif text-3xl font-medium leading-[1.12] tracking-tight text-[#20382C] sm:text-4xl lg:text-5xl"
                >
                  How CityPulse can{" "}
                  <span className="italic text-[#A75F43]">make an impact.</span>
                </h2>
              </RevealOnScroll>

              {/* Stage indicator & prev/next controls */}
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                  {IMPACT_STAGES.map((stage, idx) => (
                    <button
                      key={stage.num}
                      type="button"
                      onClick={() => scrollToStage(idx)}
                      aria-label={`Jump to stage ${stage.num}`}
                      className={`h-7 w-7 rounded-sm border transition-all duration-200 ${
                        activeStage === idx
                          ? "border-[#20382C] bg-[#20382C] font-semibold text-[#F2EBDD]"
                          : "border-[#D6C1A0] bg-[#FAF7F1] text-[#747B58] hover:border-[#B99A62] hover:text-[#20382C]"
                      }`}
                    >
                      {stage.num}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => scrollToStage(activeStage - 1)}
                    disabled={activeStage === 0}
                    aria-label="Previous impact stage"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-[#D6C1A0] bg-[#FAF7F1] text-[#20382C] transition-colors hover:border-[#20382C] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.6} />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToStage(activeStage + 1)}
                    disabled={activeStage === IMPACT_STAGES.length - 1}
                    aria-label="Next impact stage"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-[#D6C1A0] bg-[#FAF7F1] text-[#20382C] transition-colors hover:border-[#20382C] disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" strokeWidth={1.6} />
                  </button>
                </div>
              </div>
            </div>

            {/* Horizontal storytelling track */}
            <div
              ref={impactScrollRef}
              onScroll={handleImpactScroll}
              className="mt-10 flex snap-x snap-mandatory gap-5 overflow-x-auto pb-5"
            >
              {IMPACT_STAGES.map((stage, idx) => {
                const isForest = stage.tone === "forest";
                const isSand = stage.tone === "sand";
                return (
                  <motion.article
                    key={stage.num}
                    data-impact-card
                    initial={{ opacity: 0, y: 18 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ duration: 0.55, delay: idx * 0.06, ease: EDITORIAL_EASE }}
                    className={`relative flex min-h-[340px] w-[86vw] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-sm border p-7 sm:w-[400px] lg:w-[420px] ${
                      isForest
                        ? "border-[#B99A62]/45 bg-[#20382C] text-[#F2EBDD] shadow-forest-panel"
                        : isSand
                          ? "border-[#B99A62]/65 bg-[#E6DAC5] text-[#20382C] shadow-editorial"
                          : "border-[#D6C1A0] bg-[#FAF7F1] text-[#20382C] shadow-editorial"
                    }`}
                  >
                    {/* Subtle watermark stage numeral */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute -right-2 -top-4 select-none font-serif text-8xl font-semibold leading-none ${
                        isForest ? "text-[#F2EBDD]/[0.06]" : "text-[#20382C]/[0.06]"
                      }`}
                    >
                      {stage.num}
                    </span>

                    <div>
                      <div className="flex items-center justify-between">
                        <span
                          className={`font-mono text-xs font-semibold tracking-[0.22em] ${
                            isForest ? "text-[#B99A62]" : "text-[#A75F43]"
                          }`}
                        >
                          {stage.num} / 05
                        </span>
                        <ImpactStageGlyph index={idx} />
                      </div>

                      <div
                        className={`mt-6 font-mono text-[10px] uppercase tracking-[0.18em] ${
                          isForest ? "text-[#D6C1A0]/80" : "text-[#747B58]"
                        }`}
                      >
                        {stage.subtitle}
                      </div>

                      <h3
                        className={`mt-2 font-serif text-2xl font-medium leading-snug tracking-tight ${
                          isForest ? "text-[#F2EBDD]" : "text-[#20382C]"
                        }`}
                      >
                        {stage.num} — {stage.title}
                      </h3>
                    </div>

                    <div className="mt-6">
                      <div
                        className={`mb-4 h-px w-12 ${
                          isForest ? "bg-[#B99A62]" : "bg-[#A75F43]"
                        }`}
                      />
                      <p
                        className={`text-sm leading-relaxed ${
                          isForest ? "text-[#D6C1A0]/92" : "text-[#4A524C]"
                        }`}
                      >
                        {stage.body}
                      </p>
                    </div>
                  </motion.article>
                );
              })}
            </div>
          </div>
        </section>

        {/* ================================================================
            SECTION 6 — THE BIGGER VISION (FULL-SCREEN TRANSITIONING CITYSCAPE)
        ================================================================ */}
        <section
          id="vision"
          ref={visionRef}
          aria-labelledby="vision-heading"
          className="relative flex min-h-[92vh] items-center overflow-hidden bg-[#20382C] py-24 text-[#F2EBDD]"
        >
          {/* Base layer: ordinary urban challenge streetscape */}
          <motion.div
            aria-hidden="true"
            style={{ y: visionParallaxY }}
            className="pointer-events-none absolute -inset-y-12 inset-x-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/about-street-challenge.jpg"
              alt=""
              className="h-full w-full object-cover"
            />
          </motion.div>

          {/* Scroll-driven transition layer: cleaner, greener, organised streetscape */}
          <motion.div
            aria-hidden="true"
            style={{ y: visionParallaxY, opacity: visionCleanOpacity }}
            className="pointer-events-none absolute -inset-y-12 inset-x-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/about-street-envisioned.jpg"
              alt=""
              className="h-full w-full object-cover"
            />
          </motion.div>

          {/* Editorial deep-forest atmospheric veil */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#20382C]/88 via-[#20382C]/72 to-[#20382C]/92"
          />

          <div className="relative z-10 mx-auto max-w-4xl px-6 text-center sm:px-10">
            <RevealOnScroll>
              <div className="inline-flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.26em] text-[#B99A62]">
                <span className="inline-block h-px w-6 bg-[#B99A62]" />
                <span>Chapter 05 · The Bigger Vision</span>
                <span className="inline-block h-px w-6 bg-[#B99A62]" />
              </div>

              <h2
                id="vision-heading"
                className="mt-7 font-serif text-3xl font-medium leading-[1.14] tracking-tight text-[#F2EBDD] sm:text-5xl lg:text-[54px]"
              >
                &ldquo;A city shouldn&apos;t have to live with a problem just because{" "}
                <span className="italic text-[#D6C1A0]">
                  nobody noticed it in time.&rdquo;
                </span>
              </h2>

              <p className="mx-auto mt-8 max-w-2xl text-sm leading-[1.88] text-[#F2EBDD]/88 sm:text-base">
                I imagine a future where civic issues don&apos;t disappear into paperwork, where
                recurring sanitation problems can be identified through data, where vulnerable
                areas receive attention before conditions worsen, and where decisions are supported
                by evidence rather than guesswork.
              </p>

              <div className="mx-auto mt-10 max-w-2xl rounded-sm border border-[#B99A62]/55 bg-[#20382C]/82 px-6 py-5 text-left backdrop-blur-sm sm:px-8">
                <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#B99A62]">
                  A Clear Principle
                </div>
                <p className="mt-2 font-serif text-base leading-relaxed text-[#F2EBDD] sm:text-lg">
                  CityPulse is not a replacement for municipal authorities or on-ground action. It
                  is an attempt to give people and decision-makers better information to support
                  that action.
                </p>
              </div>
            </RevealOnScroll>
          </div>
        </section>

        {/* ================================================================
            SECTION 7 — MY PHILOSOPHY
        ================================================================ */}
        <section
          id="philosophy"
          aria-labelledby="philosophy-heading"
          className="relative overflow-hidden bg-[#F2EBDD] py-24 sm:py-32"
        >
          <TopographicContours stroke="#B99A62" opacity={0.12} />

          <div className="relative z-10 mx-auto max-w-4xl px-6 sm:px-10">
            <GondFiligreeDivider className="mb-14" />

            <RevealOnScroll className="text-center">
              <div className="font-mono text-[10px] uppercase tracking-[0.26em] text-[#A75F43]">
                Chapter 06 · Philosophy
              </div>

              <h2
                id="philosophy-heading"
                className="mt-6 font-serif text-3xl font-medium leading-[1.15] tracking-tight text-[#20382C] sm:text-5xl lg:text-[56px]"
              >
                I don&apos;t just want to write code.
                <span className="mt-2 block italic text-[#A75F43]">
                  I want to build things that matter.
                </span>
              </h2>

              <p className="mx-auto mt-8 max-w-2xl text-sm leading-[1.88] text-[#4A524C] sm:text-base">
                I&apos;m constantly learning, experimenting, questioning and building. I believe
                the best ideas don&apos;t come from knowing everything, but from being curious
                enough to explore what hasn&apos;t been done.
              </p>

              {/* Currently exploring ledger */}
              <div className="mx-auto mt-12 max-w-2xl border-y border-[#D6C1A0] py-6">
                <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-[#747B58]">
                  Currently exploring
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 font-serif text-base text-[#20382C] sm:text-lg">
                  {EXPLORATION_TOPICS.map((topic, idx) => (
                    <span key={topic} className="inline-flex items-center gap-3">
                      <span>{topic}</span>
                      {idx < EXPLORATION_TOPICS.length - 1 && (
                        <span aria-hidden="true" className="text-[#B99A62]">
                          ·
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              {/* Personal closing quote & attribution */}
              <div className="mt-12">
                <p className="font-serif text-xl italic text-[#20382C] sm:text-2xl">
                  &ldquo;Building with curiosity. Thinking beyond code. Creating with
                  purpose.&rdquo;
                </p>
                <div className="mt-4 font-mono text-xs uppercase tracking-[0.24em] text-[#A75F43]">
                  — Kratika Tugnawat
                </div>
              </div>

              {/* Central message plaque */}
              <div className="mx-auto mt-12 max-w-xl rounded-sm border border-[#D6C1A0] bg-[#FAF7F1] px-6 py-4 shadow-editorial">
                <p className="text-xs leading-relaxed text-[#4A524C]">
                  Built by <strong className="font-semibold text-[#20382C]">Kratika Tugnawat</strong>
                  . Inspired by the belief that technology can help create better cities.
                </p>
              </div>
            </RevealOnScroll>
          </div>
        </section>
      </main>

      {/* ================================================================
          SECTION 8 — CLOSING EDITORIAL FOOTER
      ================================================================ */}
      <footer className="relative overflow-hidden border-t border-[#B99A62]/40 bg-[#20382C] text-[#F2EBDD]">
        <TopographicContours stroke="#D6C1A0" opacity={0.07} />

        <div className="relative z-10 mx-auto max-w-6xl px-6 py-16 sm:px-10">
          <div className="grid grid-cols-1 gap-10 border-b border-[#B99A62]/25 pb-12 md:grid-cols-12">
            {/* Brand column */}
            <div className="md:col-span-5">
              <div className="flex items-center gap-3">
                <CityPulseEmblem className="h-9 w-9" tone="ivory" />
                <span className="font-serif text-2xl font-semibold tracking-[0.06em] text-[#F2EBDD]">
                  CITYPULSE
                </span>
              </div>
              <p className="mt-4 font-serif text-lg italic text-[#D6C1A0]">
                &ldquo;Understand your city. Before it changes.&rdquo;
              </p>
              <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.18em] text-[#B99A62]">
                Created by Kratika Tugnawat.
              </p>
              <div className="mt-6">
                <Link
                  href="/"
                  className="group inline-flex h-10 items-center gap-2 rounded-sm bg-[#F2EBDD] px-5 text-xs font-semibold tracking-wide text-[#20382C] transition-colors hover:bg-[#FAF7F1]"
                >
                  <span>Back to Homepage</span>
                  <ArrowRight
                    className="h-3.5 w-3.5 text-[#A75F43] transition-transform duration-200 group-hover:translate-x-0.5"
                    strokeWidth={1.8}
                  />
                </Link>
              </div>
            </div>

            {/* Platform navigation */}
            <div className="md:col-span-4">
              <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#B99A62]">
                Explore CityPulse
              </div>
              <ul className="mt-4 grid grid-cols-2 gap-y-2.5 text-xs text-[#D6C1A0]">
                {(
                  [
                    ["/", "CityTwin Map"],
                    ["/report", "Report Issue"],
                    ["/my-reports", "My Reports"],
                    ["/officer", "Officer Queue"],
                    ["/admin", "Admin Console"],
                    ["/assistant", "PulseAI Assistant"],
                    ["/login", "Sign In"],
                  ] as const
                ).map(([href, label]) => (
                  <li key={href}>
                    <Link
                      href={href}
                      className="transition-colors hover:text-[#F2EBDD] hover:underline underline-offset-4"
                    >
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* Project & Geography */}
            <div className="md:col-span-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#B99A62]">
                Project &amp; Coordinates
              </div>
              <div className="mt-4 space-y-2.5 font-mono text-[11px] text-[#D6C1A0]/85">
                <div className="flex items-center gap-2">
                  <Compass className="h-3.5 w-3.5 text-[#B99A62]" strokeWidth={1.5} />
                  <span>
                    {city.name}, {city.state}
                  </span>
                </div>
                <div className="tabular-nums text-[#D6C1A0]/70">
                  {city.centerLat.toFixed(4)}N {city.centerLon.toFixed(4)}E
                </div>
                <a
                  href="https://github.com/kratikatugnawat12-web/citypulse-indore"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 pt-1 text-[#F2EBDD] transition-colors hover:text-[#B99A62]"
                >
                  <Github className="h-3.5 w-3.5" strokeWidth={1.6} />
                  <span>GitHub Repository</span>
                  <ArrowUpRight className="h-3 w-3" strokeWidth={1.6} />
                </a>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#D6C1A0]/65">
            <span>{city.municipalBody} · H3 RES-{city.h3Resolution}</span>
            <span>Built by Kratika Tugnawat</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
