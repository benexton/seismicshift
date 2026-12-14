import { Fragment, useEffect, useState } from 'react';
import { supabaseLfe, edgeFunctionErrorMessage } from '../../lib/supabaseLfe.js';
import LoginGateLfe from './LoginGateLfe.jsx';
import LfeNavGroup from './LfeNavGroup.jsx';
import AccountMenu from './AccountMenu.jsx';
import InviteUsersPanel from './InviteUsersPanel.jsx';
import { BASEMAP_PRESETS, TSUNAMI_OPTIONS, VERT_DEPLOYMENT_OPTIONS, PHYSICAL_DEPLOYMENT_OPTIONS, withCurrentOption, fmtDate } from '../../lib/constantsLfe.js';
import { geonetIdFromInput, fetchGeonetEvent } from '../../lib/geonetLfe.js';

// Accepts either a bare USGS event id (e.g. "us7000abcd") or a full event
// page URL and returns just the id. Event page URLs almost always carry a
// trailing tab segment (.../eventpage/us6000tgb9/executive, /moment-tensor,
// /shakemap, ...), so the id is whatever follows "eventpage", not simply the
// last path segment - otherwise a pasted URL resolves to the tab name instead
// of the actual id.
function usgsIdFromInput(v) {
  const trimmed = (v || '').trim();
  if (!trimmed) return '';
  const parts = trimmed.split('/').filter(Boolean);
  const epIdx = parts.findIndex((p) => p === 'eventpage');
  if (epIdx !== -1 && parts[epIdx + 1]) return parts[epIdx + 1];
  return parts[parts.length - 1];
}

// Bridges the two previously-disconnected keyword concepts: events.keyword_sets
// (what the admin UI collects/translates at create/edit time) and
// scraper_sources (what ingest_triage_data.py's load_sources() actually
// reads - kind='bluesky' rows, no per-language column of its own). Without
// this, keywords typed in during event creation just sat in keyword_sets
// doing nothing, and the scraper found zero sources for every new event.
// Additive only - never touches/removes existing scraper_sources rows, so it
// won't clobber a row an admin has since disabled or added by hand in the
// "Scraper keywords and feeds" tab.
async function syncKeywordsToScraperSources(eventId, keywordSets) {
  const terms = Object.values(keywordSets || {}).flat().map((t) => (t || '').trim()).filter(Boolean);
  if (!terms.length) return;

  const { data: existing, error: selErr } = await supabaseLfe.from('scraper_sources')
    .select('value').eq('event_id', eventId).eq('kind', 'bluesky');
  if (selErr) throw selErr;
  const known = new Set((existing ?? []).map((r) => r.value.trim().toLowerCase()));

  const toInsert = [];
  for (const term of terms) {
    const key = term.toLowerCase();
    if (known.has(key)) continue;
    known.add(key);
    toInsert.push(term);
  }
  if (!toInsert.length) return;

  const { data: u } = await supabaseLfe.auth.getUser();
  const createdBy = u?.user?.email ?? null;
  // supabase-js does not throw on a failed insert (RLS denial, constraint
  // violation, etc.) - it resolves with { error } - so this must be checked
  // explicitly, or a failure here is completely invisible to both the caller
  // and the console.
  const { error: insErr } = await supabaseLfe.from('scraper_sources').insert(
    toInsert.map((value) => ({ event_id: eventId, kind: 'bluesky', value, created_by: createdBy }))
  );
  if (insErr) throw insErr;
}

function slugify(name) {
  const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  return `${base}-${new Date().getFullYear()}`;
}

// USGS place strings end in either a US state (e.g. "...17km NNE of Ridgecrest,
// CA") or a country/region ("...Catia La Mar, Venezuela") - checked in that
// order, since a handful of country names collide with US state names (e.g.
// "Georgia") and a US quake is far more common in this feed than one in the
// country of the same name.
const US_STATE_NAMES = new Set([
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut',
  'delaware', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa',
  'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan',
  'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada',
  'new hampshire', 'new jersey', 'new mexico', 'new york', 'north carolina',
  'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island',
  'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont',
  'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming',
]);
const US_STATE_ABBR = new Set([
  'al', 'ak', 'az', 'ar', 'ca', 'co', 'ct', 'de', 'fl', 'ga', 'hi', 'id', 'il', 'in',
  'ia', 'ks', 'ky', 'la', 'me', 'md', 'ma', 'mi', 'mn', 'ms', 'mo', 'mt', 'ne', 'nv',
  'nh', 'nj', 'nm', 'ny', 'nc', 'nd', 'oh', 'ok', 'or', 'pa', 'ri', 'sc', 'sd', 'tn',
  'tx', 'ut', 'vt', 'va', 'wa', 'wv', 'wi', 'wy',
]);

// Country name (lowercase) -> ISO code and a sensible language list (local
// language(s) first, English last as the app's own working language - unless
// the country's primary language already is English). Covers the countries
// that actually show up in earthquake feeds regularly; anything not listed
// still gets its name captured, just with no code and English-only default.
const COUNTRY_INFO = {
  'japan': { code: 'JP', languages: ['ja', 'en'] },
  'indonesia': { code: 'ID', languages: ['id', 'en'] },
  'philippines': { code: 'PH', languages: ['en', 'tl'] },
  'mexico': { code: 'MX', languages: ['es', 'en'] },
  'chile': { code: 'CL', languages: ['es', 'en'] },
  'peru': { code: 'PE', languages: ['es', 'en'] },
  'ecuador': { code: 'EC', languages: ['es', 'en'] },
  'colombia': { code: 'CO', languages: ['es', 'en'] },
  'venezuela': { code: 'VE', languages: ['es', 'en'] },
  'guatemala': { code: 'GT', languages: ['es', 'en'] },
  'el salvador': { code: 'SV', languages: ['es', 'en'] },
  'costa rica': { code: 'CR', languages: ['es', 'en'] },
  'panama': { code: 'PA', languages: ['es', 'en'] },
  'argentina': { code: 'AR', languages: ['es', 'en'] },
  'bolivia': { code: 'BO', languages: ['es', 'en'] },
  'dominican republic': { code: 'DO', languages: ['es', 'en'] },
  'haiti': { code: 'HT', languages: ['fr', 'en'] },
  'jamaica': { code: 'JM', languages: ['en'] },
  'puerto rico': { code: 'PR', languages: ['es', 'en'] },
  'turkey': { code: 'TR', languages: ['tr', 'en'] },
  'greece': { code: 'GR', languages: ['el', 'en'] },
  'italy': { code: 'IT', languages: ['it', 'en'] },
  'iran': { code: 'IR', languages: ['fa', 'en'] },
  'afghanistan': { code: 'AF', languages: ['ps', 'fa', 'en'] },
  'pakistan': { code: 'PK', languages: ['ur', 'en'] },
  'india': { code: 'IN', languages: ['hi', 'en'] },
  'nepal': { code: 'NP', languages: ['ne', 'en'] },
  'china': { code: 'CN', languages: ['zh', 'en'] },
  'taiwan': { code: 'TW', languages: ['zh', 'en'] },
  'myanmar': { code: 'MM', languages: ['my', 'en'] },
  'vietnam': { code: 'VN', languages: ['vi', 'en'] },
  'thailand': { code: 'TH', languages: ['th', 'en'] },
  'papua new guinea': { code: 'PG', languages: ['en'] },
  'vanuatu': { code: 'VU', languages: ['en', 'fr'] },
  'solomon islands': { code: 'SB', languages: ['en'] },
  'fiji': { code: 'FJ', languages: ['en'] },
  'fiji islands': { code: 'FJ', languages: ['en'] },
  'tonga': { code: 'TO', languages: ['en', 'to'] },
  'new zealand': { code: 'NZ', languages: ['en'] },
  'australia': { code: 'AU', languages: ['en'] },
  'united states': { code: 'US', languages: ['en'] },
  'canada': { code: 'CA', languages: ['en', 'fr'] },
  'russia': { code: 'RU', languages: ['ru', 'en'] },
  'kazakhstan': { code: 'KZ', languages: ['kk', 'ru', 'en'] },
  'iceland': { code: 'IS', languages: ['is', 'en'] },
  'croatia': { code: 'HR', languages: ['hr', 'en'] },
  'albania': { code: 'AL', languages: ['sq', 'en'] },
  'morocco': { code: 'MA', languages: ['ar', 'fr', 'en'] },
  'algeria': { code: 'DZ', languages: ['ar', 'fr', 'en'] },
  'egypt': { code: 'EG', languages: ['ar', 'en'] },
  'south africa': { code: 'ZA', languages: ['en'] },
  'spain': { code: 'ES', languages: ['es', 'en'] },
  'portugal': { code: 'PT', languages: ['pt', 'en'] },
  'guam': { code: 'GU', languages: ['en'] },
  'american samoa': { code: 'AS', languages: ['en'] },
  'northern mariana islands': { code: 'MP', languages: ['en'] },
  'france': { code: 'FR', languages: ['fr', 'en'] },
};

