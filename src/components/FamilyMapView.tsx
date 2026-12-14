import { useMemo, useState } from 'react';
import { ArrowRight, Compass, Globe2, MapPin, Navigation } from 'lucide-react';
import { fullName } from '../shared/kinship.ts';
import type { FamilyTree, PersonNode } from '../shared/types.ts';

interface FamilyMapViewProps {
  tree: FamilyTree;
  onSelectPerson: (personId: string) => void;
}

interface GeoPoint {
  lat: number;
  lng: number;
  label: string;
}

const KNOWN_CITIES: Record<string, GeoPoint> = {
  luanda: { lat: -8.838, lng: 13.234, label: 'Luanda, Angola' },
  huambo: { lat: -12.776, lng: 15.739, label: 'Huambo, Angola' },
  benguela: { lat: -12.576, lng: 13.405, label: 'Benguela, Angola' },
  lobito: { lat: -12.364, lng: 13.536, label: 'Lobito, Angola' },
  lubango: { lat: -14.917, lng: 13.492, label: 'Lubango, Angola' },
  cabinda: { lat: -5.55, lng: 12.2, label: 'Cabinda, Angola' },
  malanje: { lat: -9.54, lng: 16.341, label: 'Malanje, Angola' },
  namibe: { lat: -15.196, lng: 12.152, label: 'Moçâmedes (Namibe), Angola' },
  uige: { lat: -7.608, lng: 15.061, label: 'Uíge, Angola' },
  soyo: { lat: -6.134, lng: 12.368, label: 'Soyo, Angola' },
  kuito: { lat: -12.383, lng: 16.933, label: 'Kuito, Angola' },
  lisboa: { lat: 38.722, lng: -9.139, label: 'Lisboa, Portugal' },
  porto: { lat: 41.157, lng: -8.629, label: 'Porto, Portugal' },
  coimbra: { lat: 40.203, lng: -8.41, label: 'Coimbra, Portugal' },
  faro: { lat: 37.019, lng: -7.93, label: 'Faro, Portugal' },
  madrid: { lat: 40.416, lng: -3.703, label: 'Madrid, Espanha' },
  paris: { lat: 48.856, lng: 2.352, label: 'Paris, França' },
  londres: { lat: 51.507, lng: -0.127, label: 'Londres, Reino Unido' },
  london: { lat: 51.507, lng: -0.127, label: 'Londres, Reino Unido' },
  'sao paulo': { lat: -23.55, lng: -46.633, label: 'São Paulo, Brasil' },
  'rio de janeiro': { lat: -22.906, lng: -43.172, label: 'Rio de Janeiro, Brasil' },
  brasilia: { lat: -15.797, lng: -47.891, label: 'Brasília, Brasil' },
  maputo: { lat: -25.969, lng: 32.573, label: 'Maputo, Moçambique' },
  praia: { lat: 14.933, lng: -23.513, label: 'Praia, Cabo Verde' },
  johannesburg: { lat: -26.204, lng: 28.047, label: 'Joanesburgo, África do Sul' },
  windhoek: { lat: -22.56, lng: 17.065, label: 'Windhoek, Namíbia' },
  kinshasa: { lat: -4.441, lng: 15.266, label: 'Kinshasa, RD Congo' },
  'nova iorque': { lat: 40.712, lng: -74.006, label: 'Nova Iorque, EUA' },
  'new york': { lat: 40.712, lng: -74.006, label: 'Nova Iorque, EUA' },
};

function resolveCityCoords(city: string, country: string): GeoPoint | null {
  const normCity = city
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (normCity && KNOWN_CITIES[normCity]) {
    return KNOWN_CITIES[normCity];
  }
  const normCountry = country
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (normCountry === 'angola') return KNOWN_CITIES.luanda;
  if (normCountry === 'portugal') return KNOWN_CITIES.lisboa;
  if (normCountry === 'brasil' || normCountry === 'brazil') return KNOWN_CITIES['sao paulo'];
  if (normCountry === 'espanha' || normCountry === 'spain') return KNOWN_CITIES.madrid;
  if (normCountry === 'franca' || normCountry === 'france') return KNOWN_CITIES.paris;
  if (!normCity) return null;
  // Deterministic fallback hash inside Atlantic/Lusophone region
  let hash = 0;
  for (let i = 0; i < normCity.length; i++) {
    hash = (hash * 31 + normCity.charCodeAt(i)) % 1000;
  }
  return {
    lat: -18 + (hash % 55),
    lng: -20 + (hash % 40),
    label: [city, country].filter(Boolean).join(', '),
  };
}

