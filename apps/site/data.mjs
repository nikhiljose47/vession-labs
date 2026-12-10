// Evidence visuals for one scene: chart, timeline or map. Rows are typed or pasted by the author, one per line,
// and are untrusted. Nothing is added, interpolated or inferred: bad rows are reported, never repaired.
export const DATA_KINDS = Object.freeze({
  line: { label: 'Line chart', hint: 'One per line: label, number. Example: 2024, 1450935791', min: 2, max: 12 },
  bar: { label: 'Bar chart', hint: 'One per line: label, number (0 or more).', min: 1, max: 8 },
  timeline: { label: 'Timeline', hint: 'One per line, in order: date, event.', min: 2, max: 6 },
  map: { label: 'World map with places', hint: 'One per line: place, latitude, longitude. Example: New Delhi, 28.61, 77.21', min: 1, max: 6 },
});

/** World Bank, World Development Indicators, SP.POP.TOTL (India), CC BY 4.0. Annual estimates, not census counts. */
export const SAMPLE_POPULATION = Object.freeze({
  kind: 'line', title: 'India: total population (annual estimates)', unit: 'persons', route: false,
  source: 'World Bank, World Development Indicators, SP.POP.TOTL, accessed 10 Dec 2026, CC BY 4.0; chart by Vession',
  text: '2014, 1312277191\n2015, 1328024498\n2016, 1343944296\n2017, 1359657400\n2018, 1374659064\n2019, 1389030312\n2020, 1402617695\n2021, 1414203896\n2022, 1425423212\n2023, 1438069596\n2024, 1450935791',
});

const NUMBER = /^-?\d+(\.\d+)?$/;

export function parseData(data) {
  const rule = DATA_KINDS[data?.kind];
  if (!rule) return { rows: [], errors: [] };
  const errors = [];
  const rows = [];
  const lines = String(data.text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, i) => {
    const cells = line.split(',').map((c) => c.trim());
    const bad = (why) => errors.push(`Row ${i + 1}: ${why}`);
    if (data.kind === 'map') {
      const [label, lat, lon] = cells;
      if (cells.length !== 3 || !label || !NUMBER.test(lat) || !NUMBER.test(lon)) bad('write place, latitude, longitude.');
      else if (Math.abs(Number(lat)) > 80 || Math.abs(Number(lon)) > 180) bad('latitude must be -80 to 80 and longitude -180 to 180.');
      else rows.push({ label: label.slice(0, 30), lat: Number(lat), lon: Number(lon) });
    } else if (data.kind === 'timeline') {
      const [label, ...rest] = cells;
      if (!label || !rest.join(', ')) bad('write date, event.');
      else rows.push({ label: label.slice(0, 16), text: rest.join(', ').slice(0, 60) });
    } else {
      const [label, value] = cells;
      if (cells.length !== 2 || !label || !NUMBER.test(value ?? '')) bad('write label, number (digits only, no commas inside the number).');
      else if (data.kind === 'bar' && Number(value) < 0) bad('bars start at zero, so values cannot be negative.');
      else rows.push({ label: label.slice(0, 12), value: Number(value) });
    }
  });
  if (lines.length < rule.min) errors.push(`Add at least ${rule.min} row(s).`);
  if (lines.length > rule.max) errors.push(`Use at most ${rule.max} rows.`);
  if (!String(data.source ?? '').trim()) errors.push('Say where this comes from (source and date).');
  return { rows: rows.slice(0, rule.max), errors };
}

export function formatValue(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)} bn`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)} mn`;
  return String(Math.round(v * 100) / 100);
}
