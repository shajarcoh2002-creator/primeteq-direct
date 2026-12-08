// Pricing engine — pure functions, safe to import anywhere.
//
// OFFER (good condition, unlocked) =
//   resale × (1 − marketplace fee − risk − hold depreciation − margin) − refurb − shipping
//   × brand calibration
// then × carrier adjustment × condition adjustment, rounded down to whole dollars.
//
// resale = manual resale price if set, otherwise launch price × resale curve(age in months).
//
// TRADE-IN ANCHOR (takes priority when a model has one):
//   base = anchor × storage factor, where the anchor is what we pay for the model's HIGHEST storage
//   (best condition, unlocked) — based on Apple Trade In's "up to" value. Smaller storage gets
//   anchor × effective launch price(storage) / effective launch price(top storage), using the same
//   storagePremiumPct rule as the resale estimate (matches Gazelle's real storage spread).

import type { CarrierId, CurveId, DeviceModel, StorageOption } from "@/data/catalog";
import { storageSlug } from "@/data/catalog";

/** Conditions with their own % setting (cracks have theirs in crackPct). */
export type BaseCondition = "flawless" | "good" | "fair" | "poor" | "broken";
export type CrackCondition = "crack_back" | "crack_front" | "crack_both";
export type Condition = BaseCondition | CrackCondition;
export const CONDITIONS: Condition[] = ["flawless", "good", "fair", "poor", "crack_back", "crack_front", "crack_both", "broken"];
export type Cracks = "none" | "front" | "back" | "both";

export const CONDITION_LABELS: Record<Condition, string> = {
  flawless: "Flawless or like new",
  good: "Lightly used",
  fair: "Scratched or scuffed",
  poor: "Damaged (dents, chips, bent)",
  crack_back: "Cracked back",
  crack_front: "Cracked front (screen)",
  crack_both: "Cracked front and back",
  broken: "Doesn’t power on / not fully working",
};

export interface PricingSettings {
  costs: {
    marketplaceFeePct: number;
    refurbCost: number;
    shippingCost: number;
    riskPct: number;
    holdDepreciationPct: number;
    marginPct: number;
  };
  conditionPct: Record<BaseCondition, number>;
  /** % of the “good” offer paid for each kind of crack. */
  crackPct: Record<CrackCondition, number>;
  carrierPct: Record<CarrierId, number>;
  /** [ageMonths, % of launch price] points, interpolated linearly. */
  curves: Record<CurveId, [number, number][]>;
  calibrationPct: Record<CurveId, number>;
  /** Share (%) of the extra launch price of a bigger storage tier that a used device keeps. */
  storagePremiumPct: number;
  offerValidDays: number;
  /** Offers below this (USD) aren't shown: the site sends the customer to WhatsApp instead. */
  minOffer: number;
  /** Bumped when defaults change in a way saved settings must pick up (see mergeSettings). */
  version: number;
}

export const SETTINGS_VERSION = 2;

export const CURVE_LABELS: Record<CurveId, string> = {
  "apple-phone": "iPhone",
  samsung: "Samsung",
  google: "Google Pixel",
  "apple-tablet": "iPad",
};

// Defaults calibrated against a live Gazelle quote (Oct 2026):
// iPhone 17 Pro 256GB Unlocked → $663 / $663 / $636 / $378 / $274.
// Condition ratios come from that quote; curves and carrier adjustments are
// industry estimates to be refined with the calibration tool.
export const DEFAULT_SETTINGS: PricingSettings = {
  costs: {
    marketplaceFeePct: 12,
    refurbCost: 15,
    shippingCost: 20,
    riskPct: 3,
    holdDepreciationPct: 4.5,
    marginPct: 7,
  },
  // Checked against Gazelle (Dec 2026, iPhone 17 Pro): Gazelle pays 96% scratched, 58% damaged,
  // 54–58% any crack, ~45% not working. We stay above it in every condition, and a cracked phone
  // always pays more than one that doesn't work.
  conditionPct: { flawless: 100, good: 100, fair: 96, poor: 57, broken: 45 },
  crackPct: { crack_back: 70, crack_front: 60, crack_both: 55 },
  // AT&T from Gazelle (17 Pro Max 1TB: $726 AT&T vs $811 unlocked); T-Mobile and Verizon assumed the same until checked.
  // Panama: Más Móvil priced like a US carrier lock, Tigo like unlocked (per business decision).
  carrierPct: { unlocked: 100, att: 89.5, tmobile: 89.5, verizon: 89.5, masmovil: 89.5, tigo: 100, other: 80, wifi: 100, cellular: 108 },
  curves: {
    "apple-phone": [[0, 93], [6, 90], [12, 88], [24, 68], [36, 52], [48, 38], [60, 27], [72, 18], [84, 12], [96, 8], [120, 5]],
    samsung: [[0, 80], [6, 70], [12, 60], [24, 42], [36, 30], [48, 20], [60, 13], [72, 8], [96, 4]],
    google: [[0, 75], [6, 62], [12, 52], [24, 36], [36, 24], [48, 15], [60, 9], [84, 4]],
    "apple-tablet": [[0, 85], [12, 75], [24, 60], [36, 48], [48, 37], [60, 28], [84, 15], [120, 7]],
  },
  // iPhone 101.5%: best fit to 4 Gazelle references (all within ±1.5%). Other brands not calibrated yet.
  calibrationPct: { "apple-phone": 101.5, samsung: 100, google: 100, "apple-tablet": 100 },
  // Gazelle, Oct 2026: iPhone 17 Pro Max 256GB → 1TB unlocked = $745 → $811 (+$66 for +$400 at launch).
  storagePremiumPct: 26,
  offerValidDays: 15,
  minOffer: 20,
  version: SETTINGS_VERSION,
};

