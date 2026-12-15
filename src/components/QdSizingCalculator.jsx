import React, { createContext, useContext, useId, useRef, useState } from 'react'
import {
  runQdSizing,
  WORKED_EXAMPLE,
  QD65_EXAMPLE,
  DONOBRACE_SET,
  QD65_SET,
  rb16Factor,
  isRoofBracing,
  D_SLIP,
  D_STOP,
  D_ULS,
  eta,
  sd,
  spFactor,
  spSLS,
  FPH_CAP,
  DRIFT_LIMIT,
  hazardC,
  hazardCs,
  kMu,
  devicesOf,
  isFloorSpectrum,
  ch0,
  floorHeightCoeff,
  partShape,
  partForceC,
  floorDemand,
} from '../lib/qdSizing'
// Noto Sans for the summary PDF: the built-in PDF fonts can't draw μ, φ, Δ or θ.
import regularFontUrl from '../assets/fonts/NotoSans-Regular.ttf?url'
import boldFontUrl from '../assets/fonts/NotoSans-Bold.ttf?url'

// ─────────────────────────────────────────────────────────────────────────────
// Product: the main page (QD105 / QD155 / QD280 with DonoBrace) or the QD65 page
// (QD65 with RB16 ReidBrace, unlinked). The engine's product set carries the
// numbers; this carries the page text that differs.
// ─────────────────────────────────────────────────────────────────────────────

const PRODUCTS = {
  donobrace: {
    key: 'donobrace',
    set: DONOBRACE_SET,
    example: WORKED_EXAMPLE,
    url: 'seismicshift.nz/quake-defender/sizing-calculator/',
    basisLine: 'Quake Defender Indicative NZ Single-Storey Design Methodology V26.10; NZS 1170.5:2004',
    exampleButton: 'Load worked example',
    exampleNote: 'Opens with the methodology worked example: a DB20 model of one 7.5 × 6.0 m bay, Z = 0.3, soil D.',
  },
  qd65: {
    key: 'qd65',
    set: QD65_SET,
    example: QD65_EXAMPLE,
    url: 'seismicshift.nz/quake-defender/sizing-calculator-qd65/',
    basisLine: 'Quake Defender Indicative NZ Single-Storey Design Methodology V26.10 checks with QD65-RB3 product data (not in the V26.10 product table) and RB16 ReidBrace; NZS 1170.5:2004',
    exampleButton: 'Load example',
    exampleNote: 'Opens with an illustrative example, not from the methodology: one braced line with 9 m RB16 braces at 40°, Z = 0.2, soil D.',
  },
}
const ProductContext = createContext(PRODUCTS.donobrace)
const useProduct = () => useContext(ProductContext)
const isRb = (P) => P.key === 'qd65'
const multiSize = (P) => P.set.sizes.length > 1

const BRAND = '#17638f'
const EQ = '#c07c1c'
const MARGIN = '#16a34a'

const FIELD_CLASS =
  'w-full text-[0.98rem] font-medium text-slate-900 px-3.5 py-2.5 border-2 border-slate-200 rounded-xl bg-white focus:outline-none focus:border-[#17638f] focus:ring-2 focus:ring-[#17638f]/20 transition motion-reduce:transition-none'
const FIELD_INVALID_CLASS =
  'w-full text-[0.98rem] font-medium text-slate-900 px-3.5 py-2.5 border-2 border-red-600 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-red-600/20 transition motion-reduce:transition-none'
// Not uppercase like the site's other field labels: text-transform would turn
// δ into Δ, μ into Μ and T,e into T,E, which changes what the symbols mean.
const LABEL_CLASS = 'block text-sm font-black tracking-tight text-slate-700 mb-1.5'
const BUTTON_FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#17638f]/40 focus-visible:ring-offset-2'

// ─────────────────────────────────────────────────────────────────────────────
// Terms
// ─────────────────────────────────────────────────────────────────────────────

// The methodology's notation, trimmed to the terms this page uses.
const terms = (P) => (isRb(P) ? TERMS_QD65 : TERMS)

const TERMS = [
  ['Limit states and hazard', [
    ['SLS', 'Serviceability limit state, NZS 1170.5 (R,s = 0.25 here).'],
    ['ULS', 'Ultimate limit state, NZS 1170.5.'],
    ['CALS', 'Collapse avoidance limit state: 1.5 × the ULS hazard (λ = 1.5).'],
    ['Z, R,u, R,s', 'NZS 1170.5 hazard factor and the ULS and SLS return period factors.'],
    ['λ', 'Hazard scale: 1.0 at ULS and 1.5 at CALS.'],
    ['S,p', 'Structural performance factor, NZS 3404 Cl 12.2.2.1.'],
    ['S,p,DDBD', 'Factor on the demand spectrum for the displacement-based checks, (1 + S,p) / 2 (Marriott 2018).'],
    ['k,dm', 'NZS 1170.5 Cl 7.3 drift modification factor.'],
    ['Floor spectrum', 'NZS 1170.5 Section 8 spectrum for a part: C,p(T) = C(0) × C,Hi × C,i(T), with C(0) = C,h(0) × Z × R. Used in place of the site spectrum when the braced structure sits on a stiffer structure below, such as a podium. Capped at 3.6 g (F,ph ≤ 3.6 W,p, cl 8.5.1). For the QD checks the displacement is held at its peak from about 1.17 s, where the C,i shape would otherwise give a softer structure less displacement.'],
    ['C,Hi', 'NZS 1170.5 cl 8.3 floor height coefficient, from h,i (height of the attachment above the structural base) and h,n (height to the uppermost seismic weight).'],
    ['C,i(T)', 'NZS 1170.5 cl 8.4 part spectral shape coefficient: 2.0 up to 0.75 s, falling to 0.5 at 1.5 s.'],
    ['C,ph', 'NZS 1170.5 Table 8.2 part response factor: 1.0 at μ,p = 1.0, 0.85 at 1.25, 0.55 at 2.0 and 0.45 from 3.0. Used for the brace-alone comparison; the QD checks take the QD damping instead.'],
    ['ADRS','Acceleration-displacement response spectrum: V/W against Δ, with the demand spectra and the capacity curve on the same axes.'],
  ]],
  ['DonoBrace', [
    ['SRF', "DonoBrace stiffness reduction factor, from DonoBrace's design guidance. It reduces the bar's axial stiffness in the model: k,rod = SRF × A × E/L. This page uses DB15 0.8, DB20 0.6 and DB25 0.5. Displacements use the SRF stiffness; the DonoBrace-alone comparison takes its period from the full bar area."],
    ['k,rod', 'DonoBrace axial stiffness, SRF × A × E/L.'],
    ['N,t, φN,t', 'DonoBrace nominal section capacity in tension, A × f,y (NZS 3404 Cl 7.2), and design capacity, φ = 0.9.'],
  ]],
  ['Quake Defender (QD)', [
    ['F,slip', 'Nominal activation (slip) force, reached at δ,slip = 1 mm.'],
    ['F,ult', 'Nominal loading force at the hard stop, δ,stop.'],
    ['F,restoring', 'Nominal force at the start of the return curve from δ,stop.'],
    ['F,residual', 'Nominal force at the end of the return curve, where the QD relocks.'],
    ['F,max', 'Upper-bound QD force (UBH at δ,stop), for capacity design of the load path.'],
    ['Nominal, LBH, UBH', 'The nominal loop, and the upper- and lower-bound loops with the friction increased or reduced by 0.1 F,slip.'],
    ['Pair', 'Two QDs per brace, one at each end, in series: both carry the brace force and their travel adds. Checked at nominal, and with one device at LBH or UBH and the other at nominal, when the weaker device runs ahead.'],
    ['δ', 'QD axial deformation, of each device where there are two per brace.'],
    ['δ,ULS', 'Maximum QD deformation at ULS: 33 mm = δ,stop / 1.5.'],
    ['δ,stop', 'QD deformation at the hard stop (50 mm); may be reached at CALS, not at ULS.'],
    ['k,0', 'QD activation stiffness, F,slip / δ,slip.'],
  ]],
  ['Forces, displacements and periods', [
    ['θ', 'Brace angle to the direction of loading: to the horizontal for wall bracing, in plan for roof bracing.'],
    ['F,b,E, F,b,SLS, F,b,wind', 'Critical brace forces: elastic ULS, SLS and ULS wind.'],
    ['Δ', 'Displacement of the deformation-control coordinate: the top of the braced wall line, or the peak of the roof bracing (T06).'],
    ['Δ,y', 'Δ at QD activation on the nominal backbone.'],
    ['Δ,stop', 'Δ at which the governing QD reaches δ,stop.'],
    ['Δ,lim', 'Governing ULS displacement limit (Step 2).'],
    ['μ', 'Displacement ductility, Δ at the performance point ÷ Δ,y.'],
    ['μ,eq', 'Equivalent ductility for a force-based check: the μ that, in C,d = C(T) S,p ÷ k,μ, gives the base shear at the ULS performance point. Not the displacement ductility.'],
    ['T,e', 'Elastic period of the DonoBrace-only model (no QD).'],
    ['T,eff, ξ,eff', 'Effective (secant) period and equivalent viscous damping at a performance point: 5% inherent plus hysteretic.'],
    ['V/W', 'Base shear coefficient: storey shear ÷ seismic weight.'],
    ['Rayleigh period', 'The period the 0.1g case implies, 2π √(Δ ÷ 0.1g) (NZS 1170.5 cl 4.1.2.1). It should match T,e; for T06, Δ is the single-mass displacement.'],
    ['Γ', 'T06: first-mode participation factor at the peak of the roof bracing, for equal panels and equal seismic weight on each frame line. The peak roof displacement ÷ Γ is the equivalent single-mass displacement.'],
  ]],
]

// QD65 page: ReidBrace in place of DonoBrace, and the QD65 loop (F,ult at 30 mm, bounds from the product data).
const TERMS_QD65 = TERMS.map(([group, rows]) => {
  if (group === 'DonoBrace') {
    return ['ReidBrace (RB16)', [
      ['E,eq', 'ReidBrace equivalent elastic modulus, 200,000 × L ÷ (2170 + L) MPa for RB16, with L the total brace length in mm, used with the gross bar area (Holmes Solutions RB32 test summary for Ramset, 2024, Table 5). E,eq ÷ E is the stiffness factor: displacements use E,eq; the ReidBrace-alone comparison takes its period from the full modulus.'],
      ['N,t, φN,t', 'RB16 nominal capacity in tension, A × f,y for grade 500E ReidBar (N,nom), and design capacity, φ = 0.9.'],
      ['φ,oms', 'ReidBrace overstrength factor on N,nom: 1.0 for Category 4 and 1.25 for Category 3 (Holmes Solutions 2024, Table 4).'],
    ]]
  }
  if (group === 'Quake Defender (QD)') {
    return [group, rows.map(([t, d]) => {
      if (t === 'F,ult') return [t, 'Nominal loading force at δ = 30 mm. The loading line continues straight to the hard stop at 50 mm.']
      if (t === 'Nominal, LBH, UBH') return [t, 'The nominal loop and the lower- and upper-bound loops, all from the QD65 product data.']
      return [t, d]
    })]
  }
  return [group, rows.map(([t, d]) => (t === 'T,e' ? [t, 'Elastic period of the ReidBrace-only model (no QD).'] : [t, d]))]
})

function TermsButton({ onOpen }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`font-bold underline decoration-dotted underline-offset-2 hover:decoration-solid ${BUTTON_FOCUS}`}
      style={{ color: BRAND }}
    >
      Terms and abbreviations
    </button>
  )
}