// USGS "place" (or "title" as a fallback) is typically "{distance} {bearing}
// of {nearest place}, {region}" - the region we want is after the last comma.
// `title` also carries a leading "M {mag} - " that `place` normally doesn't.
function regionFromUsgsText(placeOrTitle) {
  if (!placeOrTitle) return null;
  const cleaned = placeOrTitle.replace(/^M\s*[\d.]+\s*-\s*/i, '');
  const lastComma = cleaned.lastIndexOf(',');
  if (lastComma === -1) return null;
  // Notable/named events sometimes carry a trailing "Earthquake" after the
  // place (e.g. "...Kumamoto, Japan Earthquake"), which would otherwise get
  // swallowed into the country name below.
  return cleaned.slice(lastComma + 1).trim().replace(/\s+earthquake$/i, '').trim() || null;
}

// Returns {country, code, languages} for a parsed region string, checking
// US-state-ness first (see the comment above US_STATE_NAMES).
function countryInfoFromRegion(region) {
  if (!region) return null;
  const key = region.toLowerCase();
  if (US_STATE_NAMES.has(key) || US_STATE_ABBR.has(key)) {
    return { country: 'United States', code: 'US', languages: ['en'] };
  }
  const info = COUNTRY_INFO[key];
  if (info) return { country: region, code: info.code, languages: info.languages };
  return { country: region, code: '', languages: ['en'] };
}

// Shared by both Create event and Edit event - an existing event created
// before location/MMI/tsunami were captured has no other way to backfill
// them short of retyping USGS's own page by hand, so Edit event needs the
// same "Fetch from USGS" capability, not just Create event.
async function fetchUsgsEvent(id) {
  const res = await fetch(`https://earthquake.usgs.gov/earthquakes/feed/v1.0/detail/${id}.geojson`);
  if (!res.ok) throw new Error(`USGS lookup failed (status ${res.status})`);
  const data = await res.json();
  const p = data.properties ?? {};
  const coords = data.geometry?.coordinates ?? [];
  const region = regionFromUsgsText(p.place || p.title);
  const info = countryInfoFromRegion(region);
  return {
    name: p.title || '',
    magnitude: p.mag != null ? String(p.mag) : '',
    depth: coords[2] != null ? String(coords[2]) : '',
    lng: coords[0] != null ? String(coords[0]) : '',
    lat: coords[1] != null ? String(coords[1]) : '',
    eventDatetime: p.time ? new Date(p.time).toISOString().slice(0, 16) : '',
    locationName: p.place || '',
    maxMmi: p.mmi != null ? String(p.mmi) : '',
    // USGS's tsunami flag means "met the automated tsunami-alert
    // threshold", not "a tsunami was confirmed" - phrased as such so it
    // isn't mistaken for a confirmed observation.
    tsunami: p.tsunami != null ? (p.tsunami ? 'Yes (met USGS automated alert threshold)' : 'No') : '',
    country: info?.country || '',
    countryCode: info?.code || '',
    languages: info ? info.languages.join(', ') : '',
  };
}