/**
 * Trade-in anchors: offer (USD) for each model's highest storage, best condition, unlocked.
 * Seeded from Apple Trade In (US, Dec 2026) with our own prices where Apple's didn't work for us.
 * Editable per model in the admin catalog; models without one use the resale formula.
 */
export type AnchorPrices = Record<string, number>;

export const DEFAULT_ANCHORS: AnchorPrices = {
  // Our prices
  "iphone-17-pro-max": 750,
  "iphone-17-pro": 700,
  "iphone-17": 550,
  "iphone-16-pro-max": 550,
  "iphone-16-pro": 500,
  "iphone-16-plus": 410,
  "iphone-16": 400,
  "iphone-14-pro-max": 315,
  "iphone-14-plus": 207,
  // Apple Trade In values as listed
  "iphone-air": 615,
  "iphone-16e": 285,
  "iphone-15-pro-max": 445,
  "iphone-15-pro": 365,
  "iphone-15-plus": 325,
  "iphone-15": 305,
  "iphone-14-pro": 285,
  "iphone-14": 195,
  "iphone-13-pro-max": 330,
  "iphone-13-pro": 265,
  "iphone-13": 180,
};

/** Launch price of a storage tier, keeping only storagePremiumPct of the extra over the base tier. */
function effectiveMsrp(model: DeviceModel, storage: StorageOption, settings: PricingSettings) {
  const baseMsrp = Math.min(...model.storage.map((o) => o.msrp));
  return baseMsrp + ((storage.msrp - baseMsrp) * settings.storagePremiumPct) / 100;
}

/** Share of the top-storage price that a given storage tier is worth (1 for the top tier). */
export function storageFactor(model: DeviceModel, storage: StorageOption, settings: PricingSettings) {
  const top = model.storage.reduce((a, b) => (b.msrp > a.msrp ? b : a));
  return effectiveMsrp(model, storage, settings) / effectiveMsrp(model, top, settings);
}

/** Manual resale prices (good condition, unlocked), keyed by `${modelSlug}__${storage}`. */
export type ResaleOverrides = Record<string, number>;

export const resaleKey = (modelSlug: string, storage: string) => `${modelSlug}__${storageSlug(storage)}`;

export function ageInMonths(released: string, now: Date) {
  const days = (now.getTime() - new Date(`${released}T00:00:00Z`).getTime()) / 86_400_000;
  return Math.max(0, days / 30.4375);
}

export function curveValue(points: [number, number][], age: number) {
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  if (age <= sorted[0][0]) return sorted[0][1];
  for (let i = 1; i < sorted.length; i++) {
    const [x1, y1] = sorted[i];
    const [x0, y0] = sorted[i - 1];
    if (age <= x1) return y0 + ((age - x0) / (x1 - x0)) * (y1 - y0);
  }
  return sorted[sorted.length - 1][1];
}

export interface ResaleEstimate {
  resale: number;
  source: "manual" | "curve";
  ageMonths: number;
  curvePct: number;
}

export function estimateResale(
  model: DeviceModel,
  storage: StorageOption,
  settings: PricingSettings,
  overrides: ResaleOverrides,
  now: Date,
): ResaleEstimate {
  const ageMonths = ageInMonths(model.released, now);
  const curvePct = curveValue(settings.curves[model.curve], ageMonths);
  const manual = overrides[resaleKey(model.slug, storage.label)];
  if (manual && manual > 0) return { resale: manual, source: "manual", ageMonths, curvePct };
  // Used buyers pay only part of the launch-price premium for extra storage.
  return { resale: (effectiveMsrp(model, storage, settings) * curvePct) / 100, source: "curve", ageMonths, curvePct };
}