// Native modal dialog: Escape closes it, focus is trapped and returned. A click on
// the backdrop (the dialog element itself, outside the panel) also closes it.
function TermsDialog({ dialogRef }) {
  const P = useProduct()
  const titleId = useId()
  const close = () => dialogRef.current?.close()
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={(e) => { if (e.target === e.currentTarget) close() }}
      className="m-auto w-[calc(100%-2rem)] max-w-2xl max-h-[85vh] rounded-2xl p-0 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="sticky top-0 bg-white border-b border-slate-100 px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
        <h2 id={titleId} className="text-xl font-black tracking-tighter text-slate-900">Terms and abbreviations</h2>
        <button
          type="button"
          onClick={close}
          className={`font-bold text-sm px-4 py-1.5 rounded-full border-2 border-slate-300 text-slate-600 bg-white hover:border-slate-400 ${BUTTON_FOCUS}`}
        >
          Close
        </button>
      </div>
      <div className="px-5 sm:px-6 py-5 space-y-6">
        {terms(P).map(([group, rows]) => (
          <section key={group}>
            <h3 className="text-sm font-black text-slate-400 mb-2">{group}</h3>
            <dl className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm leading-relaxed">
              {rows.map(([term, def]) => (
                <React.Fragment key={term}>
                  <dt className="font-black text-slate-900">{term}</dt>
                  <dd className="text-slate-600">{def}</dd>
                </React.Fragment>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Inputs
// ─────────────────────────────────────────────────────────────────────────────

// Numeric fields, with the same bounds as the reference prototype. pShare is
// entered as a percentage and divided by 100 before it reaches the engine.
const NUMERIC = {
  braceLength: { label: 'RB16 brace length L (m)', min: 0.5, help: 'Total length of the critical brace, for the ReidBrace stiffness E,eq = 200,000 × L ÷ (2170 + L) MPa (L in mm).' },
  angle: { label: 'Brace angle to the direction of loading, θ (°)', min: 5, max: 85, help: 'Direction of loading means the horizontal loading axis parallel to the braced frame.' },
  Te: { label: 'Elastic period T,e (s)', min: 0.02, help: 'From your model, in this direction.' },
  Fe: { label: 'Critical brace force (kN)', min: 0.1 },
  ee: { label: 'Critical brace axial elongation (mm)', min: 0.01 },
  De: { label: 'Roof displacement (mm)', min: 0.01, help: 'At the top of the braced wall line, the deformation-control point.' },
  panels: { label: 'Roof bracing panels between the walls', min: 2, max: 40, integer: true, help: 'The number of truss panels in the roof bracing between the two walls it spans between. Assumes equal panels, equal seismic weight on each frame line and walls that do not move.' },
  pShare: { label: 'Storey shear taken by other elements (%)', min: 0, max: 90, help: 'Portal frame weak-axis bending, out-of-plane walls or other elements acting in parallel with the braces in this direction. Usually taken as 0.' },
  h: { label: 'Storey height h (m)', min: 0.5, help: 'For drift and P-delta.' },
  Z: { label: 'Hazard factor Z', min: 0.05 },
  R: { label: 'Return period factor R,u', min: 0.1 },
  faultD: { label: 'Distance to nearest major fault D (km)', min: 0, help: 'Shortest distance to a fault in NZS 1170.5 Table 3.6 (Alpine, Wellington, Wairarapa and others). Over 20 km means not near-fault. Within 20 km is outside the Quake Defender methodology; contact Seismic Shift.' },
  hi: { label: 'Height of the attachment h,i (m)', min: 0, help: 'Height of the floor the braced structure sits on, above the structural base (NZS 1170.5 cl 8.3).' },
  hn: { label: 'Building height h,n (m)', min: 0.5, help: 'From the structural base to the uppermost seismic weight or mass (NZS 1170.5 cl 8.3).' },
  wind: { label: 'ULS wind force in the critical brace (kN)', min: 0 },
  Sp: { label: 'S,p at ULS', min: 0.5, max: 1, help: 'NZS 3404 Cl 12.2.2.1' },
  Rs: { label: 'SLS return period factor R,s', min: 0.1 },
  lamC: { label: 'CALS hazard factor λ', min: 1 },
  kdm: { label: 'Drift modification k,dm', min: 1 },
}

// How S,p is applied to the demand spectrum. The engine's spFactor() is the one
// source of truth for the multiplier; these are only the labels.
const SP_METHOD_OPTIONS = [
  { key: 'marriott', label: 'Marriott 2018', help: 'Spectrum × S,p,DDBD = (1 + S,p) / 2 (Marriott 2018, BNZSEE 51(3)). The methodology basis (Step 2).' },
  { key: 'unity', label: 'S,p = 1.0', help: 'Comparison only, outside the methodology. No S,p reduction on the spectrum; the μ > 1.25 ductility check still applies.' },
  { key: 'c3', label: 'Assessment guidelines C3', help: 'Comparison only, outside the methodology. Spectrum × S,p in full, as for equivalent static analysis (Seismic Assessment Guidelines C3.10.2, 2025).' },
]
const SP_METHOD_LABEL = Object.fromEntries(SP_METHOD_OPTIONS.map((o) => [o.key, o.label]))

// Legend / calc-sheet text for the spectrum multiplier actually applied.
function spText(input) {
  const m = input.spMethod ?? 'marriott'
  const k = f(spFactor(input), 2)
  if (m === 'unity') return 'S,p = 1.0'
  if (m === 'c3') return `S,p = ${k}`
  return `S,p,DDBD = (1 + S,p)/2 = ${k}`
}

const SOIL_OPTIONS = [
  ['AB', 'A or B'],
  ['C', 'C'],
  ['D', 'D'],
  ['E', 'E'],
]

// Demand spectrum: the site spectrum, or the NZS 1170.5 Section 8 floor spectrum for a braced structure that is a part.
const SPECTRUM_OPTIONS = [
  ['site', 'Site spectrum (NZS 1170.5 Section 3)'],
  ['floor', 'Floor spectrum, as a part (Section 8)'],
]
const SPECTRUM_LABEL = Object.fromEntries(SPECTRUM_OPTIONS)
const SPECTRUM_HELP = {
  site: 'For a structure on the ground.',
  floor: 'For a braced structure on a stiffer structure below, such as a storey on a concrete podium: C,p(T) = C(0) C,Hi C,i(T). The QD checks take the QD damping on this spectrum, with no C,ph and no S,p at SLS. The spectrum is capped at 3.6 g (cl 8.5.1), and its displacement is held at its peak from about 1.17 s (see the note under the ADRS).',
}
// QDs per brace: one, or one at each end in series.
const DEVICES_OPTIONS = [
  ['1', 'One per brace (default)'],
  ['2', 'Two per brace, one at each end'],
]
const DEVICES_HELP = {
  1: 'One QD in each brace with QD.',
  2: 'Both QDs carry the brace force, so the travel adds: twice the stroke for the same brace. The pair is also checked with one device at LBH or UBH and the other at nominal.',
}
const pairText = (n) => (n === 2 ? 'Two per brace, one at each end' : 'One per brace')

// Methodology V26.10 page 2. T01 to T05 have QD in the wall bracing and calculate the same way. T06 has QD in the
// end panels of the roof bracing: the engine converts the peak roof displacement to an equivalent single mass.
const OUT_OF_SCOPE_TEXT = 'Currently out of scope of this web calculator - contact Seismic Shift.'
const TYPOLOGY_OPTIONS = [
  ['T01', 'T01 · Portal frame, single-tier wall bracing', 'QD at the base of each wall-brace diagonal.'],
  ['T02', 'T02 · Multiple bays of bracing', 'QD in multiple bays.'],
  ['T03', 'T03 · Twin-span portal frame', OUT_OF_SCOPE_TEXT],
  ['T04', 'T04 · Tall portal frame, stacked wall bracing', 'QD at the base of the lower tier only.'],
  ['T05', 'T05 · Flat-roof braced frame', OUT_OF_SCOPE_TEXT],
  ['T06', 'T06 · Portal frame with precast side wall', 'QD in the end panels of the roof bracing. The peak roof displacement is converted to an equivalent single mass (see your model).'],
]
const TYPOLOGY_LABEL = Object.fromEntries(TYPOLOGY_OPTIONS.map(([k, l]) => [k, l]))
const TYPOLOGY_HELP = Object.fromEntries(TYPOLOGY_OPTIONS.map(([k, , h]) => [k, h]))
const OUT_OF_SCOPE_TYPOLOGY = new Set(['T03', 'T05'])
// The page 2 drawing for each typology, as a reminder under the drop-down and in the summary PDF.
const TYPOLOGY_DRAWING = {
  T01: { caption: 'QD at the base of each wall-brace diagonal.', size: [753, 417] },
  T02: { caption: 'QD in multiple bays.', size: [771, 363] },
  T03: { caption: 'QD in both external walls and the valley line.', size: [757, 426] },
  T04: { caption: 'QD at the base of the lower tier only.', size: [758, 476] },
  T05: { caption: 'QD in every braced wall, both directions.', size: [751, 416] },
  T06: { caption: 'QD in the end panels of the roof bracing.', size: [753, 434] },
}
const typologyImage = (t) => `/images/quake-defender/typologies/${t}.png`
const typologyKey = (t, P) => `Methodology page 2. Red: Quake Defender. Blue: ${P.set.braceName} + Quake Defender. Dashed: bracing without QD.${t === 'T06' ? ' Grey panels: precast concrete wall.' : ''}`

function TypologyFigure({ typology }) {
  const P = useProduct()
  const d = TYPOLOGY_DRAWING[typology]
  if (!d) return null
  return (
    <figure className="m-0 max-w-sm">
      <img
        src={typologyImage(typology)}
        alt={`${TYPOLOGY_LABEL[typology]}: ${d.caption}`}
        width={d.size[0]}
        height={d.size[1]}
        decoding="async"
        className="w-full h-auto rounded-xl border border-slate-100 bg-white p-2"
      />
      <figcaption className="text-xs text-slate-400 leading-relaxed mt-1.5">{typologyKey(typology, P)}</figcaption>
    </figure>
  )
}

// A size that fails only the ductility check: the demand is too low for that QD to activate much, so its bar on its
// own may suit the line better. Suggested only where the DonoBrace-alone check (Category 4) passes with that bar or
// a smaller one.
function aloneHint(r, P, size) {
  const x = r.all[size]
  if (x.pass || !x.passLock || !x.op.uls.pass || !x.op.cals.pass || x.op.duct.pass) return null
  const order = P.set.aloneSizes, d = r.donoBrace
  if (!d.ok || order.indexOf(d.brace) < 0 || order.indexOf(d.brace) > order.indexOf(x.brace)) return null
  return `Consider ${x.brace} on its own here`
}
// Equivalent ductility for force-based design, in the sense Tectonus use it: the mu that, in
// C,d = C(T) S,p / k,mu (NZS 1170.5 cl 5.2.1.1, k,mu from the engine), gives the base shear at the ULS performance
// point. It differs from the displacement ductility because the QD keeps gaining force after it slips.
function equivalentMu(x, input) {
  if (!x.uls) return null
  // Floor spectrum: the part response factor that gives the ULS base shear, C,ph,eq = V/W ÷ C,p(T,e), and the part
  // ductility mu,p it reads to in NZS 1170.5 Table 8.2 (linear between the tabulated values).
  if (isFloorSpectrum(input)) {
    const Cph = x.uls.Sa / partForceC(input, input.R)(x.Te)
    if (!(Cph < 1)) return { floor: true, Cph, elastic: true }
    if (Cph < 0.45) return { floor: true, Cph, mu: Infinity }
    const pts = [[1, 1], [1.25, 0.85], [2, 0.55], [3, 0.45]]
    const i = pts.findIndex(([, c]) => c <= Cph)
    const [m0, c0] = pts[i - 1]
    const [m1, c1] = pts[i]
    return { floor: true, Cph, mu: m0 + ((m1 - m0) * (c0 - Cph)) / (c0 - c1) }
  }
  // S,p for a force-based check: NZS 3404 cl 12.2.2.1 by ductility category (Table 12.2.4, from the displacement
  // ductility): 0.7 for Categories 1 and 2 (above 1.25), 0.9 for Categories 3 and 4.
  const Sp = x.uls.mu > 1.25 ? 0.7 : 0.9
  const target = (hazardC(input)(x.Te) * Sp) / x.uls.Sa
  if (!(target > 1)) return { elastic: true, Sp }
  let lo = 1
  let hi = 20
  if (kMu(hi, x.Te, input.soil) < target) return { mu: Infinity, Sp }
  for (let i = 0; i < 60; i += 1) {
    const m = (lo + hi) / 2
    if (kMu(m, x.Te, input.soil) < target) lo = m
    else hi = m
  }
  return { mu: (lo + hi) / 2, Sp }
}
const muEqText = (q) => (!q ? '-' : q.elastic ? 'elastic' : Number.isFinite(q.mu) ? f(q.mu, 2) : q.floor ? '> 3' : '> 20')
// The basis under a mu,eq value.
const muEqBasis = (q) => (!q ? '' : q.floor ? `part, C,ph,eq ${f(q.Cph, 2)}` : `force-based, S,p ${q.Sp}`)
// The note under the sizes table: which ductility is which, as a recommendation.
const muNote = (input) => (isFloorSpectrum(input) ? MU_NOTE_FLOOR : MU_NOTE)
// Why the ADRS looks different on the floor spectrum, under the chart. Numbers from the engine's floor demand.
function floorAdrsNote(input, braceName) {
  const fd = floorDemand(input, input.R)
  const plateau = fd.C(0.3)
  const start = `On the floor spectrum this chart looks different from the familiar site-spectrum ADRS, where the spectrum runs along its plateau and then curves away, with the displacement growing as the period gets longer. The NZS 1170.5 Section 8 floor spectrum has its own plateau, C,p = ${f(plateau, 3)} g here before S,p and damping (2.0 × C(0) C,Hi${plateau >= FPH_CAP ? ', capped at 3.6 g' : ''}), and it ends at 0.75 s.`
  if (!Number.isFinite(fd.Tn)) return `${start} Here the 3.6 g cap covers the whole spectrum, so it is flat at every period.`
  return `${start} From there C,i(T) drops steeply to 0.5 at 1.5 s: so steeply that from ${f(fd.Tn, 2)} s the displacement it implies gets smaller as the period gets longer, and each curve would bend back on itself. A softer structure should not get less displacement, so we hold the displacement at its peak, the vertical drop in each curve, until the C,i = 0.5 branch catches up at ${f(fd.Tstar, 2)} s. Beyond that C,i is constant, so the curves run flat to the right while the displacement keeps growing. The Section 8 shape is written for part forces; holding the peak is conservative for these displacement checks, and the ${braceName}-alone comparison keeps the code part forces.`
}
const MU_NOTE_FLOOR = 'μ is the displacement ductility at the ULS performance point, Δ,PP ÷ Δ,y, the measure NZS 3404 Table 12.2.4 uses for the ductility category; Category 2 (S,p = 0.7) needs it above 1.25. On the floor spectrum, μ,eq is the part ductility μ,p that gives the same ULS base shear through the part response factor: C,ph,eq = V/W at the ULS point ÷ C,p(T,e), read back through NZS 1170.5 Table 8.2 (linear between the tabulated values). The two differ because the QD keeps gaining force after it slips, so we recommend basing the capacity design of the load path on F,max rather than C,p C,ph.'
const MU_NOTE ='μ is the displacement ductility at the ULS performance point, Δ,PP ÷ Δ,y, the measure NZS 3404 Table 12.2.4 uses for the ductility category; Category 2 (S,p = 0.7) needs it above 1.25. μ,eq is the equivalent ductility for a force-based check: the μ that gives the same ULS base shear in C,d = C(T) S,p ÷ k,μ (NZS 1170.5 cl 5.2.1.1), with S,p from NZS 3404 cl 12.2.2.1 for the ductility category (0.7 for Category 2). The two differ because the QD keeps gaining force after it slips, so we recommend basing the capacity design of the load path on F,max rather than C,d.'

const TE_HELP = 'From your model, in this direction, with the braces tension-only. A modal analysis can sometimes keep both diagonals of each X working: if so, remove the compression diagonals, or use the period the 0.1g case implies (under your model).'
// The three results read from the 0.1g case, labelled as such.
const CASE_FIELD = {
  Fe: { label: 'Critical brace force in the 0.1g case (kN)' },
  ee: { label: 'Critical brace axial elongation in the 0.1g case (mm)' },
  De: { label: 'Roof displacement in the 0.1g case (mm)' },
}
const ROOF_FIELD = {
  angle: { help: 'In plan: the angle between the brace and the direction of loading.' },
  De: { label: 'Peak roof displacement in the 0.1g case (mm)', help: 'At the point of peak displacement of the roof bracing, usually mid-span.' },
}

// The label a field shows: the 0.1g-case and T06 wording.
function fieldLabel(key, form) {
  if (key === 'soil') return 'Site subsoil class'
  return (isRoofBracing(form) && ROOF_FIELD[key]?.label) || CASE_FIELD[key]?.label || NUMERIC[key].label
}
const FIELD_ORDER = ['braceLength', 'angle', 'Te', 'Fe', 'ee', 'De', 'pShare', 'h', 'panels', 'Z', 'soil', 'R', 'faultD', 'hi', 'hn', 'wind', 'Sp', 'Rs', 'lamC', 'kdm']
// Building values from the example, cleared when T06 is selected (the examples are wall bracing). Fields the user has
// edited are kept; loading the example puts the rest back. Only the fields this product's form has are cleared.
const T06_CLEARS = ['braceLength', 'angle', 'Te', 'Fe', 'ee', 'De', 'panels', 'h', 'wind', 'Z', 'soil', 'R', 'faultD']

const sizeOptions = (P, n) => [
  ['auto', 'Smallest size that passes'],
  ...P.set.sizes.map((s) => [s, labelOf(P, s, n)]),
]

function exampleForm(P) {
  const form = {}
  for (const [k, v] of Object.entries(P.example)) {
    form[k] = typeof v === 'number' ? String(k === 'pShare' ? v * 100 : v) : v
  }
  form.typology ??= 'T01'
  form.panels ??= ''
  form.devices ??= '1'
  form.spectrum ??= 'site'
  form.hi ??= ''
  form.hn ??= ''
  return form
}

function fieldError(key, raw) {
  const { min, max, integer } = NUMERIC[key]
  const x = raw.trim() === '' ? NaN : Number(raw)
  if (!Number.isFinite(x)) return 'Enter a number.'
  if (integer && !Number.isInteger(x)) return 'Enter a whole number.'
  if (max !== undefined && (x < min || x > max)) return `Enter a number from ${min} to ${max}.`
  if (x < min) return `Enter a number of at least ${min}.`
  return null
}

function parseForm(form) {
  const errors = {}
  const pending = []
  const input = { ...form }
  for (const key of Object.keys(NUMERIC)) {
    // Only the fields this product's form has (brace length is QD65 + RB16 only).
    if (!(key in form)) continue
    // The panel count is T06 only; ignore it (and any stale value) for the other typologies.
    if (key === 'panels' && !isRoofBracing(form)) { delete input.panels; continue }
    // h,i and h,n are for the floor spectrum only.
    if ((key === 'hi' || key === 'hn') && !isFloorSpectrum(form)) { delete input[key]; continue }
    // S,p is hidden (and unused) with the S,p = 1.0 option, so don't let a stale
    // invalid value there block the result.
    const skip = key === 'Sp' && form.spMethod === 'unity'
    // A blank field is waiting for input, not an error: the results wait for it rather than flagging it red.
    if (!skip && String(form[key] ?? '').trim() === '') { pending.push(key); continue }
    const err = skip ? null : fieldError(key, form[key])
    if (err) errors[key] = err
    input[key] = Number(form[key])
  }
  if ('soil' in form && !form.soil) pending.push('soil')
  pending.sort((a, b) => FIELD_ORDER.indexOf(a) - FIELD_ORDER.indexOf(b))
  input.pShare = input.pShare / 100
  input.devices = devicesOf({ devices: Number(form.devices) })
  return { input, errors, pending, ok: Object.keys(errors).length === 0 && pending.length === 0 }
}

function trackEvent(event, params) {
  try {
    window.gtag?.('event', event, params)
  } catch {
    // Analytics must never break the calculator.
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Formatting
// ─────────────────────────────────────────────────────────────────────────────

const f = (x, d = 1) =>
  x == null || !Number.isFinite(x)
    ? '-'
    : Number(x).toLocaleString('en-NZ', { minimumFractionDigits: d, maximumFractionDigits: d })
const pct = (x, d = 1) => (x == null || !Number.isFinite(x) ? '-' : `${f(x * 100, d)}%`)
const labelOf = (P, s, n = 1) => `${n === 2 ? '2 × ' : ''}${s} + ${P.set.qd[s].brace}`
// QD travel of one device: the backbone's dqd is the total over the devices in series.
const each = (s, dqd) => dqd / s.devices

function niceStep(span, target) {
  const raw = span / target
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const r = raw / p
  return (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * p
}

// ─────────────────────────────────────────────────────────────────────────────
// Small building blocks
// ─────────────────────────────────────────────────────────────────────────────

function Chip({ ok, pass = 'Pass', fail = 'Fail' }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[0.7rem] font-black uppercase tracking-wider whitespace-nowrap ${
        ok ? 'bg-green-50 border border-green-200' : 'bg-red-50 text-red-600 border border-red-200'
      }`}
      style={ok ? { color: MARGIN } : undefined}
    >
      {ok ? pass : fail}
    </span>
  )
}

// cols: optional column widths (e.g. ['34%', '22%', ...]) for a fixed layout with even columns.
function Table({ head, children, className = '', cols, minWidth }) {
  return (
    <div className={`overflow-x-auto rounded-xl border border-slate-200 ${className}`}>
      <table className={`w-full text-sm text-left border-collapse ${cols ? 'table-fixed' : ''}`} style={minWidth ? { minWidth } : undefined}>
        {cols && <colgroup>{cols.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>}
        {head && (
          <thead>
            <tr className="bg-[#17638f] text-white">
              {head.map((h, i) => (
                <th
                  key={i}
                  className={`px-3 py-2 font-black text-xs whitespace-nowrap ${i > 0 ? 'text-right' : ''}`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody className="divide-y divide-slate-200 bg-white">{children}</tbody>
      </table>
    </div>
  )
}

function Td({ children, className = '' }) {
  return <td className={`px-3 py-2 text-slate-700 ${className}`}>{children}</td>
}

function Num({ children, className = '' }) {
  return (
    <td className={`px-3 py-2 text-right text-slate-900 font-semibold tabular-nums whitespace-nowrap ${className}`}>
      {children}
    </td>
  )
}

function StepHead({ eyebrow, title }) {
  return (
    <div className="mb-4">
      <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-1">{eyebrow}</p>
      <h2 className="text-2xl font-black tracking-tighter text-slate-900">{title}</h2>
    </div>
  )
}

function Note({ children }) {
  return <p className="text-sm text-slate-500 leading-relaxed mt-3">{children}</p>
}

function Swatch({ color, dash, dot, open }) {
  return (
    <svg width="26" height="10" className="mr-1.5 shrink-0" aria-hidden="true">
      {dot ? (
        <circle cx="13" cy="5" r="4" fill={open ? '#fff' : color} stroke={color} strokeWidth="2" />
      ) : (
        <line x1="1" y1="5" x2="25" y2="5" stroke={color} strokeWidth="2.2" strokeDasharray={dash} />
      )}
    </svg>
  )
}

function Legend({ items }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-bold text-slate-600 pt-2">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center">
          <Swatch {...it} />
          {it.label}
        </span>
      ))}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Input fields
// ─────────────────────────────────────────────────────────────────────────────

function NumberField({ name, value, error, onChange, label, help: helpOverride }) {
  const id = useId()
  const { min, max } = NUMERIC[name]
  const text = label ?? NUMERIC[name].label
  const help = helpOverride ?? NUMERIC[name].help
  return (
    <div>
      <label htmlFor={id} className={LABEL_CLASS}>{text}</label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step="any"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(name, e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-help`}
        className={error ? FIELD_INVALID_CLASS : FIELD_CLASS}
      />
      <p id={`${id}-help`} className={`text-xs mt-1.5 ${error ? 'text-red-600 font-bold' : 'text-slate-400'}`}>
        {error || (
          <>
            {String(value ?? '').trim() === '' && <strong className="font-bold text-slate-500">Required. </strong>}
            {help}
          </>
        )}
      </p>
    </div>
  )
}

function SelectField({ name, text, value, options, onChange, help, helpClass = 'text-slate-400', placeholder }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className={LABEL_CLASS}>{text}</label>
      <select id={id} value={value} onChange={(e) => onChange(name, e.target.value)} aria-describedby={help ? `${id}-help` : undefined} className={FIELD_CLASS}>
        {placeholder && value === '' && <option value="" disabled>{placeholder}</option>}
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
      {help && <p id={`${id}-help`} className={`text-xs mt-1.5 ${helpClass}`}>{help}</p>}
    </div>
  )
}

function Group({ title, intro, children }) {
  return (
    <fieldset className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <legend className="float-left w-full text-base font-black tracking-tight text-slate-900 pb-2.5 mb-3 border-b border-slate-100">{title}</legend>
      {intro && <p className="clear-left text-sm text-slate-500 leading-relaxed mb-3">{intro}</p>}
      <div className="clear-left grid gap-4">{children}</div>
    </fieldset>
  )
}

function Inputs({ form, errors, onChange, onSize, onSpMethod }) {
  const P = useProduct()
  const rb = isRb(P)
  const roof = isRoofBracing(form)
  const floor = isFloorSpectrum(form)
  const over = (name) => ({ ...(name === 'Te' ? { help: TE_HELP } : {}), ...CASE_FIELD[name], ...(roof ? ROOF_FIELD[name] : {}) })
  const numberField = (name) => (
    <NumberField name={name} value={form[name]} error={errors[name]} onChange={onChange} {...over(name)} />
  )
  return (
    <div className="space-y-4">
      <Group
        title="Your initial elastic model"
        intro={rb
          ? 'A model of the building with RB16 ReidBrace only (no QD), with the ReidBrace equivalent modulus E,eq applied to the braces.'
          : 'A model of the building with DonoBrace only (no QD), DonoBrace stiffness reduction factor applied.'}
      >
        <SelectField
          name="typology"
          text="Typology (methodology page 2)"
          value={form.typology}
          options={TYPOLOGY_OPTIONS.map(([k, l]) => [k, l])}
          help={TYPOLOGY_HELP[form.typology]}
          helpClass={OUT_OF_SCOPE_TYPOLOGY.has(form.typology) ? 'text-red-600 font-bold' : 'text-slate-400'}
          onChange={onChange}
        />
        <TypologyFigure typology={form.typology} />
        {rb ? (
          numberField('braceLength')
        ) : (
          <SelectField
            name="braceModel"
            text="DonoBrace size used in the initial elastic model"
            value={form.braceModel}
            options={[['DB15', 'DB15'], ['DB20', 'DB20'], ['DB25', 'DB25']]}
            onChange={onChange}
          />
        )}
        {numberField('angle')}
        {numberField('Te')}
      </Group>

      <Group
        title="Elastic 0.1g equivalent static case"
        intro={roof
          ? `Apply a static lateral load of 0.1 × the seismic weight in this direction (the same seismic weight as the mass behind T,e), with the braces tension-only and ${rb ? 'the ReidBrace E,eq' : 'the DonoBrace SRF'} applied. Read all three results from that case: the force and axial elongation of the critical brace, in an end panel of the roof bracing where the QD goes, and the peak displacement of the roof bracing. QD is assumed in every end-panel brace, all the same size. ${SYMMETRY_NOTE}`
          : `Apply a static lateral load of 0.1 × the seismic weight in this direction (the same seismic weight as the mass behind T,e), with the braces tension-only and ${rb ? 'the ReidBrace E,eq' : 'the DonoBrace SRF'} applied. Read all three results from that case. Enter the force and axial elongation of one brace only, the critical one, however many braces are on the line: the roof displacement accounts for the rest. Where a braced line has more than one bay, QD is assumed in every bay of that line, all the same size. ${SYMMETRY_NOTE}`}
      >
        {numberField('Fe')}
        {numberField('ee')}
        {numberField('De')}
      </Group>

      <Group title="Quake Defenders per brace">
        <SelectField
          name="devices"
          text="QDs in each brace with QD"
          value={form.devices}
          options={DEVICES_OPTIONS}
          help={DEVICES_HELP[form.devices]}
          onChange={onChange}
        />
      </Group>

      <Group title="Building">
        {numberField('pShare')}
        {numberField('h')}
        {roof && numberField('panels')}
      </Group>

      <Group title="Hazard and wind">
        {numberField('Z')}
        <SelectField
          name="soil"
          text="Site subsoil class"
          value={form.soil}
          options={SOIL_OPTIONS}
          placeholder="Select the subsoil class"
          help={form.soil ? undefined : 'Required.'}
          helpClass="text-slate-500 font-bold"
          onChange={onChange}
        />
        {numberField('R')}
        {numberField('faultD')}
        <SelectField
          name="spectrum"
          text="Demand spectrum"
          value={form.spectrum}
          options={SPECTRUM_OPTIONS}
          help={SPECTRUM_HELP[form.spectrum]}
          onChange={onChange}
        />
        {floor && numberField('hi')}
        {floor && numberField('hn')}
        {numberField('wind')}
      </Group>

      <Group
        title="S,p on the demand spectrum"
        intro="How the structural performance factor reduces the ULS and CALS spectra. The methodology uses Marriott 2018; the other two are for comparison only."
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="S,p on the demand spectrum">
          {SP_METHOD_OPTIONS.map((o) => (
            <button
              key={o.key}
              type="button"
              aria-pressed={form.spMethod === o.key}
              onClick={() => onSpMethod(o.key)}
              className={`font-bold text-xs tracking-wide px-4 py-2 rounded-full border-2 transition motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#17638f]/40 ${
                form.spMethod === o.key
                  ? 'border-[#17638f] bg-[#eef1f3] text-[#17638f]'
                  : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-400 -mt-1">{SP_METHOD_OPTIONS.find((o) => o.key === form.spMethod)?.help}</p>
        {form.spMethod !== 'unity' && numberField('Sp')}
      </Group>

      {multiSize(P) && <Group title="Show results for">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show results for">
          {sizeOptions(P, devicesOf({ devices: Number(form.devices) })).map(([v, l]) => (
            <button
              key={v}
              type="button"
              aria-pressed={form.size === v}
              onClick={() => onSize(v)}
              className={`font-bold text-xs tracking-wide px-4 py-2 rounded-full border-2 transition motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#17638f]/40 ${
                form.size === v
                  ? 'border-[#17638f] bg-[#eef1f3] text-[#17638f]'
                  : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </Group>}

      <Group title="Performance factors">
        {numberField('Rs')}
        {numberField('lamC')}
        {numberField('kdm')}
      </Group>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Charts
// ─────────────────────────────────────────────────────────────────────────────

const TICK = { fontSize: 12, fontWeight: 700, fill: '#94a3b8', fontFamily: 'DM Sans' }
const AXIS_LABEL = { fontSize: 12.5, fontWeight: 700, fill: '#64748b', fontFamily: 'DM Sans' }

function LoopChart({ s }) {
  const u = s.uls
  const c = s.cals
  const W = 520
  const H = 360
  const L = 52
  const Rt = 14
  const T = 14
  const B = 44
  const pw = W - L - Rt
  const ph = H - T - B
  const xmax = 55
  const ys = niceStep(s.dU.Fult * 1.12, 5)
  const ymax = Math.ceil((s.dU.Fult * 1.12) / ys) * ys
  const X = (d) => L + (d / xmax) * pw
  const Y = (F) => T + ph - (F / ymax) * ph
  // SLS dot: the Step 3 locking-check brace force on the nominal loading branch.
  const lockDqd = s.FbSLS <= s.dev.Fslip ? s.FbSLS / s.dev.k0 : D_SLIP + (s.FbSLS - s.dev.Fslip) / s.dev.kL
  const loop = (d) => [[0, 0], [D_SLIP, d.Fslip], [D_STOP, d.Fult], [d.dRest, d.Frest], [d.dres, d.Fres], [0, 0]]
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('') + 'Z'
  const yTicks = []
  for (let y = 0; y <= ymax + 1e-9; y += ys) yTicks.push(y)

  return (
    <div className="bg-slate-50 border border-slate-100 rounded-2xl p-5">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${s.size} force against QD deformation${s.devices === 2 ? ' of each device' : ''}: nominal loop with lower and upper bound loops, and the SLS, ULS and CALS points`}
        className="w-full h-auto block"
      >
        {[0, 10, 20, 30, 40, 50].map((x) => (
          <g key={`x${x}`}>
            <line x1={X(x)} x2={X(x)} y1={T} y2={T + ph} stroke="#e2e8f0" />
            <text x={X(x)} y={T + ph + 17} textAnchor="middle" {...TICK}>{x}</text>
          </g>
        ))}
        {yTicks.map((y) => (
          <g key={`y${y}`}>
            <line x1={L} x2={L + pw} y1={Y(y)} y2={Y(y)} stroke="#e2e8f0" />
            <text x={L - 7} y={Y(y) + 4} textAnchor="end" {...TICK}>{f(y, 0)}</text>
          </g>
        ))}
        <rect x={L} y={T} width={pw} height={ph} fill="none" stroke="#cbd5e1" strokeWidth="1.5" />
        <text x={L + pw / 2} y={H - 6} textAnchor="middle" {...AXIS_LABEL}>{s.devices === 2 ? 'Deformation of each QD, δ (mm)' : 'QD deformation δ (mm)'}</text>
        <text transform={`translate(14 ${T + ph / 2}) rotate(-90)`} textAnchor="middle" {...AXIS_LABEL}>QD force F (kN)</text>

        <line x1={X(D_ULS)} x2={X(D_ULS)} y1={T} y2={T + ph} stroke="#475569" strokeDasharray="3 3" />
        <text x={X(D_ULS) - 5} y={T + 14} textAnchor="end" {...TICK} fill="#475569">δ,ULS 33</text>
        <line x1={X(D_STOP)} x2={X(D_STOP)} y1={T} y2={T + ph} stroke="#475569" strokeDasharray="3 3" />
        <text x={X(D_STOP) - 5} y={T + 14} textAnchor="end" {...TICK} fill="#475569">δ,stop 50</text>

        <path d={path(loop(s.dev))} fill={BRAND} fillOpacity="0.08" stroke="none" />
        <path d={path(loop(s.dL))} fill="none" stroke="#64748b" strokeWidth="1.4" strokeDasharray="7 3" />
        <path d={path(loop(s.dU))} fill="none" stroke="#64748b" strokeWidth="1.4" strokeDasharray="2 3" />
        <path d={path(loop(s.dev))} fill="none" stroke={BRAND} strokeWidth="2.6" strokeLinejoin="round" />

        <circle cx={X(lockDqd)} cy={Y(s.FbSLS)} r="6" fill={MARGIN} stroke="#fff" strokeWidth="2" />
        {u && !u.elastic && <circle cx={X(each(s, u.dqd))} cy={Y(u.F)} r="6" fill={BRAND} stroke="#fff" strokeWidth="2" />}
        {c && !c.elastic && <circle cx={X(each(s, c.dqd))} cy={Y(c.F)} r="6" fill="#fff" stroke={EQ} strokeWidth="2.4" />}
      </svg>
      <Legend
        items={[
          { label: 'Nominal', color: BRAND },
          { label: 'LBH', color: '#64748b', dash: '7 3' },
          { label: 'UBH', color: '#64748b', dash: '2 3' },
          { label: 'SLS locking-check force', color: MARGIN, dot: true },
          { label: 'ULS point', color: BRAND, dot: true },
          { label: 'CALS point', color: EQ, dot: true, open: true },
        ]}
      />
    </div>
  )
}

function AdrsChart({ s, input }) {
  const P = useProduct()
  const label = (size) => labelOf(P, size, s.devices)
  const floor = isFloorSpectrum(input)
  const clipId = useId().replace(/:/g, '')
  const u = s.uls
  const c = s.cals
  const W = 620
  const H = 420
  const L = 56
  const Rt = 14
  const T = 14
  const B = 46
  const pw = W - L - Rt
  const ph = H - T - B

  const cap = [[0, 0]]
  for (let i = 0; i <= 80; i++) {
    const st = s.at(s.dSlip + ((s.dStop - s.dSlip) * i) / 80)
    cap.push([st.D, st.Sa])
  }
  const capMax = cap[cap.length - 1][1]
  let xmax = Math.max(s.Dstop * 1.12, c ? c.D * 1.1 : 0)
  const xs = niceStep(xmax, 6)
  xmax = Math.ceil(xmax / xs) * xs
  let ymax = Math.max(capMax * 1.45, u ? u.Sa * 1.7 : 0, c ? c.Sa * 1.3 : 0)
  const ys = niceStep(ymax, 5)
  ymax = Math.ceil(ymax / ys) * ys

  const X = (d) => L + (d / xmax) * pw
  const Y = (a) => T + ph - (a / ymax) * ph
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('')
  const C = hazardC(input)
  const spec = (lam, xi) => {
    const pts = []
    for (let i = 0; i <= 500; i++) {
      const t = 0.02 + i * 0.01
      const Sa = lam * s.spd * eta(xi) * C(t)
      const d = sd(t, Sa)
      if (d > xmax * 1.05) break
      pts.push([d, Sa])
    }
    return pts
  }
  const xTicks = []
  for (let x = 0; x <= xmax + 1e-9; x += xs) xTicks.push(x)
  const yTicks = []
  for (let y = 0; y <= ymax + 1e-9; y += ys) yTicks.push(y)
  const limLine = (D, text, dy) => (
    <g key={text}>
      <line x1={X(D)} x2={X(D)} y1={T} y2={T + ph} stroke="#475569" strokeDasharray="3 3" />
      <text x={X(D) - 5} y={T + 14 + dy} textAnchor="end" {...TICK} fill="#475569">{text}</text>
    </g>
  )
  const Cs = hazardCs(input)
  const slsSpec = []
  for (let i = 0; i <= 500; i++) {
    const t = 0.02 + i * 0.01
    const Sa = spSLS(input) * Cs(t)
    const d = sd(t, Sa)
    if (d > xmax * 1.05) break
    slsSpec.push([d, Sa])
  }
  const ulsDamped = u && !u.elastic
  const calsDamped = c && !c.elastic

  return (
    <div className="bg-slate-50 border border-slate-100 rounded-2xl p-5 mt-6">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Acceleration-displacement response spectrum with the estimated capacity curve for ${label(s.size)} and the SLS, ULS and CALS points`}
        className="w-full h-auto block"
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={L} y={T} width={pw} height={ph} />
          </clipPath>
        </defs>
        {xTicks.map((x) => (
          <g key={`x${x}`}>
            <line x1={X(x)} x2={X(x)} y1={T} y2={T + ph} stroke="#e2e8f0" />
            <text x={X(x)} y={T + ph + 17} textAnchor="middle" {...TICK}>{f(x, 0)}</text>
          </g>
        ))}
        {yTicks.map((y) => (
          <g key={`y${y}`}>
            <line x1={L} x2={L + pw} y1={Y(y)} y2={Y(y)} stroke="#e2e8f0" />
            <text x={L - 7} y={Y(y) + 4} textAnchor="end" {...TICK}>{f(y, ys < 0.1 ? 2 : 1)}</text>
          </g>
        ))}
        <rect x={L} y={T} width={pw} height={ph} fill="none" stroke="#cbd5e1" strokeWidth="1.5" />
        <text x={L + pw / 2} y={H - 6} textAnchor="middle" {...AXIS_LABEL}>Roof displacement Δ, spectral displacement S,d (mm)</text>
        <text transform={`translate(15 ${T + ph / 2}) rotate(-90)`} textAnchor="middle" {...AXIS_LABEL}>V/W, S,a (g)</text>
        <g clipPath={`url(#${clipId})`}>
          <path d={path(slsSpec)} fill="none" stroke={MARGIN} strokeWidth="1.4" strokeDasharray="2 3" />
          <path d={path(spec(1, 0.05))} fill="none" stroke="#94a3b8" strokeWidth="1.4" />
          {ulsDamped && <path d={path(spec(1, u.xi))} fill="none" stroke="#334155" strokeWidth="1.8" strokeDasharray="6 3" />}
          {calsDamped && <path d={path(spec(input.lamC, c.xi))} fill="none" stroke={EQ} strokeWidth="1.8" strokeDasharray="9 3 2 3" />}
          {limLine(s.Dlim, `Δ,lim ${f(s.Dlim, 0)}`, 0)}
          {/* Same height as the Δ,lim label unless the two lines are too close for both labels to fit. */}
          {limLine(s.Dstop, `Δ,stop ${f(s.Dstop, 0)}`, X(s.Dstop) - X(s.Dlim) < 80 ? 16 : 0)}
          <path d={path(cap)} fill="none" stroke={BRAND} strokeWidth="2.6" strokeLinejoin="round" />
          <circle cx={X(s.sls.D)} cy={Y(s.sls.Sa)} r="6" fill={MARGIN} stroke="#fff" strokeWidth="2" />
          {u && <circle cx={X(u.D)} cy={Y(u.Sa)} r="6" fill={BRAND} stroke="#fff" strokeWidth="2" />}
          {c && <circle cx={X(c.D)} cy={Y(c.Sa)} r="6" fill="#fff" stroke={EQ} strokeWidth="2.4" />}
        </g>
      </svg>
      <Legend
        items={[
          { label: `Capacity, ${label(s.size)} (estimated)`, color: BRAND },
          { label: `SLS ${floor ? 'floor ' : ''}spectrum, 5%, R,s = ${f(input.Rs, 2)}${spSLS(input) === 1 ? '' : `, × S,p = ${f(spSLS(input), 2)}`}`, color: MARGIN, dash: '2 3' },
          { label: `ULS ${floor ? 'floor ' : ''}spectrum, 5%, × ${spText(input)}`, color: '#94a3b8' },
          ...(ulsDamped ? [{ label: `ULS damped, ξ = ${pct(u.xi)}`, color: '#334155', dash: '6 3' }] : []),
          ...(calsDamped ? [{ label: `CALS damped, ξ = ${pct(c.xi)}`, color: EQ, dash: '9 3 2 3' }] : []),
          { label: 'SLS point', color: MARGIN, dot: true },
          { label: 'ULS point', color: BRAND, dot: true },
          { label: 'CALS point', color: EQ, dot: true, open: true },
        ]}
      />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Summary PDF content. The layout lives in lib/qdSummaryPdf.js; this decides
// what goes in it, from the same result the page shows. Noto Sans has no ≤ or
// ≥, so limits are written as "max" and "min".
// ─────────────────────────────────────────────────────────────────────────────

const SOIL_LABEL = Object.fromEntries(SOIL_OPTIONS)

function inputRows(inp, P) {
  const roof = isRoofBracing(inp)
  const lab = (key) => fieldLabel(key, inp)
  const num = (key, d) => [lab(key), f(inp[key], d)]
  const floor = isFloorSpectrum(inp)
  const rows = [
    ['Typology (methodology page 2)', TYPOLOGY_LABEL[inp.typology ?? 'T01']],
    isRb(P)
      ? [NUMERIC.braceLength.label, `${f(inp.braceLength, 2)} (E,eq = ${f(200000 * rb16Factor(inp.braceLength), 0)} MPa, E,eq ÷ E = ${f(rb16Factor(inp.braceLength), 3)})`]
      : ['DonoBrace size used in the initial elastic model', inp.braceModel],
    num('angle', 1),
    num('Te', 3),
    num('Fe', 2),
    num('ee', 2),
    num('De', 2),
    [NUMERIC.pShare.label, f(inp.pShare * 100, 0)],
    num('h', 2),
    ...(roof ? [[NUMERIC.panels.label, String(inp.panels)]] : []),
    ['QDs in each brace with QD', pairText(devicesOf(inp))],
    [NUMERIC.Z.label, String(inp.Z)],
    ['Site subsoil class', SOIL_LABEL[inp.soil] ?? inp.soil],
    [NUMERIC.R.label, String(inp.R)],
    [NUMERIC.faultD.label, String(inp.faultD)],
    ['Demand spectrum', SPECTRUM_LABEL[floor ? 'floor' : 'site']],
    ...(floor ? [[NUMERIC.hi.label, String(inp.hi)], [NUMERIC.hn.label, String(inp.hn)]] : []),
    num('wind', 1),
    ['S,p on the demand spectrum', `${SP_METHOD_LABEL[inp.spMethod ?? 'marriott']}: ${spText(inp)}`],
    // The S,p field is hidden and unused with the S,p = 1.0 option.
    [NUMERIC.Sp.label, (inp.spMethod ?? 'marriott') === 'unity' ? 'not used with the S,p = 1.0 option' : String(inp.Sp)],
    [NUMERIC.Rs.label, String(inp.Rs)],
    [NUMERIC.lamC.label, String(inp.lamC)],
    [NUMERIC.kdm.label, String(inp.kdm)],
  ]
  if (multiSize(P)) rows.push(['Show results for', inp.size === 'auto' ? 'Smallest size that passes' : labelOf(P, inp.size, devicesOf(inp))])
  return rows
}

// "What the calculator reads from it", shared by the page and the summary PDF.
function basisRows(B, inp) {
  const roof = isRoofBracing(inp)
  const floor = isFloorSpectrum(inp)
  return [
    ...(floor ? [
      ['Floor spectrum C(0) = C,h(0) Z R (NZS 1170.5 cl 8.2)', `${f(ch0(inp.soil) * inp.Z * inp.R, 3)} g`],
      [`Floor height coefficient C,Hi, h,i ${f(inp.hi, 1)} m in h,n ${f(inp.hn, 1)} m (cl 8.3)`, f(floorHeightCoeff(inp.hi, inp.hn), 3)],
      ['Part spectral shape C,i(T,e) (cl 8.4)', f(partShape(inp.Te), 2)],
      ['Elastic ULS floor spectrum at T,e, C,p(T,e)', `${f(partForceC(inp, inp.R)(inp.Te), 3)} g`],
    ] : []),
    ...(roof ? [
      [`Γ, participation factor at the peak of the roof bracing, ${inp.panels} equal panels`, f(B.gam, 3)],
      ['Equivalent single-mass roof displacement, peak ÷ Γ', `${f(B.Dstar, 1)} mm`],
    ] : []),
    [`Load case V/W, from T,e and the ${roof ? 'single-mass ' : ''}roof displacement`, `${f(B.SaM, 3)} g`],
    ['÷ the 0.1 g applied, 1.00 when the period, seismic weight and displacement are consistent', f(B.loadRatio, 2)],
    ['Period the 0.1g case implies, for comparison with T,e (Rayleigh, NZS 1170.5 cl 4.1.2.1)', `${f(B.TRay, 3)} s`],
    ['Share of roof displacement from critical brace axial elongation, (axial elongation ÷ cos θ) ÷ roof displacement', pct(B.phi, 0)],
    ['Storey shear taken by the braces', pct(1 - B.p, 0)],
  ]
}
// Methodology Step 1: the critical brace stands for every QD in the direction, so the lines must activate together.
const SYMMETRY_NOTE = 'Assumes the brace lines in this direction are symmetric, with the same QD size and similar stiffness, so they activate together (methodology Step 1).'
const T06_NOTE = 'T06: the calculator treats the roof as one mass at the equivalent single-mass displacement, the peak ÷ Γ. Γ assumes equal panels, equal seismic weight on each frame line, deflection mostly from the bracing and walls that do not move. Displacements in the results are on that single-mass basis, as the ADRS reads them, except drift, which is at the peak of the roof: the elastic part × Γ plus the QD slide.'

const okCell = (ok, pass = 'Pass', fail = 'Fail') => ({ text: ok ? pass : fail, tone: ok ? 'ok' : 'bad', bold: true })

// The rows of the sizes table, shared by the page and the summary PDF.
function sizeRowDefs(r) {
  const pair = r.selected.devices === 2
  const worst = (x, k) => f(Math.max(...x.mismatch.map((p) => p.op[k].ratio)), 2)
  return [
    ['T,e (s)', (x) => f(x.Te, 3)],
    ['Locking', (x) => f(Math.max(x.lockSLS.ratio, x.lockWind.ratio), 2)],
    ['ULS', (x) => f(x.op.uls.ratio, 2)],
    ['CALS', (x) => f(x.op.cals.ratio, 2)],
    ...(pair ? [['ULS, mismatched pair', (x) => worst(x, 'uls')], ['CALS, mismatched pair', (x) => worst(x, 'cals')]] : []),
    ['μ at ULS, Δ ÷ Δ,y', (x) => (x.uls ? f(x.uls.mu, 2) : `> ${f(x.muStop, 2)}`)],
    [isFloorSpectrum(r.input) ? 'μ,eq, part (Table 8.2)' : 'μ,eq, force-based', (x) => muEqText(equivalentMu(x, r.input))],
    [pair ? 'δ at ULS, each QD (mm)' : 'δ at ULS (mm)', (x) => (x.uls ? f(each(x, x.uls.dqd)) : '-')],
    [pair ? 'δ at CALS, each QD (mm)' : 'δ at CALS (mm)', (x) => (x.cals ? f(each(x, x.cals.dqd)) : 'past stop')],
  ]
}
const sizeNote = (r) => `Locking, ULS and CALS are demand ÷ limit, passing at 1.00 or less.${r.selected.devices === 2 ? ' The mismatched-pair rows are the worse of LBH + nominal and nominal + UBH.' : ''} ${muNote(r.input)}`

// Two QDs per brace: the pair at nominal and with mismatched bounds, for the page and the summary PDF.
function pairRows(s) {
  const nom = {
    bounds: ['NOM', 'NOM'], limGov: s.limGov, Dlim: s.Dlim, xUls: [each(s, s.pts.lim.dqd), each(s, s.pts.lim.dqd)],
    Dstop: s.Dstop, op: s.op, pass: s.op.uls.pass && s.op.cals.pass,
  }
  const name = (b) => b.map((x) => (x === 'NOM' ? 'nominal' : x)).join(' + ')
  return [nom, ...(s.mismatch ?? [])].map((p) => ({
    name: name(p.bounds), limit: p.limGov.label, Dlim: f(p.Dlim), x: `${f(p.xUls[0])} / ${f(p.xUls[1])}`,
    uls: f(p.op.uls.ratio, 2), Dstop: f(p.Dstop), cals: f(p.op.cals.ratio, 2), pass: p.pass,
  }))
}
// The basis of a brace-alone overstrength action: the action itself, or the elastic cap that limits it.
const capBasisText = (d, P, floor) => (d.cappedC
  ? '1.25 φN,t, (4)(c)'
  : d.os <= d.elasticCap
    ? (isRb(P) ? `${f(P.set.aloneOs(d.category), 2)} N,nom` : '1.3 N,t')
    : floor ? 'elastic cap, C,p' : `elastic cap, S,p = ${d.category === 3 ? '0.9' : '1.0'}`)
const PAIR_HEAD =['Devices', 'Governing ULS limit', 'Δ,lim mm', 'δ at Δ,lim mm', 'ULS', 'Δ,stop mm', 'CALS', '']
const PAIR_NOTE = 'Both QDs carry the brace force. With one at a lower bound than the other, the weaker one slides first and runs ahead, so it reaches 33 mm and the hard stop while the other is short of them: the pair gives less travel at the stop and less roof displacement at the device limit. δ is each device, in the order named. ULS and CALS are demand ÷ limit at the governing limit and at the stop of the weaker device.'

function summaryModel(r, P, { project, when }) {
  const rb = isRb(P)
  const bn = P.set.braceName
  const floor = isFloorSpectrum(r.input)
  const n = r.selected.devices
  const label = (size) => labelOf(P, size, n)
  const s = r.selected
  const u = s.uls
  const c = s.cals
  const B = r.basis
  const inp = r.input
  const db4 = r.donoBrace
  const db3 = r.donoBraceCat3
  const hd = headline(r, P)
  const blocks = []

  blocks.push({ type: 'banner', ok: hd.pass, big: hd.big, sub: hd.sub })
  blocks.push({ type: 'stats', items: summaryStats(r, P).map((st) => ({ k: st.k, v: String(st.v), unit: st.unit })) })
  blocks.push({ type: 'callout', title: 'For sizing only.', text: `${sizingOnlyText(P)} in your full structural model: re-run it with the selected size and complete the full design (Steps 5 to 9 of the methodology) in your own calculations.` })
  if (r.messages.length) blocks.push({ type: 'messages', items: r.messages.map((m) => ({ level: m.level, text: m.text })) })

  blocks.push({ type: 'h', eyebrow: 'Inputs', text: 'Your initial model, hazard and factors' })
  const t = inp.typology ?? 'T01'
  blocks.push({
    type: 'figure',
    url: typologyImage(t),
    caption: [
      { text: TYPOLOGY_LABEL[t], bold: true },
      { text: TYPOLOGY_DRAWING[t].caption },
      ...(OUT_OF_SCOPE_TYPOLOGY.has(t) ? [{ text: OUT_OF_SCOPE_TEXT, tone: 'bad' }] : []),
      { text: typologyKey(t, P), small: true },
    ],
  })
  blocks.push({ type: 'table', head: ['Input', 'Value'], widths: [0.62, 0.38], rows: inputRows(inp, P) })
  blocks.push({ type: 'p', small: true, text: SYMMETRY_NOTE })

  blocks.push({ type: 'h', eyebrow: 'Your model', text: 'What the calculator reads from it' })
  blocks.push({
    type: 'table',
    widths: [0.8, 0.2],
    rows: basisRows(B, inp),
  })
  if (isRoofBracing(inp)) blocks.push({ type: 'p', small: true, text: T06_NOTE })

  if (multiSize(P)) {
    const sizes = P.set.sizes
    const w = 0.64 / sizes.length
    const sizeRows = sizeRowDefs(r)
    blocks.push({ type: 'h', eyebrow: 'Sizes', text: 'All sizes compared' })
    blocks.push({
      type: 'table',
      head: ['Size', ...sizes.map((z) => label(z))],
      widths: [0.36, ...sizes.map(() => w)],
      rows: [
        ['Basis', ...sizes.map((z) => (z === r.modelSize ? 'your model' : 'estimated'))],
        ...sizeRows.map(([n, get]) => [n, ...sizes.map((z) => get(r.all[z]))]),
        ['Result', ...sizes.map((z) => ({ ...okCell(r.all[z].pass), ...(aloneHint(r, P, z) ? { sub: aloneHint(r, P, z) } : {}) }))],
      ],
    })
    blocks.push({ type: 'p', small: true, text: `${sizeNote(r)} Sizes other than your model’s are estimated by scaling the brace stiffness; re-run your model with the size you choose. The rest of this summary is for ${label(s.size)}.` })
  }

  blocks.push({ type: 'h', eyebrow: 'Step 3', text: `Locking checks for ${label(s.size)}` })
  blocks.push({
    type: 'table',
    head: ['Locking', 'Brace force kN', 'F,slip kN', 'Ratio', ''],
    widths: [0.36, 0.17, 0.17, 0.15, 0.15],
    rows: [
      ['SLS earthquake, F,b,SLS', f(s.lockSLS.F), `${f(s.lockSLS.cap)} LBH`, f(s.lockSLS.ratio, 2), okCell(s.lockSLS.ratio <= 1)],
      ['1.3 × ULS wind, 1.3 F,b,wind', f(s.lockWind.F), `${f(s.lockWind.cap)} nominal`, f(s.lockWind.ratio, 2), okCell(s.lockWind.ratio <= 1)],
    ],
  })

  blocks.push({ type: 'h', eyebrow: 'Step 4', text: `One-point checks for ${label(s.size)}` })
  blocks.push({ type: 'p', text: `Governing ULS limit: ${s.limGov.label}, Δ,lim = ${f(s.Dlim)} mm. Activation at Δ,y = ${f(s.Dy)} mm; hard stop at Δ,stop = ${f(s.Dstop)} mm.` })
  const opRow = (name, op, lam, kind) => [name, f(lam, 2), f(op.D), f(op.T, 3), pct(op.xi), f(op.Sd), `${kind} ${f(op.D)}`, okCell(op.pass)]
  blocks.push({
    type: 'table',
    head: ['Check', 'λ', 'Δ mm', 'T s', 'ξ', 'S,d mm', 'Limit', ''],
    widths: [0.3, 0.07, 0.09, 0.09, 0.09, 0.1, 0.14, 0.12],
    rows: [
      opRow('ULS, at Δ,lim', s.op.uls, 1, 'max'),
      opRow(n === 2 ? 'ULS, devices at 33 mm each' : 'ULS, device at 33 mm', s.op.dev33, 1, 'max'),
      opRow('CALS, at δ,stop', s.op.cals, inp.lamC, 'max'),
      opRow('Ductility μ > 1.25, at 1.25 Δ,y', s.op.duct, 1, 'min'),
    ],
  })
  if (s.mismatch) {
    blocks.push({ type: 'p', text: 'Two QDs per brace, one at each end: the pair at nominal and with mismatched bounds.' })
    blocks.push({
      type: 'table',
      head: PAIR_HEAD,
      widths: [0.17, 0.2, 0.09, 0.12, 0.08, 0.1, 0.08, 0.16],
      rows: pairRows(s).map((p) => [p.name, p.limit, p.Dlim, p.x, p.uls, p.Dstop, p.cals, okCell(p.pass)]),
    })
    blocks.push({ type: 'p', small: true, text: PAIR_NOTE })
  }

  blocks.push({ type: 'h', eyebrow: 'Preliminary Step 7', text: `Performance points for ${label(s.size)}` })
  const pp = (x, name) => (x
    ? [name, f(x.D), f(each(s, x.dqd)), f(x.F), f(x.Sa, 3), f(x.T, 3), pct(x.xi)]
    : [name, { text: 'Past the hard stop', tone: 'bad' }, '', '', '', '', ''])
  blocks.push({
    type: 'table',
    head: ['Performance point', 'Δ mm', n === 2 ? 'δ each mm' : 'δ mm', 'Brace kN', 'V/W', 'T,eff s', 'ξ,eff'],
    widths: [0.28, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12],
    rows: [
      pp(s.sls, s.sls.locked ? 'SLS (QD locked)' : 'SLS (QD slipping)'),
      pp(u, 'ULS'),
      pp(c, `CALS (λ = ${f(inp.lamC, 2)})`),
    ],
  })
  blocks.push({ type: 'p', small: true, text: `From the estimated backbone, with the spectrum reduced by ${spText(inp)} (${SP_METHOD_LABEL[inp.spMethod ?? 'marriott']}). Confirm with the cyclic pushover of your model (Steps 5 to 7).` })
  if (u) {
    blocks.push({
      type: 'p',
      text: `ULS drift × k,dm = ${pct(u.driftKdm / 100, 2)} (limit ${DRIFT_LIMIT}%); stability coefficient θ = ${f(u.theta, 3)}, so P-delta analysis is ${s.pdelta?.exempt ? `not required (NZS 1170.5 cl 6.5.2(${s.pdelta.exempt}))` : 'required (NZS 1170.5 cl 6.5.2)'}; ${s.brace} utilisation ${f(u.util, 2)}. Recentring (preliminary Step 9): restoring V/W ${f(s.recentre.restoring, 4)} against the P-delta demand Δ,y,UBH ÷ h = ${f(s.recentre.pdelta, 4)}, a ratio of ${f(s.recentre.ratio, 2)}${s.recentre.ratio >= 1 ? ', so the line recentres.' : ', so the line may not recentre.'}`,
    })
  }

  blocks.push({ type: 'h', eyebrow: 'Device', text: `${s.size} forces and capacity design` })
  const dUlt = P.set.qd[s.size].dUlt
  const bounds = [s.dL, s.dev, s.dU]
  const fr = (name, get) => [name, ...bounds.map((d) => f(get(d)))]
  blocks.push({
    type: 'table',
    head: ['kN', 'LBH', 'Nominal', 'UBH'],
    widths: [0.46, 0.18, 0.18, 0.18],
    rows: [
      fr('F,slip at 1 mm', (d) => d.Fslip),
      ...(dUlt !== undefined ? [fr(`F,ult at ${dUlt} mm`, (d) => d.fLoad(dUlt))] : []),
      fr(dUlt !== undefined ? 'F at the 50 mm stop' : 'F,ult at 50 mm', (d) => d.Fult),
      fr(dUlt !== undefined ? 'F,restoring from 50 mm' : 'F,restoring', (d) => d.Frest),
      fr('F,residual', (d) => d.Fres),
      fr('F at 33 mm', (d) => d.fLoad(D_ULS)),
    ],
  })
  if (P.set.capCheck) {
    blocks.push({
      type: 'table',
      head: ['Brace capacity', 'F,max kN', 'φN,t kN', 'Ratio', ''],
      widths: [0.4, 0.15, 0.15, 0.15, 0.15],
      rows: [[`${s.brace} design capacity against F,max`, f(s.cap.Fmax), f(s.cap.phiNt), f(s.cap.ratio, 2), okCell(s.cap.ratio <= 1)]],
    })
  }
  blocks.push({ type: 'p', small: true, text: `F,max for capacity design is the UBH force at 50 mm: ${f(s.cap.Fmax)} kN (${f(s.cap.Fmax * B.c)} kN along the direction of loading). End connections: ${rb ? `1.25 N,nom = ${f(s.cap.os)} kN` : `optional DonoBrace overstrength ${f(s.cap.os)} kN`}.${dUlt !== undefined ? ` The QD65 product data gives F,ult at ${dUlt} mm; the loading line continues straight to the stop.` : ''}` })

  blocks.push({ type: 'h', eyebrow: 'Comparison', text: `The same line with ${bn} alone` })
  const capBasis = (d) => capBasisText(d, P, floor)
  const dbCals = (d) => (P.set.aloneCalsLimit === null
    ? `${f(d.Dcals)} mm`
    : { text: `${f(d.Dcals)} mm`, sub: `${f(d.calsStress, 0)} of ${P.set.aloneCalsLimit} MPa`, tone: d.okCals ? undefined : 'bad' })
  const pdText = (pd) => (pd.exempt ? `not required, cl 6.5.2(${pd.exempt})` : 'required, cl 6.5.2')
  blocks.push({
    type: 'table',
    head: ['', label(s.size), `${db4.brace} alone, Cat 4`, `${db3.brace} alone, Cat 3`],
    widths: [0.31, 0.23, 0.23, 0.23],
    rows: [
      ['ULS brace force', u ? `${f(u.F)} kN` : '-', { text: `${f(db4.Nstar)} kN`, sub: `of φN,t ${f(db4.phiNt)}`, tone: db4.okUls ? undefined : 'bad' }, { text: `${f(db3.Nstar)} kN`, sub: `of φN,t ${f(db3.phiNt)}`, tone: db3.okUls ? undefined : 'bad' }],
      ['ULS base shear coefficient V/W', u ? f(u.Sa, 3) : '-', { text: f(db4.Vs, 3), sub: `C,s ${f(db4.Cs, 1)} × C,d ${f(db4.V, 3)}` }, { text: f(db3.Vs, 3), sub: `C,s ${f(db3.Cs, 1)} × C,d ${f(db3.V, 3)}` }],
      ['Load path (method basis)', { text: `${f(s.cap.Fmax)} kN`, sub: 'F,max' }, { text: `${f(db4.Nconn)} kN`, sub: floor ? 'elastic, C,p' : 'elastic, S,p = 1.0' }, { text: `${f(db3.Nconn)} kN`, sub: capBasis(db3) }],
      ['End connections (overstrength)', rb ? { text: `${f(s.cap.os)} kN`, sub: '1.25 N,nom' } : `${f(s.cap.os)} kN`, { text: `${f(db4.osCapped)} kN`, sub: capBasis(db4) }, { text: `${f(db3.osCapped)} kN`, sub: capBasis(db3) }],
      ['ULS drift with k,dm', { text: u ? pct(u.driftKdm / 100, 2) : '-', sub: `limit ${DRIFT_LIMIT}%` }, ...[db4, db3].map((d) => ({ text: pct(d.driftKdm / 100, 2), sub: `limit ${DRIFT_LIMIT}%`, tone: d.okDrift ? undefined : 'bad' }))],
      ['SLS drift', pct(s.sls.Dpeak / (inp.h * 1000), 2), pct(db4.driftSls / 100, 2), pct(db3.driftSls / 100, 2)],
      ['P-delta analysis (NZS 1170.5)', s.pdelta ? { text: `θ ${f(s.pdelta.theta, 3)}`, sub: pdText(s.pdelta) } : '-', ...[db4, db3].map((d) => ({ text: `θ ${f(d.pdelta.theta, 3)}`, sub: pdText(d.pdelta) }))],
      ['CALS', c ? { text: `${f(c.D)} mm`, sub: `δ ${f(each(s, c.dqd))} of 50 mm${n === 2 ? ' each' : ''}` } : 'past stop', dbCals(db4), dbCals(db3)],
      ['Result', okCell(s.pass), okCell(db4.ok), okCell(db3.ok)],
    ],
  })
  blocks.push({ type: 'p', small: true, text: floor
    ? `Both ${bn}-only designs are parts on the floor spectrum (NZS 1170.5 cl 8.5): C,d = C,p(T,F) × C,ph, with no S,p, k,μ or minimum. Category 4 is elastic (μ = 1.0, C,ph = 1.0, C,s = 1.0). Category 3 is nominally ductile (μ = 1.25, C,ph = 0.85 from Table 8.2, C,s = 1.1 for a 1 to 2 storey tension-braced frame, NZS 3404 cl 12.12.6.3.2). Overstrength actions are ${rb ? 'φ,oms × N,nom (Holmes Solutions 2024, Table 4)' : '1.3 N,t'}, capped at the elastic response C,p(T,F) per NZS 3404 cl 12.9.1.2.2(4)(b) and (c).`
    : `Both ${bn}-only designs use S,p = 0.9 to NZS 3404. Category 4 is elastic (μ = 1.0, C,s = 1.0). Category 3 is nominally ductile (μ = 1.25, design action ÷ k,μ = ${f(db3.kmu, 2)}, C,s = 1.1 for a 1 to 2 storey tension-braced frame, NZS 3404 cl 12.12.6.3.2). Overstrength actions are ${rb ? 'φ,oms × N,nom (Holmes Solutions 2024, Table 4)' : '1.3 N,t'}, capped at the elastic response per NZS 3404 cl 12.9.1.2.2(4)(b) and (c).` })

  const date = when.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' })
  const time = when.toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' })
  return {
    kicker: 'SEISMIC SHIFT  |  QUAKE DEFENDER',
    title: rb ? 'QD65 + RB16 sizing summary' : 'Quake Defender sizing summary',
    subject: P.basisLine,
    meta: [
      ...(project ? [`Project: ${project}`] : []),
      `Generated ${date}, ${time}, from ${P.url}`,
      `Basis: ${P.basisLine}. Step 4 sizing only.`,
    ],
    footer: `${P.url}  |  For sizing only, not the design`,
    blocks,
  }
}

function summaryFilename(r, project, when) {
  const slug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  const d = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`
  return ['qd-sizing', project ? slug(project) : null, slug(r.selected.size), d].filter(Boolean).join('-') + '.pdf'
}

// ─────────────────────────────────────────────────────────────────────────────
// Results
// ─────────────────────────────────────────────────────────────────────────────

const MESSAGE_CLASS = {
  bad: 'bg-red-50 border-red-200 text-red-700',
  warn: 'bg-[#fdf6ec] border-[#c07c1c]/40 text-[#7a4a10]',
  info: 'bg-[#eef1f3] border-slate-200 text-slate-700',
}

// One column per size (only three), so the table fits without scrolling even on
// a phone. The size shown in the rest of the results is tinted.
function SizeTable({ r }) {
  const P = useProduct()
  const SIZES = P.set.sizes
  const sel = r.selected.size
  const rows = sizeRowDefs(r)
  const tint = (size) => (size === sel ? 'bg-[#eef1f3]' : '')
  return (
    <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full text-xs sm:text-sm text-left border-collapse">
        <thead>
          <tr className="bg-[#17638f] text-white">
            <th className="px-2 sm:px-3 py-2 font-black text-xs align-bottom">Size</th>
            {SIZES.map((size) => (
              <th key={size} className={`px-2 sm:px-3 py-2 text-right align-bottom ${size === sel ? 'bg-[#0f4c6e]' : ''}`}>
                <span className="block font-black text-xs whitespace-nowrap">
                  {r.selected.devices === 2 && '2 × '}{size}<span className="hidden sm:inline"> + </span><br className="sm:hidden" />{P.set.qd[size].brace}
                </span>
                <span className="block text-[0.6rem] sm:text-[0.68rem] font-bold uppercase tracking-wide opacity-80 whitespace-nowrap">
                  {size === r.modelSize ? (
                    <><span className="sm:hidden">model</span><span className="hidden sm:inline">your model</span></>
                  ) : (
                    <><span className="sm:hidden">est.</span><span className="hidden sm:inline">estimated</span></>
                  )}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 bg-white">
          {rows.map(([name, get]) => (
            <tr key={name}>
              <Td className="!px-2 sm:!px-3">{name}</Td>
              {SIZES.map((size) => <Num key={size} className={`!px-2 sm:!px-3 ${tint(size)}`}>{get(r.all[size])}</Num>)}
            </tr>
          ))}
          <tr>
            <Td className="!px-2 sm:!px-3">Result</Td>
            {SIZES.map((size) => (
              <Td key={size} className={`!px-2 sm:!px-3 text-right ${tint(size)}`}>
                <Chip ok={r.all[size].pass} />
                {aloneHint(r, P, size) && <span className="block mt-1 text-[0.68rem] leading-snug font-bold text-slate-500">{aloneHint(r, P, size)}</span>}
              </Td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// The pass / fail headline, shared by the page and the summary PDF.
function headline(r, P) {
  const s = r.selected
  const label = (size) => labelOf(P, size, s.devices)
  const auto = r.input.size === 'auto' && multiSize(P)
  const checks = `the Step 3 locking checks and the Step 4 one-point checks${s.devices === 2 ? ', with the pair at nominal and mismatched bounds' : ''}`
  let big
  let sub
  if (auto && r.recommended) {
    big = `${label(r.recommended)} passes`
    sub = `Smallest size that passes ${checks}.`
  } else if (auto) {
    big = 'No standard QD size passes'
    sub = `Showing ${label(s.size)}. See the size table and messages below.`
  } else if (s.pass) {
    big = `${label(s.size)} passes`
    sub = `Passes ${checks}.`
  } else {
    const failed = []
    if (!s.passLock) failed.push('locking')
    if (!s.op.uls.pass) failed.push('ULS')
    if (!s.op.cals.pass) failed.push('CALS')
    if (!s.op.duct.pass) failed.push('ductility')
    if (s.mismatch?.some((p) => !p.pass)) failed.push('mismatched pair')
    big = `${label(s.size)} fails`
    sub = `Fails the ${failed.join(', ')} check${failed.length > 1 ? 's' : ''}.${
      !multiSize(P) ? '' : r.recommended ? ` ${label(r.recommended)} is the smallest size that passes.` : ' No standard QD size passes.'
    }`
  }
  return { big, sub, pass: auto ? !!r.recommended : s.pass }
}

// The stat tiles under the headline, shared by the page and the summary PDF.
function summaryStats(r, P) {
  const s = r.selected
  const u = s.uls
  const c = s.cals
  const db = r.donoBrace
  const okText = (d) => (d.ok ? 'passes' : 'fails')
  const q = equivalentMu(s, r.input)
  const pair = s.devices === 2
  return [
    { k: pair ? 'Travel of each QD at ULS' : 'QD travel at ULS', v: u ? f(each(s, u.dqd)) : '-', unit: 'of 33 mm' },
    { k: pair ? 'Travel of each QD at CALS' : 'QD travel at CALS', v: c ? f(each(s, c.dqd)) : 'past stop', unit: c ? 'of 50 mm' : '' },
    { k: 'Displacement ductility μ at ULS', v: u ? f(u.mu, 2) : '-', unit: 'Δ ÷ Δ,y' },
    { k: 'Equivalent ductility μ,eq', v: muEqText(q), unit: muEqBasis(q) },
    { k: 'Brace force at ULS', v: u ? f(u.F) : '-', unit: 'kN' },
    isRb(P)
      ? { k: `${db.brace} alone, Cat 4 / Cat 3`, v: `${okText(db)} / ${okText(r.donoBraceCat3)}`, unit: '' }
      : { k: 'DonoBrace alone, Cat 4 / Cat 3', v: `${db.brace} / ${r.donoBraceCat3.brace}`, unit: '' },
    ...(P.set.capCheck ? [{ k: `F,max ÷ ${s.brace} φN,t`, v: f(s.cap.ratio, 2), unit: `${f(s.cap.Fmax)} of ${f(s.cap.phiNt)} kN` }] : []),
  ]
}

// Start of the "For sizing only" note, shared by the page and the summary PDF.
const sizingOnlyText = (P) => (isRb(P)
  ? 'These checks size QD65 with RB16 ReidBrace from your initial model; they are not the design. The real configuration, with QD65 and RB16 in every braced bay, is checked'
  : 'These checks select a QD and DonoBrace size from your initial model; they are not the design. The real configuration, with the selected QD and DonoBrace in every braced bay, is checked')

// Shown in place of the results while any input is blank.
function Waiting({ form, pending }) {
  const P = useProduct()
  const roof = isRoofBracing(form)
  return (
    <div className="bg-slate-50 border border-slate-100 rounded-2xl p-5 sm:p-6">
      <p className="text-lg font-black tracking-tight text-slate-900">
        {roof ? 'Enter the results from your T06 model to see the sizing.' : 'Enter the remaining inputs to see the sizing.'}
      </p>
      <p className="text-sm text-slate-500 mt-3 mb-1">Still needed:</p>
      <ul className="list-disc pl-5 text-sm text-slate-700 space-y-0.5">
        {pending.map((k) => <li key={k}>{fieldLabel(k, form)}</li>)}
      </ul>
      {roof && (
        <p className="text-sm text-slate-500 leading-relaxed mt-3">
          {isRb(P)
            ? 'The example is wall bracing, so selecting T06 clears its building values. Load example puts them back.'
            : 'The worked example is a T01 wall bay, so selecting T06 clears its building values. Load worked example puts them back.'}
        </p>
      )}
    </div>
  )
}

function Summary({ r }) {
  const P = useProduct()
  const { big, sub, pass } = headline(r, P)
  const stats = summaryStats(r, P)

  return (
    <div className="bg-slate-50 border border-slate-100 rounded-2xl p-3 sm:p-5 md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Chip ok={pass} />
        <p className="text-2xl md:text-3xl font-black tracking-tighter text-slate-900">{big}</p>
      </div>
      <p className="text-sm text-slate-500 mt-1.5">{sub}</p>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-5">
        {stats.map((st) => (
          <div key={st.k} className="bg-white border border-slate-100 rounded-xl px-3.5 py-3">
            <p className="text-xs font-black text-slate-400">{st.k}</p>
            <p className="font-black text-xl tracking-tight text-slate-900 tabular-nums mt-1">
              {st.v}
              {st.unit && <small className="text-xs font-bold text-slate-400 tracking-normal ml-1">{st.unit}</small>}
            </p>
          </div>
        ))}
      </div>

      <SizeTable r={r} />
      <Note>
        {sizeNote(r)}{multiSize(P) && <> Sizes other than your model&rsquo;s are estimated by scaling the brace stiffness; re-run your model with the size you choose.</>}
      </Note>
    </div>
  )
}

function Messages({ messages }) {
  if (!messages.length) return null
  return (
    <ul className="space-y-2">
      {messages.map((m) => (
        <li key={m.code} className={`border rounded-xl px-4 py-2.5 text-sm leading-relaxed ${MESSAGE_CLASS[m.level]}`}>
          {m.text}
        </li>
      ))}
    </ul>
  )
}

function ModelBasis({ B, input }) {
  const P = useProduct()
  return (
    <section>
      <StepHead eyebrow="Your model" title="What the calculator reads from it" />
      <Table>
        {basisRows(B, input).map(([k, v]) => <tr key={k}><Td>{k}</Td><Num>{v}</Num></tr>)}
      </Table>
      {isRoofBracing(input) && <Note>{T06_NOTE}</Note>}
    </section>
  )
}

function DeviceSection({ s, B }) {
  const P = useProduct()
  const dUlt = P.set.qd[s.size].dUlt
  const bounds = [s.dL, s.dev, s.dU]
  const row = (name, get) => (
    <tr key={name}>
      <Td>{name}</Td>
      {bounds.map((d) => <Num key={d.bound}>{f(get(d))}</Num>)}
    </tr>
  )
  return (
    <section>
      <StepHead eyebrow="Device" title={`${s.size} hysteresis, full loop to the hard stop`} />
      <p className="text-base text-slate-500 leading-relaxed mb-4">
        The dots show where the SLS, ULS and CALS points sit on the loop, the same points as on the ADRS below. The green dot is the Step 3 SLS locking-check force, {f(s.FbSLS)} kN: the larger of the SLS brace forces at T,e and at the full-bar-area period, which should stay below the LBH slip force. The SLS point on the ADRS below is the displacement demand at T,e. ULS travel is limited to 33 mm; at CALS the QD may travel to its hard stop at 50 mm.
        {s.devices === 2 && ' With two QDs per brace, both carry the brace force, so the loop and the dots are for each device, and the brace travels twice as far.'}
      </p>
      <div className="grid gap-5">
        <div className="max-w-2xl"><LoopChart s={s} /></div>
        <div className="max-w-2xl">
          <Table head={['kN', 'LBH', 'Nominal', 'UBH']}>
            {row('F,slip at 1 mm', (d) => d.Fslip)}
            {dUlt !== undefined && row(`F,ult at ${dUlt} mm`, (d) => d.fLoad(dUlt))}
            {row(dUlt !== undefined ? 'F at the 50 mm stop' : 'F,ult at 50 mm', (d) => d.Fult)}
            {row(dUlt !== undefined ? 'F,restoring from 50 mm' : 'F,restoring', (d) => d.Frest)}
            {row('F,residual', (d) => d.Fres)}
            {row('F at 33 mm', (d) => d.fLoad(D_ULS))}
          </Table>
          <Note>
            F,max for capacity design is the UBH force at 50 mm: {f(s.cap.Fmax)} kN ({f(s.cap.Fmax * B.c)} kN along the direction of loading).
            {dUlt !== undefined && <> The QD65 product data gives F,ult at {dUlt} mm; the loading line continues straight to the stop, so F,restoring here is from 50 mm.</>}
          </Note>
          {P.set.capCheck && (
            <div className="mt-4">
              <Table head={['Brace capacity', 'F,max kN', 'φN,t kN', 'Ratio', '']}>
                <tr>
                  <Td>{s.brace} design capacity against F,max</Td>
                  <Num>{f(s.cap.Fmax)}</Num>
                  <Num>{f(s.cap.phiNt)}</Num>
                  <Num>{f(s.cap.ratio, 2)}</Num>
                  <Td className="text-right"><Chip ok={s.cap.ratio <= 1} /></Td>
                </tr>
              </Table>
              <Note>
                The QD is the fuse: the brace has to stay elastic up to the largest force the QD can deliver, the UBH force at the hard stop. {s.brace} φN,t = 0.9 × A × f,y for grade 500E ReidBar.
              </Note>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

function ChecksSection({ s, input }) {
  const P = useProduct()
  const label = (size) => labelOf(P, size, s.devices)
  const u = s.uls
  const q = equivalentMu(s, input)
  const opRow = (name, op, lam, cmp) => (
    <tr key={name}>
      <Td>{name}</Td>
      <Num>{f(lam, 2)}</Num>
      <Num>{f(op.D)}</Num>
      <Num>{f(op.T, 3)}</Num>
      <Num>{pct(op.xi)}</Num>
      <Num>{f(op.Sd)}</Num>
      <Num>{cmp} {f(op.D)}</Num>
      <Td className="text-right"><Chip ok={op.pass} /></Td>
    </tr>
  )
  return (
    <>
      <section>
        <StepHead eyebrow="Step 3" title={`Locking checks for ${label(s.size)}`} />
        <p className="text-base text-slate-500 leading-relaxed mb-4">
          The QD must stay locked for SLS earthquake and ULS wind: the SLS brace force is compared with the lower-bound (LBH) slip force, and 1.3 × the wind brace force with the nominal slip force.
        </p>
      <Table head={['Locking', 'Brace force kN', 'F,slip kN', 'Ratio', '']}>
        <tr>
          <Td>SLS earthquake, Fb,SLS</Td>
          <Num>{f(s.lockSLS.F)}</Num>
          <Num>{f(s.lockSLS.cap)} LBH</Num>
          <Num>{f(s.lockSLS.ratio, 2)}</Num>
          <Td className="text-right"><Chip ok={s.lockSLS.ratio <= 1} /></Td>
        </tr>
        <tr>
          <Td>1.3 × ULS wind, 1.3 Fb,wind</Td>
          <Num>{f(s.lockWind.F)}</Num>
          <Num>{f(s.lockWind.cap)} nominal</Num>
          <Num>{f(s.lockWind.ratio, 2)}</Num>
          <Td className="text-right"><Chip ok={s.lockWind.ratio <= 1} /></Td>
        </tr>
      </Table>
      </section>
      <section>
        <StepHead eyebrow="Step 4" title={`One-point checks for ${label(s.size)}`} />
      <p className="text-base text-slate-500 leading-relaxed mb-4">
        Governing ULS limit: {s.limGov.label}, Δ,lim = {f(s.Dlim)} mm. Activation at Δ,y = {f(s.Dy)} mm; hard stop at Δ,stop = {f(s.Dstop)} mm.
      </p>
      <Table head={['Check', 'λ', 'Δ mm', 'T s', 'ξ', 'S,d mm', 'Limit', '']}>
        {opRow('ULS, at Δ,lim', s.op.uls, 1, '≤')}
        {opRow(s.devices === 2 ? 'ULS, devices at 33 mm each' : 'ULS, device at 33 mm', s.op.dev33, 1, '≤')}
        {opRow('CALS, at δ,stop', s.op.cals, input.lamC, '≤')}
        {opRow('Ductility μ > 1.25, at 1.25 Δ,y', s.op.duct, 1, '≥')}
      </Table>
      <Note>
        The ductility check confirms μ above 1.25 from one spectrum reading. The actual displacement ductility at the ULS performance point is {u ? `μ = ${f(u.mu, 2)}` : 'not available'}{u ? `; the equivalent ductility ${q?.floor ? 'for a part, through C,ph,' : 'for a force-based check'} is μ,eq = ${muEqText(q)}${q?.floor ? ` (C,ph,eq = ${f(q.Cph, 2)})` : ''}` : ''}.
      </Note>
      {s.mismatch && (
        <>
          <h3 className="text-lg font-black tracking-tight text-slate-900 mt-6 mb-2">Two QDs per brace: nominal and mismatched bounds</h3>
          <Table head={PAIR_HEAD} minWidth="40rem">
            {pairRows(s).map((p) => (
              <tr key={p.name}>
                <Td>{p.name}</Td>
                <Td>{p.limit}</Td>
                <Num>{p.Dlim}</Num>
                <Num>{p.x}</Num>
                <Num>{p.uls}</Num>
                <Num>{p.Dstop}</Num>
                <Num>{p.cals}</Num>
                <Td className="text-right"><Chip ok={p.pass} /></Td>
              </tr>
            ))}
          </Table>
          <Note>{PAIR_NOTE}</Note>
        </>
      )}
      </section>
      <section>
        <StepHead eyebrow="Preliminary Step 7" title={`SLS, ULS and CALS performance points for ${label(s.size)}`} />
        <PerformancePoints s={s} input={input} />
      </section>
    </>
  )
}

// A number with its basis in small type underneath, so three columns stay narrow.
function Basis({ value, basis }) {
  return (
    <>
      {value}
      {basis && <span className="block text-[0.7rem] font-medium text-slate-400 whitespace-normal leading-snug mt-0.5">{basis}</span>}
    </>
  )
}

function ComparisonSection({ s, db4, db3, input }) {
  const P = useProduct()
  const rb = isRb(P)
  const bn = P.set.braceName
  const floor = isFloorSpectrum(input)
  const h = input.h
  const label = (size) => labelOf(P, size, s.devices)
  const u = s.uls
  const c = s.cals
  const dbCals = (d) =>
    P.set.aloneCalsLimit === null ? (
      `${f(d.Dcals)} mm`
    ) : (
      <span className={d.okCals ? '' : 'text-red-600'}>
        <Basis value={`${f(d.Dcals)} mm`} basis={`${f(d.calsStress, 0)} of ${P.set.aloneCalsLimit} MPa`} />
      </span>
    )
  const failList = (d) => [!d.okUls && 'ULS strength', !d.okCals && 'CALS stress', !d.okDrift && 'drift'].filter(Boolean).join(', ')
  const fails = (d) => (d.ok ? '' : rb ? ` ${d.brace} alone fails as Category ${d.category} (${failList(d)}).` : ` Even DB25 fails as Category ${d.category} (${failList(d)}).`)
  const pdText = (pd) => (pd.exempt ? `not required, cl 6.5.2(${pd.exempt})` : 'required, cl 6.5.2')
  const capBasis = (d) => capBasisText(d, P, floor)
  return (
    <section>
      <StepHead eyebrow="Comparison" title={`The same line with ${bn} alone`} />
      <p className="text-base text-slate-500 leading-relaxed mb-2">Two {bn}-only designs of the same line to NZS 3404{floor ? ', as parts on the floor spectrum (NZS 1170.5 cl 8.5)' : ''}:</p>
      <ul className="list-disc pl-5 space-y-1.5 text-base text-slate-500 leading-relaxed mb-4">
        <li><strong className="text-slate-700">Both:</strong> {floor ? 'C,d = C,p(T,F) × C,ph, with no S,p, k,μ or minimum' : 'S,p = 0.9'}, {rb ? 'period from the full modulus E, displacements from E,eq' : 'period from the full bar area, displacements from the SRF stiffness'}.</li>
        <li><strong className="text-slate-700">Category 4</strong> (elastic, μ = 1.0){rb ? '' : ': the DonoBrace method'}.{floor ? ' C,ph = 1.0.' : ''} C,s = 1.0.</li>
        <li>
          <strong className="text-slate-700">Category 3</strong> (nominally ductile, μ = 1.25, NZS 3404 Table 12.2.4): {floor ? 'C,ph = 0.85 (NZS 1170.5 Table 8.2)' : <>design action ÷ k,μ = {f(db3.kmu, 2)} (NZS 1170.5 cl 5.2.1.1)</>}, elastic displacement × μ (cl 7.2.1.1), and strength × C,s = 1.1 for a 1 to 2 storey tension-braced frame (NZS 3404 cl 12.12.6.3.2).
        </li>
        {rb ? (
          <li>
            <strong className="text-slate-700">Bar:</strong> RB16 only, checked for N* ≤ φN,t and drift × k,dm ≤ {DRIFT_LIMIT}% (NZS 1170.5 cl 7.5.1). No brace stress limit is applied at the CALS displacement.
          </li>
        ) : (
          <li>
            <strong className="text-slate-700">Bar size:</strong> the smallest bar with N* ≤ φN,t, drift × k,dm ≤ {DRIFT_LIMIT}% (NZS 1170.5 cl 7.5.1), and brace stress at the CALS displacement ≤ {P.set.aloneCalsLimit} MPa, the bar&rsquo;s ultimate strength.
          </li>
        )}
      </ul>
      {(!db4.ok || !db3.ok) && (
        <p className="text-sm font-bold text-red-600 mb-4">{fails(db4)}{fails(db3)}</p>
      )}
      <Table
        head={['', label(s.size), `${db4.brace} alone, Cat 4`, `${db3.brace} alone, Cat 3`]}
        cols={['31%', '23%', '23%', '23%']}
        minWidth="34rem"
      >
        <tr>
          <Td>ULS brace force</Td>
          <Num>{u ? `${f(u.F)} kN` : '-'}</Num>
          <Num><Basis value={`${f(db4.Nstar)} kN`} basis={`of φN,t ${f(db4.phiNt)}`} /></Num>
          <Num><Basis value={`${f(db3.Nstar)} kN`} basis={`of φN,t ${f(db3.phiNt)}`} /></Num>
        </tr>
        <tr>
          <Td>ULS base shear coefficient V/W</Td>
          <Num>{u ? f(u.Sa, 3) : '-'}</Num>
          <Num><Basis value={f(db4.Vs, 3)} basis={`C,s ${f(db4.Cs, 1)} × C,d ${f(db4.V, 3)}`} /></Num>
          <Num><Basis value={f(db3.Vs, 3)} basis={`C,s ${f(db3.Cs, 1)} × C,d ${f(db3.V, 3)}`} /></Num>
        </tr>
        <tr>
          <Td>Load path (method basis)</Td>
          <Num><Basis value={`${f(s.cap.Fmax)} kN`} basis="F,max" /></Num>
          <Num><Basis value={`${f(db4.Nconn)} kN`} basis={floor ? 'elastic, C,p' : 'elastic, S,p = 1.0'} /></Num>
          <Num><Basis value={`${f(db3.Nconn)} kN`} basis={capBasis(db3)} /></Num>
        </tr>
        <tr>
          <Td>End connections (overstrength)</Td>
          <Num>{rb ? <Basis value={`${f(s.cap.os)} kN`} basis="1.25 N,nom" /> : `${f(s.cap.os)} kN`}</Num>
          <Num><Basis value={`${f(db4.osCapped)} kN`} basis={capBasis(db4)} /></Num>
          <Num><Basis value={`${f(db3.osCapped)} kN`} basis={capBasis(db3)} /></Num>
        </tr>
        <tr>
          <Td>ULS drift with k,dm</Td>
          <Num><Basis value={u ? pct(u.driftKdm / 100, 2) : '-'} basis={`limit ${DRIFT_LIMIT}%`} /></Num>
          {[db4, db3].map((d) => (
            <Num key={d.category} className={d.okDrift ? '' : 'text-red-600'}><Basis value={pct(d.driftKdm / 100, 2)} basis={`limit ${DRIFT_LIMIT}%`} /></Num>
          ))}
        </tr>
        <tr>
          <Td>SLS drift</Td>
          <Num>{pct(s.sls.Dpeak / (h * 1000), 2)}</Num>
          <Num>{pct(db4.driftSls / 100, 2)}</Num>
          <Num>{pct(db3.driftSls / 100, 2)}</Num>
        </tr>
        <tr>
          <Td>P-delta analysis (NZS 1170.5)</Td>
          <Num>{s.pdelta ? <Basis value={`θ ${f(s.pdelta.theta, 3)}`} basis={pdText(s.pdelta)} /> : '-'}</Num>
          {[db4, db3].map((d) => (
            <Num key={d.category}><Basis value={`θ ${f(d.pdelta.theta, 3)}`} basis={pdText(d.pdelta)} /></Num>
          ))}
        </tr>
        <tr>
          <Td>CALS</Td>
          <Num>{c ? <Basis value={`${f(c.D)} mm`} basis={`δ ${f(each(s, c.dqd))} of 50 mm${s.devices === 2 ? ' each' : ''}`} /> : 'past stop'}</Num>
          <Num>{dbCals(db4)}</Num>
          <Num>{dbCals(db3)}</Num>
        </tr>
      </Table>
      <Note>
        {rb
          ? 'ReidBrace overstrength actions are φ,oms × N,nom, with φ,oms = 1.0 for Category 4 and 1.25 for Category 3 (Holmes Solutions 2024, Table 4), capped at the elastic response (NZS 3404 cl 12.9.1.2.2(4)(b); for Category 4 the S,p = 1.0 elastic actions of cl 12.9.1.2.2(2) are the upper limit). Where the cap governs a Category 3 connection, cl 12.9.1.2.2(4)(c) then sets it at 1.25 × the brace design capacity, 1.25 φN,t, which assumes bolted, pinned or fillet-welded connections. The QD column’s end connections use 1.25 N,nom.'
          : 'DonoBrace overstrength actions are 1.3 N,t, capped at the elastic response (NZS 3404 cl 12.9.1.2.2(4)(b); for Category 4 the S,p = 1.0 elastic actions of cl 12.9.1.2.2(2) are the upper limit). Where the cap governs a Category 3 connection, cl 12.9.1.2.2(4)(c) then sets it at 1.25 × the brace design capacity, 1.25 φN,t, which assumes bolted, pinned or fillet-welded connections.'}
        {floor && ' On the floor spectrum the elastic response is the part force C,p(T,F) with C,ph = 1.0 and no S,p.'}
      </Note>
    </section>
  )
}

// The working, grouped by what each step does, in the methodology's Appendix A notation.
function workingEquations(P, input) {
  const roof = isRoofBracing(input)
  const pair = devicesOf(input) === 2
  const floor = isFloorSpectrum(input)
  return [
    ['From your model, the 0.1g case', [
      ['K/W = (2π ÷ T,e)² ÷ g', 'Stiffness per unit seismic weight.'],
      [roof ? 'S,a,0.1 = K/W × Δ*' : 'S,a,0.1 = K/W × Δ,0.1', 'V/W of the load case; close to 0.1 when T,e, the seismic weight and Δ,0.1 are consistent.'],
      ['f = e,0.1 ÷ F,0.1', isRb(P) ? 'Brace flexibility (RB16 with E,eq).' : 'Brace flexibility, scaled by (SRF × A) for the other bar sizes.'],
      ['Δ,o = (Δ,0.1 − e,0.1 ÷ cos θ) ÷ F,0.1', 'Roof displacement per kN of brace force from elements other than the critical brace.'],
    ]],
    ['Backbone, at QD travel δ', [
      ['F(δ)', 'From the QD loop.'],
      [roof ? 'Δ(δ) = F (f ÷ cos θ + Δ,o) ÷ Γ + δ ÷ cos θ' : 'Δ(δ) = F (f ÷ cos θ + Δ,o) + δ ÷ cos θ', roof ? 'Single-mass roof displacement.' : 'Roof displacement.'],
      ['V/W = (1 − p) S,a,0.1 F ÷ F,0.1 + p (K/W) Δ', 'Base shear coefficient; p is the share of storey shear taken by other elements.'],
    ]],
    ['Demand at each point', [
      ['T = 2π √(Δ ÷ (g V/W))', 'Effective (secant) period.'],
      ['ξ = 0.05 + A(δ) ÷ (π F cos θ Δ) × braced-line share of V', 'Equivalent viscous damping; A(δ) is the QD loop area.'],
      ['η(ξ) = √(0.07 ÷ (0.02 + ξ))', 'Spectrum reduction for that damping.'],
      ['S,d = λ × S,p factor × η(ξ) × C(T) × g (T ÷ 2π)²', 'Demand displacement; λ = 1 at ULS and 1.5 at CALS, S,p factor per the option chosen.'],
    ]],
    ...(roof ? [['T06 roof bracing', [
      ['Δ* = Δ,0.1 ÷ Γ', 'Equivalent single-mass displacement, used for K/W and S,a,0.1.'],
      ['Δ,peak = F (f ÷ cos θ + Δ,o) + δ ÷ cos θ', 'Peak of the roof, used for drift; f and Δ,o from the peak values.'],
    ]]] : []),
    ...(pair ? [['Two QDs per brace', [
      ['δ = δ,1 + δ,2', 'Both devices carry F, so the travel in the backbone and the damping is the sum of the two: twice one device at nominal.'],
      ['A(δ) = A,1(δ,1) + A,2(δ,2)', 'Loop area of the pair; twice one device at nominal.'],
      ['δ,i(F) on each device’s own loading line', 'Mismatched bounds: at the shared force the weaker device is further along, and the limits are where it reaches 33 mm and 50 mm.'],
    ]]] : []),
    ...(floor ? [['Floor spectrum (NZS 1170.5 Section 8)', [
      ['C(T) = C(0) × C,Hi × C,i(T)', 'Replaces the site spectrum in the demand above: C(0) = C,h(0) Z R, C,Hi = min(1 + h,i ÷ 6, 1 + 10 h,i ÷ h,n, 3.0), C,i = 2.0 to 0.75 s, 2 (1.75 − T) to 1.5 s, then 0.5.'],
      [`C(T) ≤ ${f(FPH_CAP, 1)} g`, 'F,ph ≤ 3.6 W,p (cl 8.5.1); CALS takes λ × the capped spectrum.'],
      ['No C,ph', 'The QD ductility is in the damping η(ξ), so the part response factor is not applied as well.'],
      ['No S,p at SLS', 'The SLS demand on the floor spectrum is not reduced by S,p; ULS and CALS keep the S,p factor of the option chosen.'],
      ['C(T) = C(T,n) × (T,n ÷ T)² from T,n to T*', 'Held displacement: C,i falls so steeply that C T², and so S,d, peaks at T,n = 7/6 s and then falls. The QD demand holds the peak displacement until the C,i = 0.5 branch catches up at T* = 1.78 s (T,n moves later where the 3.6 g cap reaches the falling branch). The brace-alone forces keep the code C,p.'],
    ]]] : []),
  ]
}

function Equations({ groups }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 md:p-5 space-y-5">
      {groups.map(([title, rows]) => (
        <div key={title}>
          <p className="text-sm font-black tracking-tight text-slate-700 mb-2">{title}</p>
          <dl className="space-y-2">
            {rows.map(([eq, what]) => (
              <div key={eq} className="md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6">
                <dt className="text-sm font-bold text-slate-800">{eq}</dt>
                <dd className="text-sm text-slate-500 leading-relaxed">{what}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}

function PerformancePoints({ s, input }) {
  const P = useProduct()
  const u = s.uls
  const c = s.cals
  const pp = (x, name) =>
    x ? (
      <tr key={name}>
        <Td>{name}</Td>
        <Num>{f(x.D)}</Num>
        <Num>{f(each(s, x.dqd))}</Num>
        <Num>{f(x.F)}</Num>
        <Num>{f(x.Sa, 3)}</Num>
        <Num>{f(x.T, 3)}</Num>
        <Num>{pct(x.xi)}</Num>
      </tr>
    ) : (
      <tr key={name}>
        <Td>{name}</Td>
        <td colSpan={6} className="px-3 py-2 text-red-600 font-bold">Demand exceeds capacity before the hard stop</td>
      </tr>
    )

  return (
    <div>
      <p className="text-base text-slate-500 leading-relaxed mb-4">
        A preliminary version of methodology Step 7, from the estimated backbone; confirm it with the cyclic pushover of your model (Steps 5 to 7). The estimated capacity curve against the damped demand spectra, with the spectrum reduced by {spText(input)} ({SP_METHOD_LABEL[input.spMethod ?? 'marriott']}). Each performance point is where the capacity curve meets the spectrum for its own effective damping. The SLS point is on the T,e line of your {P.set.braceName}-only model; the capacity curve includes the small flexibility of the locked QD, so the SLS point sits slightly above it.
      </p>
      <div className="max-w-3xl">
        <AdrsChart s={s} input={input} />
      </div>
      {isFloorSpectrum(input) && <Note>{floorAdrsNote(input, P.set.braceName)}</Note>}
      <Table className="mt-5" head={['Performance point', 'Δ mm', s.devices === 2 ? 'δ each mm' : 'δ mm', 'Brace kN', 'V/W', 'T,eff s', 'ξ,eff']}>
        {pp(s.sls, s.sls.locked ? 'SLS (QD locked)' : 'SLS (QD slipping)')}
        {pp(u, 'ULS')}
        {pp(c, `CALS (λ = ${f(input.lamC, 2)})`)}
      </Table>
      {u && (
        <Note>
          ULS drift × k,dm = {pct(u.driftKdm / 100, 2)} (limit {DRIFT_LIMIT}%); stability coefficient θ = {f(u.theta, 3)}, so P-delta analysis is {s.pdelta?.exempt ? `not required (NZS 1170.5 cl 6.5.2(${s.pdelta.exempt}))` : 'required (NZS 1170.5 cl 6.5.2)'}; {s.brace} utilisation {f(u.util, 2)}. Recentring (preliminary Step 9): the UBH residual force gives a restoring V/W of {f(s.recentre.restoring, 4)} against the P-delta demand Δ,y,UBH ÷ h = {f(s.recentre.pdelta, 4)}, a ratio of {f(s.recentre.ratio, 2)}{s.recentre.ratio >= 1 ? ', so the line recentres' : <strong className="text-red-600">, so the line may not recentre</strong>}.
        </Note>
      )}
    </div>
  )
}

function Working({ s, input }) {
  const P = useProduct()
  const label = (size) => labelOf(P, size, s.devices)
  const pair = s.devices === 2
  const bb = (name, st) => (
    <tr key={name}>
      <Td>{name}</Td>
      <Num>{f(each(s, st.dqd))}</Num>
      <Num>{f(st.F)}</Num>
      <Num>{f(st.D)}</Num>
      <Num>{f(st.Sa, 3)}</Num>
    </tr>
  )

  return (
    <details className="pt-8 border-t border-slate-100 group">
      <summary className={`inline-flex items-center gap-2 cursor-pointer select-none text-sm font-black tracking-wide uppercase text-[#17638f] hover:text-[#0f4c6e] transition motion-reduce:transition-none list-none [&::-webkit-details-marker]:hidden rounded ${BUTTON_FOCUS}`}>
        <span>Show working</span>
        <svg className="w-3 h-3 transition-transform group-open:rotate-180" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>

      <div className="mt-4 pl-4 md:pl-5 border-l-2 border-slate-200 space-y-5">
        <p className="text-base text-slate-500 leading-relaxed">
          Estimated backbone for {label(s.size)}. The capacity curve is built from your model: its elastic part scales with brace force, QD travel adds {pair ? 'the travel of both devices' : 'δ'} ÷ cos θ, and the base shear coefficient follows the brace force.
        </p>
        <Table head={['Backbone point', pair ? 'δ each mm' : 'δ mm', 'F kN', 'Δ mm', 'V/W']}>
          {bb('Activation, Δ,y', s.pts.y)}
          {bb('1.25 Δ,y', s.pts.y125)}
          {bb('Governing ULS limit, Δ,lim', s.pts.lim)}
          {bb(pair ? 'Device limit, δ = 33 mm each' : 'Device limit, δ = 33 mm', s.pts.d33)}
          {bb('Hard stop, Δ,stop', s.pts.stop)}
        </Table>
        <Equations groups={workingEquations(P, input)} />
      </div>
    </details>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

export default function QdSizingCalculator({ product = 'donobrace' }) {
  const P = PRODUCTS[product] ?? PRODUCTS.donobrace
  return (
    <ProductContext.Provider value={P}>
      <Calculator P={P} />
    </ProductContext.Provider>
  )
}

function Calculator({ P }) {
  const [form, setForm] = useState(() => exampleForm(P))
  const [errors, setErrors] = useState({})
  const [pending, setPending] = useState([])
  const edited = useRef(new Set())
  const [result, setResult] = useState(() => runQdSizing(P.example, P.set))
  // Analytics events carry which page they came from.
  const track = (event, params) => trackEvent(event, { ...params, product: P.key })
  const [evalFailed, setEvalFailed] = useState(false)
  const [status, setStatus] = useState({ text: '', error: false })
  const [project, setProject] = useState('')
  const [pdfBusy, setPdfBusy] = useState(false)
  const projectId = useId()
  const termsRef = useRef(null)
  const onTerms = () => termsRef.current?.showModal()

  // Recalculate on every change; on invalid or unevaluable input, keep showing
  // the last good result and flag the fields instead.
  function recalc(next) {
    setForm(next)
    const parsed = parseForm(next)
    setErrors(parsed.errors)
    setPending(parsed.pending)
    // A "fix the inputs first" message from the PDF button no longer applies once the inputs are complete.
    if (parsed.ok) setStatus((st) => (st.error ? { text: '', error: false } : st))
    if (!parsed.ok) return
    try {
      setResult(runQdSizing(parsed.input, P.set))
      setEvalFailed(false)
    } catch {
      setEvalFailed(true)
    }
  }

  const onChange = (key, value) => {
    if (key !== 'typology') edited.current.add(key)
    const next = { ...form, [key]: value }
    // Selecting T06 clears the worked example's building values (and leaves panels blank) so the engineer enters
    // their own; anything they have already typed is kept.
    if (key === 'typology' && value === 'T06' && form.typology !== 'T06') {
      for (const k of T06_CLEARS) if (k in form && !edited.current.has(k)) next[k] = ''
    }
    recalc(next)
    if (key === 'devices') track('qd_sizing_devices_change', { devices: value })
    if (key === 'spectrum') track('qd_sizing_spectrum_change', { spectrum: value })
  }

  function onSize(size) {
    if (size === form.size) return
    recalc({ ...form, size })
    track('qd_sizing_size_change', { size })
  }

  function onSpMethod(spMethod) {
    if (spMethod === form.spMethod) return
    recalc({ ...form, spMethod })
    track('qd_sizing_sp_method_change', { sp_method: spMethod })
  }

  function loadExample() {
    edited.current = new Set()
    recalc(exampleForm(P))
    setStatus({ text: isRb(P) ? 'Example loaded.' : 'Worked example loaded.', error: false })
    track('qd_sizing_load_example')
  }

  const waiting = pending.length > 0
  const stale = Object.keys(errors).length > 0 || waiting || evalFailed
  const s = result.selected

  // Builds the summary PDF in the browser and downloads it. Refuses while the
  // inputs are invalid, so a PDF never shows a result that no longer matches
  // the form.
  async function downloadSummary() {
    if (pdfBusy) return
    if (stale) {
      setStatus({ text: waiting ? 'Enter the remaining inputs first.' : 'Fix the highlighted inputs first: the summary must match the inputs shown.', error: true })
      return
    }
    setPdfBusy(true)
    setStatus({ text: 'Making your PDF...', error: false })
    try {
      const when = new Date()
      const name = project.trim()
      const [{ buildQdSummaryPdf }, { saveBlob }] = await Promise.all([import('../lib/qdSummaryPdf'), import('../lib/pdfText')])
      const bytes = await buildQdSummaryPdf(summaryModel(result, P, { project: name, when }), { regular: regularFontUrl, bold: boldFontUrl })
      saveBlob(new Blob([bytes], { type: 'application/pdf' }), summaryFilename(result, name, when))
      setStatus({ text: 'Summary PDF downloaded.', error: false })
      track('qd_sizing_download_pdf', { size: result.selected.size })
    } catch {
      setStatus({ text: 'Sorry, the PDF could not be made. Check your connection and try again.', error: true })
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <div className="rounded-3xl border border-slate-100 shadow-sm bg-white overflow-hidden p-4 sm:p-6 md:p-9">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
        <form onSubmit={(e) => e.preventDefault()} noValidate aria-label="Inputs">
          <p className="text-sm mb-5"><TermsButton onOpen={onTerms} /></p>
          <Inputs form={form} errors={errors} onChange={onChange} onSize={onSize} onSpMethod={onSpMethod} />

          <div className="mt-8">
            <label htmlFor={projectId} className={LABEL_CLASS}>Project or reference (optional)</label>
            <input
              id={projectId}
              type="text"
              value={project}
              maxLength={80}
              onChange={(e) => setProject(e.target.value)}
              aria-describedby={`${projectId}-help`}
              className={FIELD_CLASS}
            />
            <p id={`${projectId}-help`} className="text-xs mt-1.5 text-slate-400">Printed on the summary PDF. The PDF is made in your browser; nothing is sent anywhere.</p>
          </div>
          <div className="flex flex-wrap gap-3 mt-4">
            <button
              type="button"
              onClick={downloadSummary}
              disabled={pdfBusy}
              className={`font-bold text-sm px-5 py-2.5 rounded-full text-white bg-[#17638f] hover:bg-[#0f4c6e] disabled:opacity-60 transition motion-reduce:transition-none ${BUTTON_FOCUS}`}
            >
              {pdfBusy ? 'Making PDF...' : 'Download summary PDF'}
            </button>
            <button
              type="button"
              onClick={loadExample}
              className={`font-bold text-sm px-5 py-2.5 rounded-full border-2 border-slate-300 text-slate-600 bg-white hover:border-slate-400 transition motion-reduce:transition-none ${BUTTON_FOCUS}`}
            >
              {P.exampleButton}
            </button>
          </div>
          <p role="status" className={`text-sm font-bold mt-3 min-h-[1.25rem] ${status.error ? 'text-red-600' : ''}`} style={status.error ? undefined : { color: BRAND }}>{status.text}</p>
          <p className="text-xs text-slate-400 leading-relaxed mt-3">
            {P.exampleNote}
          </p>
        </form>

        <div className="min-w-0 space-y-10" aria-live="polite">
          <div className="space-y-4">
            <div className="border border-[#c07c1c]/40 bg-[#fdf6ec] rounded-2xl p-5 text-sm text-slate-700 leading-relaxed">
              <strong style={{ color: EQ }}>For sizing only.</strong> {sizingOnlyText(P)} in your full structural model: re-run it with the selected size and complete the full design (Steps 5 to 9 of the methodology) in your own calculations. <TermsButton onOpen={onTerms} />
            </div>
            {stale && !waiting && (
              <p className="border border-red-200 bg-red-50 text-red-700 rounded-xl px-4 py-2.5 text-sm font-bold">
                {evalFailed
                  ? 'These inputs could not be evaluated. Showing the last valid result - check the values entered.'
                  : 'Showing the last valid result. Fix the highlighted fields to update it.'}
              </p>
            )}
            {waiting ? (
              <Waiting form={form} pending={pending} />
            ) : (
              <>
                <Summary r={result} />
                <Messages messages={result.messages} />
              </>
            )}
          </div>
          {!waiting && (
            <>
              <ModelBasis B={result.basis} input={result.input} />
              <DeviceSection s={s} B={result.basis} />
              <ChecksSection s={s} input={result.input} />
              <ComparisonSection s={s} db4={result.donoBrace} db3={result.donoBraceCat3} input={result.input} />
              <Working s={s} input={result.input} />
            </>
          )}
        </div>
      </div>
      <TermsDialog dialogRef={termsRef} />
    </div>
  )
}
