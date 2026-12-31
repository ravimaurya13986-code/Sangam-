import React from 'react';
import { CITY_LANDMARKS, WATER_EDGE_Z } from '../../shared/protocol';
import type { EngineSnapshot } from '../game/worldController';

interface Props {
  snapshot: EngineSnapshot;
  onSelectLandmark?: (id: string) => void;
}

export const CityMinimap: React.FC<Props> = ({ snapshot, onSelectLandmark }) => {
  const size = 148;
  const worldSpan = 160; // -80 to +80
  const mapCoord = (v: number) => ((v + worldSpan / 2) / worldSpan) * size;
  const headingDeg = (-snapshot.rotY * 180) / Math.PI;

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-white/15 bg-slate-950/85 shadow-xl"
      style={{ width: size, height: size }}
      aria-label="City minimap"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        {/* Terrain base */}
        <rect x={0} y={0} width={size} height={size} fill="#1e293b" />
        {/* Lake south */}
        <rect x={0} y={mapCoord(WATER_EDGE_Z)} width={size} height={size} fill="#0c4a6e" />
        {/* Park central circle */}
        <circle cx={mapCoord(0)} cy={mapCoord(0)} r={11} fill="#166534" />
        {/* Roads */}
        <rect x={mapCoord(-64)} y={mapCoord(-53)} width={120} height={10} fill="#475569" />
        <rect x={mapCoord(-59)} y={mapCoord(-5)} width={110} height={10} fill="#475569" />
        <rect x={mapCoord(-64)} y={mapCoord(43)} width={120} height={10} fill="#475569" />
        <rect x={mapCoord(-53)} y={mapCoord(-56)} width={10} height={108} fill="#475569" />
        <rect x={mapCoord(-5)} y={mapCoord(-56)} width={10} height={108} fill="#475569" />
        <rect x={mapCoord(43)} y={mapCoord(-56)} width={10} height={108} fill="#475569" />
        <circle cx={mapCoord(0)} cy={mapCoord(0)} r={15.5} fill="none" stroke="#475569" strokeWidth={5.5} />

        {/* Landmarks */}
        {CITY_LANDMARKS.map((lm) => (
          <circle
            key={lm.id}
            cx={mapCoord(lm.x)}
            cy={mapCoord(lm.z)}
            r={3.2}
            fill={lm.color}
            opacity={0.92}
            className={onSelectLandmark ? 'cursor-pointer' : undefined}
            onClick={() => onSelectLandmark?.(lm.id)}
          >
            <title>{lm.name}</title>
          </circle>
        ))}

        {/* Vehicles */}
        {snapshot.vehicleDots.map((v) => (
          <rect
            key={v.id}
            x={mapCoord(v.x) - 2}
            y={mapCoord(v.z) - 2}
            width={4}
            height={4}
            rx={1}
            fill={v.occupied ? '#fbbf24' : '#e2e8f0'}
            opacity={0.9}
          />
        ))}

        {/* Remote Online Players */}
        {snapshot.remoteDots.map((p) => (
          <circle
            key={p.id}
            cx={mapCoord(p.x)}
            cy={mapCoord(p.z)}
            r={3.2}
            fill={p.color}
            stroke="#ffffff"
            strokeWidth={1}
          />
        ))}

        {/* Active Delivery Dropoff */}
        {snapshot.activeDelivery && (
          <circle
            cx={mapCoord(snapshot.activeDelivery.x)}
            cy={mapCoord(snapshot.activeDelivery.z)}
            r={5}
            fill="none"
            stroke="#f97316"
            strokeWidth={2}
          />
        )}

        {/* AI Waypoint */}
        {snapshot.waypoint && (
          <circle
            cx={mapCoord(snapshot.waypoint.x)}
            cy={mapCoord(snapshot.waypoint.z)}
            r={5}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={2}
          />
        )}

        {/* Local Player Arrow */}
        <g transform={`translate(${mapCoord(snapshot.x)}, ${mapCoord(snapshot.z)}) rotate(${headingDeg + 180})`}>
          <polygon points="0,-5.5 3.8,4 0,1.8 -3.8,4" fill="#ffffff" stroke="#0f172a" strokeWidth={0.9} />
        </g>
      </svg>
      <div className="pointer-events-none absolute top-1.5 left-2 text-[10px] font-semibold tracking-wide text-slate-300">
        N
      </div>
    </div>
  );
};