/** Base offer: good condition, unlocked, after calibration — before carrier/condition. */
export function baseOffer(resale: number, curve: CurveId, settings: PricingSettings) {
  const c = settings.costs;
  const pctDeductions = (c.marketplaceFeePct + c.riskPct + c.holdDepreciationPct + c.marginPct) / 100;
  const raw = resale * (1 - pctDeductions) - c.refurbCost - c.shippingCost;
  return (raw * settings.calibrationPct[curve]) / 100;
}

/** % of the “good” offer paid for a condition. */
export function conditionPctOf(settings: PricingSettings, condition: Condition): number {
  if (condition in settings.crackPct) return settings.crackPct[condition as CrackCondition];
  return settings.conditionPct[condition as BaseCondition];
}

/** Whole-dollar offer, or 0 when it's under minOffer (no automatic offer: send to WhatsApp). */
export function finalOffer(base: number, carrier: CarrierId, condition: Condition, settings: PricingSettings) {
  const value = (base * settings.carrierPct[carrier] * conditionPctOf(settings, condition)) / 10_000;
  // Tiny epsilon so float noise (e.g. 749.9999) doesn't round an exact price down a dollar.
  const offer = Math.floor(value + 1e-9);
  return offer < settings.minOffer ? 0 : offer;
}

export interface Quote {
  resale: ResaleEstimate;
  /** Set when the offer comes from a trade-in anchor instead of the resale formula. */
  anchor: number | null;
  base: number;
  offers: Record<Condition, number>;
}

export function quoteVariant(
  model: DeviceModel,
  storage: StorageOption,
  carrier: CarrierId,
  settings: PricingSettings,
  overrides: ResaleOverrides,
  anchors: AnchorPrices = {},
  now = new Date(),
): Quote {
  const resale = estimateResale(model, storage, settings, overrides, now);
  const anchor = anchors[model.slug] > 0 ? anchors[model.slug] : null;
  const base = anchor ? anchor * storageFactor(model, storage, settings) : baseOffer(resale.resale, model.curve, settings);
  const offers = Object.fromEntries(
    CONDITIONS.map((c) => [c, finalOffer(base, carrier, c, settings)]),
  ) as Record<Condition, number>;
  return { resale, anchor, base, offers };
}

/** Questionnaire answers → condition tier (same logic as the quote flow). */
export interface Answers {
  powersOn: boolean;
  functional: boolean;
  /** true only when cracks === "none". Kept for older orders. */
  noCracks: boolean;
  /** Where the device is cracked. Missing on older orders. */
  cracks?: Cracks;
  cosmetic: "flawless" | "good" | "fair" | "poor" | null;
}

const CRACK_CONDITION: Record<Exclude<Cracks, "none">, CrackCondition> = { back: "crack_back", front: "crack_front", both: "crack_both" };

export function conditionFromAnswers(a: Partial<Answers>): Condition | null {
  if (a.powersOn === false || a.functional === false) return "broken";
  if (a.cracks && a.cracks !== "none") return CRACK_CONDITION[a.cracks];
  if (a.cracks === undefined && a.noCracks === false) return "crack_both";
  if (a.powersOn && a.functional && (a.cracks === "none" || a.noCracks) && a.cosmetic) return a.cosmetic;
  return null;
}

/** Deep-merge saved settings over defaults so new fields always have a value. */
export function mergeSettings(saved: Partial<PricingSettings> | null | undefined): PricingSettings {
  const d = DEFAULT_SETTINGS;
  if (!saved) return structuredClone(d);
  // v2 (Dec 2026): new condition %, separate crack %, and a $20 minimum. Settings saved before
  // that keep their costs/curves/carriers but take the new condition values.
  const outdated = (saved.version ?? 1) < 2;
  return {
    costs: { ...d.costs, ...saved.costs },
    conditionPct: outdated ? { ...d.conditionPct } : { ...d.conditionPct, ...saved.conditionPct },
    crackPct: outdated ? { ...d.crackPct } : { ...d.crackPct, ...saved.crackPct },
    carrierPct: { ...d.carrierPct, ...saved.carrierPct },
    curves: { ...d.curves, ...saved.curves },
    calibrationPct: { ...d.calibrationPct, ...saved.calibrationPct },
    storagePremiumPct: saved.storagePremiumPct ?? d.storagePremiumPct,
    offerValidDays: saved.offerValidDays ?? d.offerValidDays,
    minOffer: outdated ? d.minOffer : (saved.minOffer ?? d.minOffer),
    version: SETTINGS_VERSION,
  };
}