export function FamilyMapView({ tree, onSelectPerson }: FamilyMapViewProps) {
  const [region, setRegion] = useState<'angola' | 'world'>('angola');
  const [selectedCityKey, setSelectedCityKey] = useState<string | null>(null);

  const { cityClusters, migrationRoutes, originLabel } = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        city: string;
        country: string;
        coords: GeoPoint;
        persons: PersonNode[];
      }
    >();

    for (const p of tree.persons) {
      if (!p.city.trim() && !p.country.trim()) continue;
      const coords = resolveCityCoords(p.city, p.country);
      if (!coords) continue;
      const key = (p.city.trim() || p.country.trim()).toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          city: p.city.trim() || p.country.trim(),
          country: p.country.trim(),
          coords,
          persons: [],
        });
      }
      map.get(key)!.persons.push(p);
    }

    // Build parent -> child migration arrows where city changed
    const routes: Array<{
      id: string;
      fromCity: string;
      toCity: string;
      from: GeoPoint;
      to: GeoPoint;
      personName: string;
    }> = [];
    const seenRoutes = new Set<string>();
    const personMap = new Map(tree.persons.map((p) => [p.id, p]));

    for (const rel of tree.relations) {
      if (rel.kind !== 'parent_of') continue;
      const parent = personMap.get(rel.sourceId);
      const child = personMap.get(rel.targetId);
      if (!parent || !child) continue;
      const pCity = parent.city.trim().toLowerCase();
      const cCity = child.city.trim().toLowerCase();
      if (!pCity || !cCity || pCity === cCity) continue;
      const fromCoords = resolveCityCoords(parent.city, parent.country);
      const toCoords = resolveCityCoords(child.city, child.country);
      if (!fromCoords || !toCoords) continue;
      const routeKey = `${pCity}->${cCity}`;
      if (seenRoutes.has(routeKey)) continue;
      seenRoutes.add(routeKey);
      routes.push({
        id: routeKey,
        fromCity: parent.city,
        toCity: child.city,
        from: fromCoords,
        to: toCoords,
        personName: fullName(child),
      });
    }

    const rootP = tree.persons.find((p) => p.id === tree.rootPersonId) ?? tree.persons[0];
    const origin = rootP ? [rootP.city, rootP.country].filter(Boolean).join(', ') : '';

    return {
      cityClusters: Array.from(map.values()),
      migrationRoutes: routes,
      originLabel: origin || 'Não especificada',
    };
  }, [tree]);

  // Project lat/lng into SVG coordinates (width 800 x height 500)
  const project = (pt: GeoPoint): { x: number; y: number } => {
    if (region === 'angola') {
      // Angola bounding box roughly: lat -4.2 to -18.2, lng 11.4 to 24.5
      const x = ((pt.lng - 10.5) / (25.0 - 10.5)) * 700 + 50;
      const y = ((-4.0 - pt.lat) / (-4.0 - -18.5)) * 420 + 40;
      return { x, y };
    }
    // World bounding box (Atlântico / Lusofonia focus)
    const x = ((pt.lng + 85) / 140) * 740 + 30;
    const y = ((62 - pt.lat) / 100) * 440 + 30;
    return { x, y };
  };

  const visibleClusters = cityClusters.filter((c) => {
    if (region === 'world') return true;
    return (
      c.country.toLowerCase().includes('angola') ||
      (c.coords.lat <= -4 && c.coords.lat >= -19 && c.coords.lng >= 11 && c.coords.lng <= 25)
    );
  });

  const visibleRoutes = migrationRoutes.filter((r) => {
    if (region === 'world') return true;
    const inAngola = (pt: GeoPoint) =>
      pt.lat <= -4 && pt.lat >= -19 && pt.lng >= 11 && pt.lng <= 25;
    return inAngola(r.from) && inAngola(r.to);
  });

  const activeCluster =
    cityClusters.find((c) => c.key === selectedCityKey) ?? cityClusters[0] ?? null;

  return (
    <div className="h-full w-full overflow-y-auto bg-slate-50 px-4 py-6 pb-24 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900">
              Mapa Familiar & Rotas de Migração
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Origem registada: <span className="font-semibold text-slate-900">{originLabel}</span>
              {' · '}
              {cityClusters.length} localidades e {migrationRoutes.length} trajetos geracionais
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 self-start">
            <button
              type="button"
              onClick={() => setRegion('angola')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                region === 'angola'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              Angola
            </button>
            <button
              type="button"
              onClick={() => setRegion('world')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                region === 'world'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              Diáspora Global
            </button>
          </div>
        </div>

        {/* Main Map + Locations Split */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="relative bg-slate-900 text-white">
              <svg
                viewBox="0 0 800 500"
                className="w-full h-[320px] sm:h-[440px] select-none"
                role="img"
                aria-label="Mapa de origens e migrações familiares"
              >
                <defs>
                  <pattern
                    id="mapGrid"
                    width="40"
                    height="40"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 40 0 L 0 0 0 40"
                      fill="none"
                      stroke="rgba(148,163,184,0.12)"
                      strokeWidth="1"
                    />
                  </pattern>
                  <marker
                    id="routeArrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
                  </marker>
                </defs>

                <rect width="800" height="500" fill="#0f172a" />
                <rect width="800" height="500" fill="url(#mapGrid)" />

                {/* Stylized Geographic Silhouettes */}
                {region === 'angola' ? (
                  <g>
                    {/* Stylized Angola outline */}
                    <path
                      d="M 135 55 L 180 42 L 195 75 L 160 95 L 135 80 Z M 155 105 L 340 105 L 485 110 L 520 190 L 660 220 L 645 315 L 555 345 L 525 445 L 220 440 L 145 425 L 155 320 L 195 250 L 170 170 Z"
                      fill="#1e293b"
                      stroke="#334155"
                      strokeWidth="2"
                    />
                    <text
                      x="70"
                      y="290"
                      fill="rgba(148,163,184,0.35)"
                      fontSize="12"
                      letterSpacing="3"
                    >
                      OCEANO ATLÂNTICO
                    </text>
                  </g>
                ) : (
                  <g fill="#1e293b" stroke="#334155" strokeWidth="1.5">
                    {/* Americas */}
                    <path d="M 55 85 L 190 95 L 210 175 L 160 215 L 195 290 L 175 420 L 125 435 L 110 315 L 65 205 Z" />
                    {/* Europe */}
                    <path d="M 355 55 L 520 55 L 535 145 L 375 160 L 345 120 Z" />
                    {/* Africa */}
                    <path d="M 350 185 L 515 185 L 560 275 L 495 435 L 415 430 L 395 315 L 335 255 Z" />
                  </g>
                )}

                {/* Migration Paths */}
                {visibleRoutes.map((route) => {
                  const p1 = project(route.from);
                  const p2 = project(route.to);
                  const cx = (p1.x + p2.x) / 2;
                  const cy = (p1.y + p2.y) / 2 - 42;
                  return (
                    <g key={route.id}>
                      <path
                        d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="2.2"
                        strokeDasharray="6 4"
                        markerEnd="url(#routeArrow)"
                      />
                    </g>
                  );
                })}

                {/* City Pins */}
                {visibleClusters.map((cluster) => {
                  const { x, y } = project(cluster.coords);
                  const isActive = activeCluster?.key === cluster.key;
                  const isRootCity = cluster.persons.some(
                    (p) => p.id === tree.rootPersonId
                  );
                  return (
                    <g
                      key={cluster.key}
                      transform={`translate(${x}, ${y})`}
                      onClick={() => setSelectedCityKey(cluster.key)}
                      className="cursor-pointer"
                    >
                      <circle
                        r={isActive ? 18 : 13}
                        fill={isRootCity ? 'rgba(20,184,166,0.22)' : 'rgba(245,158,11,0.18)'}
                      />
                      <circle
                        r={isActive ? 8 : 6}
                        fill={isRootCity ? '#14b8a6' : '#f59e0b'}
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                      <text
                        y={-13}
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize="12"
                        fontWeight="600"
                      >
                        {cluster.city} ({cluster.persons.length})
                      </text>
                    </g>
                  );
                })}
              </svg>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/70 px-4 py-2.5 text-[11px] text-slate-300">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-teal-400" />
                  Local de origem / raiz
                  <span className="ml-3 h-2.5 w-2.5 rounded-full bg-amber-500" />
                  Ramos e migrações
                </span>
                <span>Clica numa localidade para ver os familiares</span>
              </div>
            </div>

            {/* Migration Chains Summary */}
            {migrationRoutes.length > 0 && (
              <div className="border-t border-slate-200 p-4 bg-white">
                <p className="text-xs font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
                  <Navigation className="h-3.5 w-3.5 text-amber-600" />
                  Rotas Familiares Identificadas
                </p>
                <div className="flex flex-wrap gap-2">
                  {migrationRoutes.map((route) => (
                    <span
                      key={route.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                    >
                      <span className="font-medium">{route.fromCity}</span>
                      <ArrowRight className="h-3 w-3 text-amber-600" />
                      <span className="font-semibold text-slate-900">{route.toCity}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Locations & Residents */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col max-h-[560px]">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-teal-700" />
              Locais da Família ({cityClusters.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Seleciona uma cidade para abrir os perfis associados.
            </p>

            <div className="mt-4 flex flex-wrap gap-1.5">
              {cityClusters.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setSelectedCityKey(c.key)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    activeCluster?.key === c.key
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {c.city} ({c.persons.length})
                </button>
              ))}
            </div>

            {activeCluster ? (
              <div className="mt-4 flex-1 overflow-y-auto divide-y divide-slate-100 border-t border-slate-100 pt-2">
                {activeCluster.persons.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPerson(p.id)}
                    className="flex w-full items-center justify-between py-2.5 text-left hover:bg-slate-50 px-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {fullName(p)}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {p.occupation || 'Familiar'}
                        {p.birthDate ? ` · ${p.birthDate.slice(0, 4)}` : ''}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-teal-700 shrink-0 ml-2">
                      Ver →
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="mt-8 text-center text-xs text-slate-500">
                Adiciona cidades/países nos perfis dos familiares para ver no mapa.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