function CreateEventPanel({ onCreated }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [country, setCountry] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [eventDatetime, setEventDatetime] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [magnitude, setMagnitude] = useState('');
  const [depth, setDepth] = useState('');
  const [locationName, setLocationName] = useState('');
  const [faulting, setFaulting] = useState('');
  const [tensor, setTensor] = useState('');
  const [maxMmi, setMaxMmi] = useState('');
  const [tsunami, setTsunami] = useState('');
  // 'Active' matches the documented real-world default (0034_event_meta_deployment_status.sql) -
  // a virtual deployment is in practice always active for an event with a report being generated
  // at all. Physical deployment has no such default - most events never need one.
  const [vertDeployment, setVertDeployment] = useState('Active');
  const [physicalDeployment, setPhysicalDeployment] = useState('');
  const [languages, setLanguages] = useState('en');
  const [basemapKey, setBasemapKey] = useState('osm');
  const [zoom, setZoom] = useState(10);
  // The admin's own English source list, plus one editable, AI-generated
  // list per non-English language - keyed separately from englishKeywords
  // so "Generate foreign language scraper keywords" has a single clear
  // source to work from, rather than being one more entry in a per-language
  // loop.
  const [englishKeywords, setEnglishKeywords] = useState('');
  const [keywordText, setKeywordText] = useState({});
  // Primary source: USGS everywhere, or GeoNet for NZ events (fresher/more
  // precise for NZ, but its public API is much thinner - see geonetLfe.js).
  // When GeoNet is primary, usgsInput/usgsBusy below double as an optional
  // backfill for whatever GeoNet doesn't provide (moment tensor, ShakeMap
  // hazard figures) rather than the primary fetch.
  const [dataSource, setDataSource] = useState('usgs');
  const [geonetInput, setGeonetInput] = useState('');
  const [geonetBusy, setGeonetBusy] = useState(false);
  const [usgsInput, setUsgsInput] = useState('');
  const [usgsBusy, setUsgsBusy] = useState(false);
  const [translateBusy, setTranslateBusy] = useState(false);
  const [confirmSkipTranslation, setConfirmSkipTranslation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  const langList = languages.split(',').map((l) => l.trim()).filter(Boolean);
  const foreignLangs = langList.filter((l) => l !== 'en');

  // Auto-suggests a slug from the name, but stops the moment the admin types
  // into the slug field directly - the admin has final say, not the name.
  useEffect(() => {
    if (!slugEdited) setSlug(name.trim() ? slugify(name) : '');
  }, [name, slugEdited]);

  function onLanguagesChange(v) {
    setLanguages(v);
    setConfirmSkipTranslation(false);
  }

  async function generateForeignKeywords() {
    setTranslateBusy(true); setStatus(null);
    try {
      const terms = englishKeywords.split(',').map((t) => t.trim()).filter(Boolean);
      const { data, error } = await supabaseLfe.functions.invoke('translate-keywords', {
        body: {
          languages: foreignLangs,
          event_name: name || undefined,
          country: country || undefined,
          terms: terms.length ? terms : undefined,
        },
      });
      if (error) throw new Error(await edgeFunctionErrorMessage(error));
      const sets = data?.keywordSets ?? {};
      setKeywordText((t) => {
        const next = { ...t };
        for (const l of foreignLangs) if (sets[l]) next[l] = sets[l].join(', ');
        return next;
      });
      setConfirmSkipTranslation(false);
      setStatus({ kind: 'ok', msg: 'Generated. Review the lists below before creating the event.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `Generate failed: ${ex.message ?? ex}` });
    } finally {
      setTranslateBusy(false);
    }
  }

  async function fetchUsgs() {
    const id = usgsIdFromInput(usgsInput);
    if (!id) return setStatus({ kind: 'err', msg: 'Paste a USGS event id or event page URL first.' });
    setUsgsBusy(true); setStatus(null);
    try {
      const r = await fetchUsgsEvent(id);
      if (r.name) setName(r.name);
      if (r.magnitude) setMagnitude(r.magnitude);
      if (r.depth) setDepth(r.depth);
      if (r.lng) setLng(r.lng);
      if (r.lat) setLat(r.lat);
      if (r.eventDatetime) setEventDatetime(r.eventDatetime);
      if (r.locationName) setLocationName(r.locationName);
      if (r.maxMmi) setMaxMmi(r.maxMmi);
      if (r.tsunami) setTsunami(r.tsunami);
      if (r.country) { setCountry(r.country); setCountryCode(r.countryCode); onLanguagesChange(r.languages); }

      setStatus({ kind: 'ok', msg: 'Fetched from USGS. Review the fields below before creating the event.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `USGS lookup failed: ${ex.message ?? ex}` });
    } finally {
      setUsgsBusy(false);
    }
  }

  async function fetchGeonet() {
    const id = geonetIdFromInput(geonetInput);
    if (!id) return setStatus({ kind: 'err', msg: 'Paste a GeoNet event id or event page URL first.' });
    setGeonetBusy(true); setStatus(null);
    try {
      const r = await fetchGeonetEvent(id);
      if (r.name) setName(r.name);
      if (r.magnitude) setMagnitude(r.magnitude);
      if (r.depth) setDepth(r.depth);
      if (r.lng) setLng(r.lng);
      if (r.lat) setLat(r.lat);
      if (r.eventDatetime) setEventDatetime(r.eventDatetime);
      if (r.locationName) setLocationName(r.locationName);
      if (r.maxMmi) setMaxMmi(r.maxMmi);
      if (r.country) { setCountry(r.country); setCountryCode(r.countryCode); onLanguagesChange(r.languages); }

      setStatus({ kind: 'ok', msg: 'Fetched from GeoNet. Review the fields below - GeoNet has no moment tensor or ShakeMap-style hazard maps, so those stay blank unless backfilled from USGS below.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `GeoNet lookup failed: ${ex.message ?? ex}` });
    } finally {
      setGeonetBusy(false);
    }
  }

  // Only fills a field that is still empty - never overwrites a value GeoNet
  // (or the admin) already put there. Uses a functional update so it never
  // needs the current value passed in stale.
  function fillIfEmpty(setter, value) {
    if (!value) return;
    setter((cur) => (cur === '' ? value : cur));
  }

  async function backfillFromUsgs() {
    const id = usgsIdFromInput(usgsInput);
    if (!id) return setStatus({ kind: 'err', msg: 'Paste a USGS event id or event page URL first.' });
    setUsgsBusy(true); setStatus(null);
    try {
      const r = await fetchUsgsEvent(id);
      fillIfEmpty(setMagnitude, r.magnitude);
      fillIfEmpty(setDepth, r.depth);
      fillIfEmpty(setLng, r.lng);
      fillIfEmpty(setLat, r.lat);
      fillIfEmpty(setEventDatetime, r.eventDatetime);
      fillIfEmpty(setLocationName, r.locationName);
      fillIfEmpty(setMaxMmi, r.maxMmi);
      fillIfEmpty(setTsunami, r.tsunami);

      setStatus({ kind: 'ok', msg: 'Backfilled any fields GeoNet left blank from USGS. Review before creating the event.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `USGS backfill failed: ${ex.message ?? ex}` });
    } finally {
      setUsgsBusy(false);
    }
  }

  async function createEvent(e) {
    e.preventDefault();
    if (!name.trim()) return setStatus({ kind: 'err', msg: 'Event name is required.' });
    if (!slug.trim()) return setStatus({ kind: 'err', msg: 'Slug is required.' });

    const untranslated = foreignLangs.filter((l) => !(keywordText[l] || '').trim());
    if (untranslated.length && !confirmSkipTranslation) {
      setConfirmSkipTranslation(true);
      return setStatus({ kind: 'err', msg: `No keyword seeds yet for: ${untranslated.join(', ')}. Use "Generate foreign language scraper keywords" above, or click Create event again to continue without them.` });
    }

    setBusy(true); setStatus(null);
    try {
      const keywordSets = { en: englishKeywords.split(',').map((t) => t.trim()).filter(Boolean) };
      for (const l of foreignLangs) {
        keywordSets[l] = (keywordText[l] || '').split(',').map((t) => t.trim()).filter(Boolean);
      }
      const basemap = { [basemapKey]: BASEMAP_PRESETS[basemapKey] };
      const latNum = lat !== '' ? Number(lat) : null;
      const lngNum = lng !== '' ? Number(lng) : null;
      const { data: userData } = await supabaseLfe.auth.getUser();

      const { data: created, error } = await supabaseLfe.from('events').insert({
        slug: slug.trim(),
        name: name.trim(),
        country: country || null,
        country_code: countryCode || null,
        // The field holds UTC (USGS/GeoNet autofill and the edit form both fill it
        // with toISOString). Parse it as UTC: without the 'Z' the browser reads it
        // as local NZ time and every save moves the event 12-13 h earlier.
        event_datetime: eventDatetime ? new Date(`${eventDatetime}Z`).toISOString() : null,
        epicentre_lat: latNum,
        epicentre_lng: lngNum,
        languages: langList.length ? langList : ['en'],
        basemap,
        map_center: { lat: latNum ?? 0, lng: lngNum ?? 0, zoom: Number(zoom) },
        keyword_sets: keywordSets,
        status: 'draft',
        is_public: false,
        created_by: userData?.user?.id ?? null,
        data_source: dataSource,
        geonet_event_id: geonetIdFromInput(geonetInput.trim()) || null,
        // Kept so the report generator can re-query USGS later for
        // ShakeMap/ground-failure hazard figures, without asking the admin
        // to paste the id a second time. Doubles as the optional backfill id
        // when data_source is 'geonet'.
        usgs_event_id: usgsIdFromInput(usgsInput.trim()) || null,
      }).select().single();
      if (error) throw error;

      const metaPatch = {};
      if (magnitude !== '') metaPatch.magnitude = Number(magnitude);
      if (depth !== '') metaPatch.depth = Number(depth);
      if (locationName.trim()) metaPatch.location_name = locationName.trim();
      if (faulting.trim()) metaPatch.faulting = faulting.trim();
      if (tensor.trim()) metaPatch.tensor = tensor.trim();
      if (maxMmi.trim()) metaPatch.max_mmi = maxMmi.trim();
      if (tsunami.trim()) metaPatch.tsunami = tsunami.trim();
      if (vertDeployment.trim()) metaPatch.vert_deployment = vertDeployment.trim();
      if (physicalDeployment.trim()) metaPatch.physical_mission_deployment = physicalDeployment.trim();
      if (Object.keys(metaPatch).length) {
        await supabaseLfe.from('event_meta').update(metaPatch).eq('event_id', created.id);
      }

      let keywordSyncWarning = '';
      try {
        await syncKeywordsToScraperSources(created.id, keywordSets);
      } catch (syncEx) {
        keywordSyncWarning = ` Warning: could not add keywords to the scraper (${syncEx.message ?? syncEx}) - add them manually in the Scraper keywords and feeds tab.`;
      }

      setStatus({ kind: 'ok', msg: `Event "${created.name}" created (slug: ${created.slug}). It starts in draft - flip it to active on the Manage events tab once it's ready.${keywordSyncWarning}` });
      setName(''); setSlug(''); setSlugEdited(false); setCountry(''); setCountryCode(''); setEventDatetime('');
      setLat(''); setLng(''); setMagnitude(''); setDepth(''); setUsgsInput(''); setGeonetInput(''); setDataSource('usgs');
      setLocationName(''); setFaulting(''); setTensor(''); setMaxMmi(''); setTsunami('');
      setVertDeployment('Active'); setPhysicalDeployment('');
      setEnglishKeywords(''); setKeywordText({});
      setConfirmSkipTranslation(false);
      onCreated?.();
    } catch (ex) {
      setStatus({ kind: 'err', msg: `Create failed: ${ex.message ?? ex}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Create event</h2>

      <div className="field">
        <label>Primary data source</label>
        <div className="link-add">
          <label><input type="radio" name="create-data-source" value="usgs" checked={dataSource === 'usgs'} onChange={() => setDataSource('usgs')} /> USGS</label>
          <label><input type="radio" name="create-data-source" value="geonet" checked={dataSource === 'geonet'} onChange={() => setDataSource('geonet')} /> GeoNet (New Zealand)</label>
        </div>
        <span className="muted small">GeoNet is New Zealand's authoritative source - use it for NZ events. Its public feed is thinner than USGS's, so a USGS id can optionally backfill what it's missing.</span>
      </div>

      {dataSource === 'usgs' ? (
        <div className="field">
          <label>USGS event id or event page URL</label>
          <div className="link-add">
            <input type="text" value={usgsInput} onChange={(e) => setUsgsInput(e.target.value)}
              placeholder="e.g. us7000abcd, or a USGS event page URL" />
            <button type="button" className="mini" onClick={fetchUsgs} disabled={usgsBusy}>
              {usgsBusy ? 'Fetching...' : 'Fetch from USGS'}
            </button>
          </div>
          <span className="muted small">Optional. Auto-fills name, epicentre, time, magnitude, depth, location, and maximum MMI below - review before saving.</span>
        </div>
      ) : (
        <>
          <div className="field">
            <label>GeoNet event id or event page URL</label>
            <div className="link-add">
              <input type="text" value={geonetInput} onChange={(e) => setGeonetInput(e.target.value)}
                placeholder="e.g. 2026p576643, or a GeoNet event page URL" />
              <button type="button" className="mini" onClick={fetchGeonet} disabled={geonetBusy}>
                {geonetBusy ? 'Fetching...' : 'Fetch from GeoNet'}
              </button>
            </div>
            <span className="muted small">Auto-fills name, epicentre, time, magnitude, depth, location, and maximum MMI below - review before saving.</span>
          </div>
          <div className="field">
            <label>USGS event id (optional, for backfill)</label>
            <div className="link-add">
              <input type="text" value={usgsInput} onChange={(e) => setUsgsInput(e.target.value)}
                placeholder="e.g. us7000abcd, or a USGS event page URL" />
              <button type="button" className="mini" onClick={backfillFromUsgs} disabled={usgsBusy}>
                {usgsBusy ? 'Backfilling...' : 'Backfill missing fields from USGS'}
              </button>
            </div>
            <span className="muted small">GeoNet has no moment tensor or ShakeMap-style hazard maps - only fills fields still blank above, never overwrites what GeoNet already set.</span>
          </div>
        </>
      )}

      <form onSubmit={createEvent}>
        <div className="report-meta-form">
          <div><label>Name</label><input type="text" value={name} onChange={(e) => setName(e.target.value)} required /></div>
          <div>
            <label>Slug</label>
            <input type="text" value={slug} onChange={(e) => { setSlug(e.target.value); setSlugEdited(true); }}
              placeholder="e.g. catia-la-mar-2026" required />
            <span className="muted small">Used in the event's URL and public snapshot filename. Auto-suggested from the name, but you decide the final value.</span>
          </div>
          <div><label>Country</label><input type="text" value={country} onChange={(e) => setCountry(e.target.value)} /></div>
          <div><label>Country code</label><input type="text" value={countryCode} onChange={(e) => setCountryCode(e.target.value)} placeholder="e.g. NZ" /></div>
          <div><label>Event date/time (UTC)</label><input type="datetime-local" value={eventDatetime} onChange={(e) => setEventDatetime(e.target.value)} /></div>
          <div><label>Epicentre latitude</label><input type="number" step="0.0001" value={lat} onChange={(e) => setLat(e.target.value)} /></div>
          <div><label>Epicentre longitude</label><input type="number" step="0.0001" value={lng} onChange={(e) => setLng(e.target.value)} /></div>
          <div><label>Magnitude (Mw)</label><input type="number" step="0.1" value={magnitude} onChange={(e) => setMagnitude(e.target.value)} /></div>
          <div><label>Depth (km)</label><input type="number" step="0.1" value={depth} onChange={(e) => setDepth(e.target.value)} /></div>
          <div><label>Location (geographical)</label><input type="text" value={locationName} onChange={(e) => setLocationName(e.target.value)} placeholder="e.g. 5km ESE of Catia La Mar, Venezuela" /></div>
          <div><label>Faulting mechanism</label><input type="text" value={faulting} onChange={(e) => setFaulting(e.target.value)} placeholder="not auto-filled - not reliably available from either provider's basic feed" /></div>
          <div><label>Tensor</label><input type="text" value={tensor} onChange={(e) => setTensor(e.target.value)} placeholder="not auto-filled - not reliably available from either provider's basic feed" /></div>
          <div><label>Maximum MMI</label><input type="text" value={maxMmi} onChange={(e) => setMaxMmi(e.target.value)} /></div>
          <div>
            <label>Tsunami alert</label>
            <select value={tsunami} onChange={(e) => setTsunami(e.target.value)}>
              <option value="">-</option>
              {withCurrentOption(TSUNAMI_OPTIONS, tsunami).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div>
            <label>NZERP Virtual Reconnaissance Deployment</label>
            <select value={vertDeployment} onChange={(e) => setVertDeployment(e.target.value)}>
              <option value="">-</option>
              {withCurrentOption(VERT_DEPLOYMENT_OPTIONS, vertDeployment).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div>
            <label>NZERP Physical Reconnaissance Deployment</label>
            <select value={physicalDeployment} onChange={(e) => setPhysicalDeployment(e.target.value)}>
              <option value="">-</option>
              {withCurrentOption(PHYSICAL_DEPLOYMENT_OPTIONS, physicalDeployment).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div><label>Languages (comma-separated codes)</label><input type="text" value={languages} onChange={(e) => onLanguagesChange(e.target.value)} placeholder="en, ja" /></div>
          <div>
            <label>Basemap preset</label>
            <select value={basemapKey} onChange={(e) => setBasemapKey(e.target.value)}>
              {Object.entries(BASEMAP_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <div><label>Default zoom</label><input type="number" value={zoom} onChange={(e) => setZoom(e.target.value)} /></div>
        </div>

        <div className="field">
          <label style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Scraper keywords in English</label>
          <textarea value={englishKeywords} onChange={(e) => setEnglishKeywords(e.target.value)}
            placeholder="earthquake, collapse, damage, liquefaction, landslide, evacuation..." style={{ width: '100%' }} />
        </div>

        {foreignLangs.length > 0 && (
          <div className="field">
            <button type="button" className="btn secondary" onClick={generateForeignKeywords} disabled={translateBusy}>
              {translateBusy ? 'Generating...' : 'Generate foreign language scraper keywords'}
            </button>
            <span className="muted small" style={{ marginLeft: 8 }}>Requires the translate-keywords Edge Function to be deployed.</span>
          </div>
        )}

        {foreignLangs.map((l) => (
          <div className="field" key={l}>
            <label style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Keyword seeds ({l})</label>
            <textarea value={keywordText[l] || ''} onChange={(e) => setKeywordText((k) => ({ ...k, [l]: e.target.value }))}
              style={{ width: '100%' }} />
          </div>
        ))}

        <div className="report-actions">
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Creating...' : 'Create event'}</button>
          {status && <span className={`status-line ${status.kind}`}>{status.msg}</span>}
        </div>
      </form>
    </div>
  );
}

function EventKeywordsEditor({ event, onClose, onSaved }) {
  const languages = event.languages?.length ? event.languages : ['en'];
  const [text, setText] = useState(() => {
    const t = {};
    for (const l of languages) t[l] = (event.keyword_sets?.[l] ?? []).join(', ');
    return t;
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [otherTerms, setOtherTerms] = useState([]);

  // Terms live in scraper_sources (kind='bluesky') as a flat, language-less
  // list - a term added there directly (via "Scraper keywords and feeds")
  // has no obvious language box to show up in here, so without this it's
  // invisible in this editor. Saving here is additive-only and never
  // deletes a scraper_sources row, so nothing here is ever actually lost -
  // but that safety is only reassuring if it's visible, hence surfacing it
  // explicitly rather than leaving an admin to wonder.
  useEffect(() => {
    (async () => {
      const { data } = await supabaseLfe.from('scraper_sources')
        .select('value').eq('event_id', event.id).eq('kind', 'bluesky');
      const known = new Set(languages.flatMap((l) => (event.keyword_sets?.[l] ?? []).map((t) => t.trim().toLowerCase())));
      setOtherTerms((data ?? []).map((r) => r.value).filter((v) => !known.has(v.trim().toLowerCase())));
    })();
  }, [event.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function translate() {
    setBusy(true); setStatus(null);
    try {
      const { data, error } = await supabaseLfe.functions.invoke('translate-keywords', {
        body: { event_id: event.id, languages },
      });
      if (error) throw new Error(await edgeFunctionErrorMessage(error));
      const sets = data?.keywordSets ?? {};
      setText((t) => {
        const next = { ...t };
        for (const l of languages) if (sets[l]) next[l] = sets[l].join(', ');
        return next;
      });
      setStatus({ kind: 'ok', msg: 'Translated. Review before saving.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `Auto-translate failed: ${ex.message ?? ex}` });
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true); setStatus(null);
    const keyword_sets = {};
    for (const l of languages) keyword_sets[l] = text[l].split(',').map((t) => t.trim()).filter(Boolean);
    const { error } = await supabaseLfe.from('events').update({ keyword_sets }).eq('id', event.id);
    if (error) { setBusy(false); return setStatus({ kind: 'err', msg: `Save failed: ${error.message}` }); }
    try {
      await syncKeywordsToScraperSources(event.id, keyword_sets);
    } catch (syncEx) {
      setBusy(false);
      setStatus({ kind: 'err', msg: `Saved, but could not add keywords to the scraper: ${syncEx.message ?? syncEx}` });
      return;
    }
    setBusy(false);
    onSaved?.();
    onClose?.();
  }

  return (
    <tr>
      <td colSpan={7}>
        <div className="card" style={{ margin: 0 }}>
          <div className="report-actions">
            <button type="button" className="mini" onClick={translate} disabled={busy}>
              {busy ? 'Working...' : 'Auto-translate with AI'}
            </button>
            <span className="muted small">Requires the translate-keywords Edge Function to be deployed.</span>
          </div>
          {otherTerms.length > 0 && (
            <p className="muted small">
              Also active in the scraper (added directly via "Scraper keywords and feeds", not shown below - saving here won't remove them): {otherTerms.join(', ')}
            </p>
          )}
          {languages.map((l) => (
            <div className="field" key={l}>
              <label style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Keyword seeds ({l})</label>
              <textarea value={text[l] ?? ''} onChange={(e) => setText((t) => ({ ...t, [l]: e.target.value }))} style={{ width: '100%' }} />
            </div>
          ))}
          <div className="report-actions">
            <button className="btn secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="btn" type="button" onClick={save} disabled={busy}>Save keyword sets</button>
            {status && <span className={`status-line ${status.kind}`}>{status.msg}</span>}
          </div>
        </div>
      </td>
    </tr>
  );
}

function EditEventPanel({ event, onClose, onSaved }) {
  const [name, setName] = useState(event.name || '');
  const [slug, setSlug] = useState(event.slug || '');
  const [country, setCountry] = useState(event.country || '');
  const [countryCode, setCountryCode] = useState(event.country_code || '');
  const [eventDatetime, setEventDatetime] = useState(event.event_datetime ? new Date(event.event_datetime).toISOString().slice(0, 16) : '');
  const [lat, setLat] = useState(event.epicentre_lat ?? '');
  const [lng, setLng] = useState(event.epicentre_lng ?? '');
  const [magnitude, setMagnitude] = useState('');
  const [depth, setDepth] = useState('');
  const [locationName, setLocationName] = useState('');
  const [faulting, setFaulting] = useState('');
  const [tensor, setTensor] = useState('');
  const [maxMmi, setMaxMmi] = useState('');
  const [tsunami, setTsunami] = useState('');
  const [vertDeployment, setVertDeployment] = useState('');
  const [physicalDeployment, setPhysicalDeployment] = useState('');
  const [shakingMapsCapturedAt, setShakingMapsCapturedAt] = useState(null);
  const [shakingMapsBusy, setShakingMapsBusy] = useState(false);
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [languages, setLanguages] = useState((event.languages?.length ? event.languages : ['en']).join(', '));
  const [basemapKey, setBasemapKey] = useState(Object.keys(event.basemap || {})[0] || 'osm');
  const [zoom, setZoom] = useState(event.map_center?.zoom ?? 10);
  const [gsheetId, setGsheetId] = useState(event.gsheet_id || '');
  const [dataSource, setDataSource] = useState(event.data_source || 'usgs');
  const [geonetInput, setGeonetInput] = useState('');
  const [geonetEventId, setGeonetEventId] = useState(event.geonet_event_id || '');
  const [geonetBusy, setGeonetBusy] = useState(false);
  const [usgsInput, setUsgsInput] = useState('');
  const [usgsEventId, setUsgsEventId] = useState(event.usgs_event_id || '');
  const [usgsBusy, setUsgsBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  async function fetchUsgs() {
    const id = usgsIdFromInput(usgsInput);
    if (!id) return setStatus({ kind: 'err', msg: 'Paste a USGS event id or event page URL first.' });
    setUsgsBusy(true); setStatus(null);
    try {
      const r = await fetchUsgsEvent(id);
      if (r.magnitude) setMagnitude(r.magnitude);
      if (r.depth) setDepth(r.depth);
      if (r.lng) setLng(r.lng);
      if (r.lat) setLat(r.lat);
      if (r.eventDatetime) setEventDatetime(r.eventDatetime);
      if (r.locationName) setLocationName(r.locationName);
      if (r.maxMmi) setMaxMmi(r.maxMmi);
      if (r.tsunami) setTsunami(r.tsunami);
      if (r.country) { setCountry(r.country); setCountryCode(r.countryCode); }
      setUsgsEventId(id);

      setStatus({ kind: 'ok', msg: 'Fetched from USGS. Review the fields below, then Save.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `USGS lookup failed: ${ex.message ?? ex}` });
    } finally {
      setUsgsBusy(false);
    }
  }

  async function fetchGeonet() {
    const id = geonetIdFromInput(geonetInput);
    if (!id) return setStatus({ kind: 'err', msg: 'Paste a GeoNet event id or event page URL first.' });
    setGeonetBusy(true); setStatus(null);
    try {
      const r = await fetchGeonetEvent(id);
      if (r.magnitude) setMagnitude(r.magnitude);
      if (r.depth) setDepth(r.depth);
      if (r.lng) setLng(r.lng);
      if (r.lat) setLat(r.lat);
      if (r.eventDatetime) setEventDatetime(r.eventDatetime);
      if (r.locationName) setLocationName(r.locationName);
      if (r.maxMmi) setMaxMmi(r.maxMmi);
      if (r.country) { setCountry(r.country); setCountryCode(r.countryCode); }
      setGeonetEventId(id);

      setStatus({ kind: 'ok', msg: 'Fetched from GeoNet. Review the fields below, then Save - GeoNet has no moment tensor or ShakeMap-style hazard maps, so those stay as-is unless backfilled from USGS below.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `GeoNet lookup failed: ${ex.message ?? ex}` });
    } finally {
      setGeonetBusy(false);
    }
  }

  // Only fills a field that is still empty - never overwrites a value GeoNet
  // (or the admin) already put there.
  function fillIfEmpty(setter, value) {
    if (!value) return;
    setter((cur) => (cur === '' ? value : cur));
  }

  async function backfillFromUsgs() {
    const id = usgsIdFromInput(usgsInput);
    if (!id) return setStatus({ kind: 'err', msg: 'Paste a USGS event id or event page URL first.' });
    setUsgsBusy(true); setStatus(null);
    try {
      const r = await fetchUsgsEvent(id);
      fillIfEmpty(setMagnitude, r.magnitude);
      fillIfEmpty(setDepth, r.depth);
      fillIfEmpty(setLng, r.lng);
      fillIfEmpty(setLat, r.lat);
      fillIfEmpty(setEventDatetime, r.eventDatetime);
      fillIfEmpty(setLocationName, r.locationName);
      fillIfEmpty(setMaxMmi, r.maxMmi);
      fillIfEmpty(setTsunami, r.tsunami);
      setUsgsEventId(id);

      setStatus({ kind: 'ok', msg: 'Backfilled any fields still blank from USGS. Review before saving.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `USGS backfill failed: ${ex.message ?? ex}` });
    } finally {
      setUsgsBusy(false);
    }
  }

  // GeoNet's public API has no PGA/PGV/SA grid-image product the way USGS's
  // ShakeMap does - that data only exists rendered into GeoNet's own
  // interactive map, so getting it as report figures means driving a real
  // browser server-side (see scripts/lfe/capture_geonet_shaking_maps.py).
  // This just dispatches that GitHub Actions job and returns immediately -
  // it takes a few minutes to actually finish.
  async function captureShakingMaps() {
    setShakingMapsBusy(true); setStatus(null);
    try {
      const { data, error } = await supabaseLfe.functions.invoke('dispatch-geonet-shaking-maps', {
        body: { event_id: event.id },
      });
      if (error) throw new Error(await edgeFunctionErrorMessage(error));
      setStatus({ kind: 'ok', msg: data?.dispatched
        ? 'Dispatched - running in GitHub Actions, takes a few minutes. The Report generator will pick up the images once it\'s done.'
        : 'Dispatch request sent, but the response was unexpected - check the GitHub Actions tab.' });
    } catch (ex) {
      setStatus({ kind: 'err', msg: `Capture dispatch failed: ${ex.message ?? ex}` });
    } finally {
      setShakingMapsBusy(false);
    }
  }

  useEffect(() => {
    (async () => {
      const { data } = await supabaseLfe.from('event_meta')
        .select('magnitude, depth, location_name, faulting, tensor, max_mmi, tsunami, vert_deployment, physical_mission_deployment, geonet_shaking_maps')
        .eq('event_id', event.id).maybeSingle();
      if (data) {
        setMagnitude(data.magnitude != null ? String(data.magnitude) : '');
        setDepth(data.depth != null ? String(data.depth) : '');
        setLocationName(data.location_name ?? '');
        setFaulting(data.faulting ?? '');
        setTensor(data.tensor ?? '');
        setMaxMmi(data.max_mmi ?? '');
        setTsunami(data.tsunami ?? '');
        setVertDeployment(data.vert_deployment ?? '');
        setPhysicalDeployment(data.physical_mission_deployment ?? '');
        setShakingMapsCapturedAt(data.geonet_shaking_maps?.captured_at ?? null);
      }
      setMetaLoaded(true);
    })();
  }, [event.id]);

  async function save(e) {
    e.preventDefault();
    if (!name.trim()) return setStatus({ kind: 'err', msg: 'Event name is required.' });
    if (!slug.trim()) return setStatus({ kind: 'err', msg: 'Slug is required.' });
    setBusy(true); setStatus(null);
    try {
      const langList = languages.split(',').map((l) => l.trim()).filter(Boolean);
      const latNum = lat !== '' ? Number(lat) : null;
      const lngNum = lng !== '' ? Number(lng) : null;
      const basemap = { [basemapKey]: BASEMAP_PRESETS[basemapKey] };

      const { error } = await supabaseLfe.from('events').update({
        slug: slug.trim(),
        name: name.trim(),
        country: country || null,
        country_code: countryCode || null,
        // The field holds UTC (USGS/GeoNet autofill and the edit form both fill it
        // with toISOString). Parse it as UTC: without the 'Z' the browser reads it
        // as local NZ time and every save moves the event 12-13 h earlier.
        event_datetime: eventDatetime ? new Date(`${eventDatetime}Z`).toISOString() : null,
        epicentre_lat: latNum,
        epicentre_lng: lngNum,
        languages: langList.length ? langList : ['en'],
        basemap,
        map_center: { lat: latNum ?? 0, lng: lngNum ?? 0, zoom: Number(zoom) },
        gsheet_id: gsheetId.trim() || null,
        data_source: dataSource,
        geonet_event_id: geonetEventId.trim() || null,
        usgs_event_id: usgsEventId.trim() || null,
      }).eq('id', event.id);
      if (error) throw error;

      const { error: metaError } = await supabaseLfe.from('event_meta').update({
        magnitude: magnitude !== '' ? Number(magnitude) : null,
        depth: depth !== '' ? Number(depth) : null,
        location_name: locationName.trim() || null,
        faulting: faulting.trim() || null,
        tensor: tensor.trim() || null,
        max_mmi: maxMmi.trim() || null,
        tsunami: tsunami.trim() || null,
        vert_deployment: vertDeployment.trim() || null,
        physical_mission_deployment: physicalDeployment.trim() || null,
      }).eq('event_id', event.id);
      if (metaError) throw metaError;

      setStatus({ kind: 'ok', msg: 'Saved.' });
      onSaved?.();
    } catch (ex) {
      setStatus({ kind: 'err', msg: `Save failed: ${ex.message ?? ex}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <tr>
      <td colSpan={7}>
        <div className="card" style={{ margin: 0 }}>
          <div className="field">
            <label>Primary data source</label>
            <div className="link-add">
              <label><input type="radio" name={`edit-data-source-${event.id}`} value="usgs" checked={dataSource === 'usgs'} onChange={() => setDataSource('usgs')} /> USGS</label>
              <label><input type="radio" name={`edit-data-source-${event.id}`} value="geonet" checked={dataSource === 'geonet'} onChange={() => setDataSource('geonet')} /> GeoNet (New Zealand)</label>
            </div>
            <span className="muted small">GeoNet is New Zealand's authoritative source - use it for NZ events. Its public feed is thinner than USGS's, so a USGS id can optionally backfill what it's missing.</span>
          </div>

          {dataSource === 'usgs' ? (
            <div className="field">
              <label>USGS event id or event page URL</label>
              <div className="link-add">
                <input type="text" value={usgsInput} onChange={(e) => setUsgsInput(e.target.value)}
                  placeholder="e.g. us7000abcd, or a USGS event page URL" />
                <button type="button" className="mini" onClick={fetchUsgs} disabled={usgsBusy}>
                  {usgsBusy ? 'Fetching...' : 'Fetch from USGS'}
                </button>
              </div>
              <span className="muted small">Optional - backfills epicentre, time, magnitude, depth, location, and maximum MMI below. Review before saving; the event name is not overwritten.</span>
            </div>
          ) : (
            <>
              <div className="field">
                <label>GeoNet event id or event page URL</label>
                <div className="link-add">
                  <input type="text" value={geonetInput} onChange={(e) => setGeonetInput(e.target.value)}
                    placeholder="e.g. 2026p576643, or a GeoNet event page URL" />
                  <button type="button" className="mini" onClick={fetchGeonet} disabled={geonetBusy}>
                    {geonetBusy ? 'Fetching...' : 'Fetch from GeoNet'}
                  </button>
                </div>
                <span className="muted small">Backfills epicentre, time, magnitude, depth, location, and maximum MMI below. Review before saving; the event name is not overwritten.</span>
              </div>
              <div className="field">
                <label>USGS event id (optional, for backfill)</label>
                <div className="link-add">
                  <input type="text" value={usgsInput} onChange={(e) => setUsgsInput(e.target.value)}
                    placeholder="e.g. us7000abcd, or a USGS event page URL" />
                  <button type="button" className="mini" onClick={backfillFromUsgs} disabled={usgsBusy}>
                    {usgsBusy ? 'Backfilling...' : 'Backfill missing fields from USGS'}
                  </button>
                </div>
                <span className="muted small">GeoNet has no moment tensor or ShakeMap-style hazard maps - only fills fields still blank above, never overwrites what GeoNet already set.</span>
              </div>
            </>
          )}

          <form onSubmit={save}>
            <div className="report-meta-form">
              <div><label>Name</label><input type="text" value={name} onChange={(e) => setName(e.target.value)} required /></div>
              <div>
                <label>Slug</label>
                <input type="text" value={slug} onChange={(e) => setSlug(e.target.value)} required />
                <span className="muted small">Used in the event's URL and public snapshot filename. Changing it after the event has live data leaves a stale public snapshot until the next export runs.</span>
              </div>
              <div><label>Country</label><input type="text" value={country} onChange={(e) => setCountry(e.target.value)} /></div>
              <div><label>Country code</label><input type="text" value={countryCode} onChange={(e) => setCountryCode(e.target.value)} placeholder="e.g. NZ" /></div>
              <div><label>Event date/time (UTC)</label><input type="datetime-local" value={eventDatetime} onChange={(e) => setEventDatetime(e.target.value)} /></div>
              <div><label>Epicentre latitude</label><input type="number" step="0.0001" value={lat} onChange={(e) => setLat(e.target.value)} /></div>
              <div><label>Epicentre longitude</label><input type="number" step="0.0001" value={lng} onChange={(e) => setLng(e.target.value)} /></div>
              <div><label>Magnitude (Mw)</label><input type="number" step="0.1" value={magnitude} onChange={(e) => setMagnitude(e.target.value)} disabled={!metaLoaded} /></div>
              <div><label>Depth (km)</label><input type="number" step="0.1" value={depth} onChange={(e) => setDepth(e.target.value)} disabled={!metaLoaded} /></div>
              <div><label>Location (geographical)</label><input type="text" value={locationName} onChange={(e) => setLocationName(e.target.value)} disabled={!metaLoaded} /></div>
              <div><label>Faulting mechanism</label><input type="text" value={faulting} onChange={(e) => setFaulting(e.target.value)} disabled={!metaLoaded} /></div>
              <div><label>Tensor</label><input type="text" value={tensor} onChange={(e) => setTensor(e.target.value)} disabled={!metaLoaded} /></div>
              <div><label>Maximum MMI</label><input type="text" value={maxMmi} onChange={(e) => setMaxMmi(e.target.value)} disabled={!metaLoaded} /></div>
              <div>
                <label>Tsunami alert</label>
                <select value={tsunami} onChange={(e) => setTsunami(e.target.value)} disabled={!metaLoaded}>
                  <option value="">-</option>
                  {withCurrentOption(TSUNAMI_OPTIONS, tsunami).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
              <div>
                <label>NZERP Virtual Reconnaissance Deployment</label>
                <select value={vertDeployment} onChange={(e) => setVertDeployment(e.target.value)} disabled={!metaLoaded}>
                  <option value="">-</option>
                  {withCurrentOption(VERT_DEPLOYMENT_OPTIONS, vertDeployment).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
              <div>
                <label>NZERP Physical Reconnaissance Deployment</label>
                <select value={physicalDeployment} onChange={(e) => setPhysicalDeployment(e.target.value)} disabled={!metaLoaded}>
                  <option value="">-</option>
                  {withCurrentOption(PHYSICAL_DEPLOYMENT_OPTIONS, physicalDeployment).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
              <div><label>Languages (comma-separated codes)</label><input type="text" value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="en, ja" /></div>
              <div>
                <label>Basemap preset</label>
                <select value={basemapKey} onChange={(e) => setBasemapKey(e.target.value)}>
                  {Object.entries(BASEMAP_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </div>
              <div><label>Default zoom</label><input type="number" value={zoom} onChange={(e) => setZoom(e.target.value)} /></div>
            </div>
            <div className="field">
              <label>GeoNet event id</label>
              <input type="text" value={geonetEventId} onChange={(e) => setGeonetEventId(e.target.value)}
                placeholder="e.g. 2026p576643" />
              <span className="muted small">Set by "Fetch from GeoNet" above, or paste one directly.</span>
            </div>
            {geonetEventId.trim() && (
              <div className="field">
                <label>GeoNet shaking maps</label>
                <div className="link-add">
                  <button type="button" className="mini" onClick={captureShakingMaps} disabled={shakingMapsBusy}>
                    {shakingMapsBusy ? 'Dispatching...' : 'Capture GeoNet shaking maps'}
                  </button>
                  {shakingMapsCapturedAt && <span className="muted small">Last captured {fmtDate(shakingMapsCapturedAt)}</span>}
                </div>
                <span className="muted small">
                  Screenshots GeoNet's own Shaking Layers Map (intensity/PGA/PGV/Sa, legend included) via a GitHub
                  Actions job - GeoNet's API has no static hazard-map images the way USGS's ShakeMap does. Takes a
                  few minutes; results show up on the Report generator tab once done. Save this event first if the
                  GeoNet event id above is new.
                </span>
              </div>
            )}
            <div className="field">
              <label>USGS event id</label>
              <input type="text" value={usgsEventId} onChange={(e) => setUsgsEventId(e.target.value)}
                placeholder="e.g. us7000abcd" />
              <span className="muted small">
                Set by "Fetch from USGS" above, or paste one directly. Lets the report generator re-query USGS for
                ShakeMap and ground-failure hazard figures without asking for the id again{dataSource === 'geonet' ? ' - and, for a GeoNet-primary event, backfill fields GeoNet does not provide' : ''}.
              </span>
            </div>
            <div className="field">
              <label>Google Sheet ID</label>
              <input type="text" value={gsheetId} onChange={(e) => setGsheetId(e.target.value)}
                placeholder="e.g. 1AbCDeFgHiJkL... (the id in the sheet's URL)" />
              <span className="muted small">
                Create a blank Google Sheet under your own account, share it with the service account's email
                (Editor access), then paste the sheet's id here. The export can only write to a sheet it's
                been given access to - it cannot create one itself.
              </span>
            </div>
            <div className="report-actions">
              <button className="btn secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button>
              <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
              {status && <span className={`status-line ${status.kind}`}>{status.msg}</span>}
            </div>
          </form>
        </div>
      </td>
    </tr>
  );
}

function ManageEventsPanel({ events, loading, onChanged }) {
  const [busyId, setBusyId] = useState(null);
  const [editingKeywords, setEditingKeywords] = useState(null);
  const [editingDetails, setEditingDetails] = useState(null);
  const [err, setErr] = useState('');

  async function updateEvent(ev, patch) {
    setBusyId(ev.id); setErr('');
    const { error } = await supabaseLfe.from('events').update(patch).eq('id', ev.id);
    setBusyId(null);
    if (error) return setErr(`Could not update "${ev.name}": ${error.message}`);
    onChanged?.();
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Manage events</h2>
      {err && <p className="status-line err">{err}</p>}
      {/* Only the very first load hides the table - a background refresh
          (e.g. onChanged() after a save inside an open Edit/Keywords row)
          must not unmount it, or it tears down that row's own component
          instantly, wiping its just-set status message before it can ever
          be seen. */}
      {loading && events.length === 0 && <p className="muted">Loading...</p>}
      {!loading && events.length === 0 && <p className="muted">No events yet - create one on the other tab.</p>}
      {events.length > 0 && (
        <table className="record-table">
          <thead><tr><th>Name</th><th>Slug</th><th>Source</th><th>Status</th><th>Public</th><th>Sheets backup</th><th></th></tr></thead>
          <tbody>
            {events.map((ev) => (
              <Fragment key={ev.id}>
                <tr>
                  <td>{ev.name}</td>
                  <td>{ev.slug}</td>
                  <td>{ev.data_source === 'geonet' ? 'GeoNet' : 'USGS'}</td>
                  <td>
                    <select value={ev.status} disabled={busyId === ev.id}
                      onChange={(e) => updateEvent(ev, { status: e.target.value })}>
                      <option value="draft">draft</option>
                      <option value="active">active</option>
                      <option value="archived">archived</option>
                    </select>
                  </td>
                  <td>
                    <input type="checkbox" checked={ev.is_public} disabled={busyId === ev.id}
                      onChange={(e) => updateEvent(ev, { is_public: e.target.checked })} />
                  </td>
                  <td>
                    {ev.gsheet_id
                      ? <a href={`https://docs.google.com/spreadsheets/d/${ev.gsheet_id}`} target="_blank" rel="noreferrer">Open sheet</a>
                      : <span className="muted small">Not set - add the sheet ID via Edit</span>}
                  </td>
                  <td>
                    <button className="mini" onClick={() => { setEditingDetails(null); setEditingKeywords(editingKeywords === ev.id ? null : ev.id); }}>
                      Keywords
                    </button>{' '}
                    <button className="mini" onClick={() => { setEditingKeywords(null); setEditingDetails(editingDetails === ev.id ? null : ev.id); }}>
                      Edit
                    </button>
                  </td>
                </tr>
                {editingKeywords === ev.id && (
                  <EventKeywordsEditor event={ev} onClose={() => setEditingKeywords(null)} onSaved={onChanged} />
                )}
                {editingDetails === ev.id && (
                  <EditEventPanel event={ev} onClose={() => setEditingDetails(null)} onSaved={onChanged} />
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const PLATFORM_SCOPE = '__platform__';

function DisplayNameCell({ member, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(member.display_name ?? '');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const { error } = await supabaseLfe.rpc('set_display_name', { p_user_id: member.user_id, p_display_name: draft });
    setBusy(false);
    if (!error) { setEditing(false); onSaved?.(); }
  }

  if (editing) {
    return (
      <span className="link-add">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Jane Smith (NZSEE)"
          style={{ width: 160 }} autoFocus />
        <button className="mini" onClick={save} disabled={busy}>Save</button>
      </span>
    );
  }
  return (
    <span className="link-add">
      {member.display_name || <span className="muted small">(not set)</span>}
      <button className="mini" onClick={() => { setDraft(member.display_name ?? ''); setEditing(true); }}>Edit</button>
    </span>
  );
}

function ProvisionUsersPanel({ events }) {
  const [scope, setScope] = useState('');
  const [members, setMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('triager');
  const [foundId, setFoundId] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [bulkEmails, setBulkEmails] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);

  const isPlatform = scope === PLATFORM_SCOPE;

  async function loadMembers(id) {
    if (!id) return setMembers([]);
    setLoadingMembers(true);
    const { data, error } = id === PLATFORM_SCOPE
      ? await supabaseLfe.rpc('list_platform_admins')
      : await supabaseLfe.rpc('list_event_members', { p_event_id: id });
    setLoadingMembers(false);
    if (error) return setErr(error.message);
    setMembers(data ?? []);
  }

  useEffect(() => { loadMembers(scope); }, [scope]); // eslint-disable-line react-hooks/exhaustive-deps

  async function lookup() {
    setErr(''); setFoundId(null);
    const v = email.trim();
    if (!v) return;
    const { data, error } = await supabaseLfe.rpc('lookup_user_by_email', { p_email: v });
    if (error) return setErr(error.message);
    if (!data) return setErr('No user found with that email. Create their account in the Supabase dashboard first.');
    setFoundId(data);
  }

  async function addMember() {
    if (!scope || !foundId) return;
    setBusy(true); setErr('');
    const { error } = isPlatform
      ? await supabaseLfe.rpc('grant_platform_admin', { p_user_id: foundId })
      : await supabaseLfe.from('event_members').upsert({ event_id: scope, user_id: foundId, role }, { onConflict: 'event_id,user_id' });
    setBusy(false);
    if (error) return setErr(error.message);
    setEmail(''); setFoundId(null);
    loadMembers(scope);
  }

  async function bulkAdd() {
    if (!scope || isPlatform) return;
    const list = [...new Set(bulkEmails.split(',').map((e) => e.trim()).filter(Boolean))];
    if (!list.length) return;
    setBulkBusy(true); setBulkResult(null); setErr('');
    const existingIds = new Set(members.map((m) => m.user_id));
    const added = []; const notFound = []; const alreadyMember = []; const failed = [];
    for (const emailAddr of list) {
      const { data: uid, error: lookupErr } = await supabaseLfe.rpc('lookup_user_by_email', { p_email: emailAddr });
      if (lookupErr) { failed.push(emailAddr); continue; }
      if (!uid) { notFound.push(emailAddr); continue; }
      if (existingIds.has(uid)) { alreadyMember.push(emailAddr); continue; }
      // Insert, not upsert: existingIds already excludes current members, so
      // there's no legitimate conflict left to resolve - an insert-only call
      // guarantees this can never silently downgrade an existing admin's role.
      const { error: insertErr } = await supabaseLfe.from('event_members')
        .insert({ event_id: scope, user_id: uid, role: 'triager' });
      if (insertErr) failed.push(emailAddr); else added.push(emailAddr);
    }
    setBulkBusy(false);
    setBulkResult({ added, notFound, alreadyMember, failed });
    setBulkEmails('');
    loadMembers(scope);
  }

  async function changeRole(userId, newRole) {
    setBusy(true); setErr('');
    const { error } = await supabaseLfe.from('event_members').update({ role: newRole }).eq('event_id', scope).eq('user_id', userId);
    setBusy(false);
    if (error) return setErr(error.message);
    loadMembers(scope);
  }

  async function removeMember(userId) {
    setBusy(true); setErr('');
    const { error } = isPlatform
      ? await supabaseLfe.rpc('revoke_platform_admin', { p_user_id: userId })
      : await supabaseLfe.from('event_members').delete().eq('event_id', scope).eq('user_id', userId);
    setBusy(false);
    if (error) return setErr(error.message);
    loadMembers(scope);
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Provision users</h2>
      <div className="field">
        <label>Event</label>
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">Select an event...</option>
          <option value={PLATFORM_SCOPE}>— Platform admins (all events, global) —</option>
          {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name} ({ev.slug})</option>)}
        </select>
        {isPlatform && (
          <span className="muted small">
            Platform admins can create events and provision users on any event. This does not by itself grant
            access to any event's triage data - they still need their own membership on a given event to see its records.
          </span>
        )}
      </div>

      {scope && (
        <>
          <div className="field">
            <label>Add by email</label>
            <div className="link-add">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="volunteer@example.com" />
              <button type="button" className="mini" onClick={lookup}>Look up</button>
            </div>
          </div>
          {foundId && (
            <div className="field">
              {!isPlatform && (
                <>
                  <label>Role</label>
                  <div className="link-add">
                    <select value={role} onChange={(e) => setRole(e.target.value)}>
                      <option value="admin">Admin</option>
                      <option value="triager">Triager</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button className="btn" type="button" onClick={addMember} disabled={busy}>Add to event</button>
                  </div>
                </>
              )}
              {isPlatform && (
                <button className="btn" type="button" onClick={addMember} disabled={busy}>Grant platform admin</button>
              )}
            </div>
          )}

          {!isPlatform && (
            <div className="field">
              <label>Bulk add as triagers (comma-separated emails)</label>
              <div className="link-add">
                <input type="text" value={bulkEmails} onChange={(e) => setBulkEmails(e.target.value)}
                  placeholder="a@example.com, b@example.com, c@example.com" style={{ flex: 1 }} />
                <button type="button" className="mini" onClick={bulkAdd} disabled={bulkBusy || !bulkEmails.trim()}>
                  {bulkBusy ? 'Adding...' : 'Bulk add as triagers'}
                </button>
              </div>
              <span className="muted small">Everyone found is added with the Triager role. Existing members keep whatever role they already have.</span>
              {bulkResult && (
                <p className="status-line small" style={{ marginTop: 6 }}>
                  {bulkResult.added.length > 0 && <>Added as triager: {bulkResult.added.join(', ')}. </>}
                  {bulkResult.alreadyMember.length > 0 && <>Already a member, role unchanged: {bulkResult.alreadyMember.join(', ')}. </>}
                  {bulkResult.notFound.length > 0 && <>No account found (create in Supabase dashboard first): {bulkResult.notFound.join(', ')}. </>}
                  {bulkResult.failed.length > 0 && <>Failed: {bulkResult.failed.join(', ')}.</>}
                </p>
              )}
            </div>
          )}
          {err && <p className="status-line err">{err}</p>}

          <h3 style={{ fontSize: 14 }}>{isPlatform ? 'Current platform admins' : 'Current members'}</h3>
          {loadingMembers ? <p className="muted">Loading...</p> : (
            <table className="record-table">
              <thead><tr><th>Email</th><th>Display name</th>{!isPlatform && <th>Role</th>}<th></th></tr></thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.user_id}>
                    <td>{m.email ?? m.user_id}</td>
                    <td><DisplayNameCell member={m} onSaved={() => loadMembers(scope)} /></td>
                    {!isPlatform && (
                      <td>
                        <select value={m.role} disabled={busy} onChange={(e) => changeRole(m.user_id, e.target.value)}>
                          <option value="admin">Admin</option>
                          <option value="triager">Triager</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      </td>
                    )}
                    <td><button className="mini danger" onClick={() => removeMember(m.user_id)} disabled={busy}>Remove</button></td>
                  </tr>
                ))}
                {members.length === 0 && <tr><td colSpan={isPlatform ? 3 : 4} className="muted">No {isPlatform ? 'platform admins' : 'members'} yet.</td></tr>}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

function AdminWorkspace({ reviewer, signOut, updateName }) {
  const [isAdmin, setIsAdmin] = useState(null);
  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [tab, setTab] = useState('create');

  async function checkAdmin() {
    const { data: userData } = await supabaseLfe.auth.getUser();
    const uid = userData?.user?.id;
    if (!uid) return setIsAdmin(false);
    const [pa, em] = await Promise.all([
      supabaseLfe.from('platform_admins').select('user_id').eq('user_id', uid).maybeSingle(),
      supabaseLfe.from('event_members').select('event_id').eq('user_id', uid).eq('role', 'admin').limit(1),
    ]);
    setIsAdmin(!!pa.data || (em.data && em.data.length > 0));
  }

  async function loadEvents() {
    setLoadingEvents(true);
    const { data, error } = await supabaseLfe.from('events').select('*')
      .order('event_datetime', { ascending: false, nullsFirst: false });
    setLoadingEvents(false);
    if (!error) setEvents(data ?? []);
  }

  useEffect(() => { checkAdmin(); loadEvents(); }, []);

  if (isAdmin === null) return <div className="container">Checking access...</div>;

  if (!isAdmin) {
    return (
      <div className="container">
        <p className="err">You do not have ERP admin access. Contact an existing admin if you believe you need it.</p>
        <p><a href="/erp/">Back to your events</a></p>
      </div>
    );
  }

  return (
    <div className="triage-shell">
      <div className="tabs">
        <LfeNavGroup />
        <span style={{ fontWeight: 600, alignSelf: 'center', marginRight: 6, color: '#cdd6e4' }}>ERP Admin</span>
        <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>Create event</button>
        <button className={tab === 'manage' ? 'active' : ''} onClick={() => setTab('manage')}>Manage events</button>
        <button className={tab === 'provision' ? 'active' : ''} onClick={() => setTab('provision')}>Provision users</button>
        <button className={tab === 'invite' ? 'active' : ''} onClick={() => setTab('invite')}>Add new users</button>
        <span className="tab-spacer" />
        <AccountMenu reviewer={reviewer} signOut={signOut} updateName={updateName} />
      </div>
      <div className="tab-body">
        <div className="panel-scroll">
          {tab === 'create' && <CreateEventPanel onCreated={loadEvents} />}
          {tab === 'manage' && <ManageEventsPanel events={events} loading={loadingEvents} onChanged={loadEvents} />}
          {tab === 'provision' && <ProvisionUsersPanel events={events} />}
          {tab === 'invite' && <InviteUsersPanel />}
        </div>
      </div>
    </div>
  );
}

export default function AdminAppLfe() {
  return (
    <LoginGateLfe>
      {({ reviewer, signOut, updateName }) => <AdminWorkspace reviewer={reviewer} signOut={signOut} updateName={updateName} />}
    </LoginGateLfe>
  );
}
