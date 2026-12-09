import React from "react";
import { Box, Desk, Face, iso, Laptop, Mood, Paper, Person, Plant, Room, ShoeBox, WallCircleR, WallL, WallLineR, WallR } from "./iso";

// deterministischer Zufall
const rnd = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const WallClock: React.FC<{ cx: number; cz: number; r: number; h: number; m: number; face: string }> = ({ cx, cz, r, h, m, face }) => {
  const ha = ((h % 12) + m / 60) / 12 * Math.PI * 2;
  const ma = (m / 60) * Math.PI * 2;
  return (
    <g>
      <WallCircleR cx={cx} cz={cz} r={r} fill={face} />
      <WallLineR a={[cx, cz]} b={[cx + Math.sin(ha) * r * 0.5, cz + Math.cos(ha) * r * 0.5]} color="#222" width={0.12} />
      <WallLineR a={[cx, cz]} b={[cx + Math.sin(ma) * r * 0.8, cz + Math.cos(ma) * r * 0.8]} color="#222" width={0.07} />
    </g>
  );
};

export const MaxRoom: React.FC<{
  t: number; clock?: [number, number]; mood?: Mood; floorPapers?: number; flying?: number; tipped?: number; armUp?: number; shake?: number;
}> = ({ t, clock = [22, 47], mood = "stress", floorPapers = 26, flying = 0, tipped = 0, armUp = 0 }) => {
  const [bx, by] = iso(6.6, 6.9, 0.9);
  return (
    <g>
      <defs>
        <radialGradient id="lampglow">
          <stop offset="0%" stopColor="#FFC56B" stopOpacity={0.55} />
          <stop offset="100%" stopColor="#FFC56B" stopOpacity={0} />
        </radialGradient>
      </defs>
      <Room theme={{ floor: "#3B2E3A", wallL: "#2A2338", wallR: "#352B45", trim: "#1E1A28" }}>
        {/* Fenster mit Nacht */}
        <WallL y1={3.2} y2={6.4} z1={3} z2={5.6} fill="#0B1634" />
        <WallL y1={3.2} y2={6.4} z1={4.25} z2={4.35} fill="#1E1A28" />
        <circle cx={iso(0, 5.6, 5.1)[0]} cy={iso(0, 5.6, 5.1)[1]} r={0.32} fill="#F3F0D7" />
        {/* Wanduhr */}
        <WallClock cx={6.8} cz={5.1} r={0.95} h={clock[0]} m={clock[1]} face="#EDE6D6" />
        {/* Regal mit Ordnern */}
        <Box x={2.2} y={0} z={4.2} w={2.6} d={0.7} h={0.12} color="#5B4636" />
        {[0, 1, 2, 3].map((i) => (
          <Box key={i} x={2.35 + i * 0.6} y={0.1} z={4.32} w={0.45} d={0.5} h={1.1 - (i % 2) * 0.2} color={["#C0392B", "#2C5F8A", "#8E44AD", "#D68910"][i]} />
        ))}
        <Desk x={1.0} y={1.4} color="#6B4F3A" />
        <Laptop x={2.4} y={1.7} z={2.45} glow="#7FB3FF" />
        {/* Papierstapel auf dem Tisch */}
        {[0, 1, 2, 3, 4].map((i) => (
          <Paper key={i} x={1.6 + rnd(i) * 0.2} y={2.6 + rnd(i + 9) * 0.2} z={2.47 + i * 0.05} rot={rnd(i + 3) * 0.6} s={0.45} />
        ))}
        {/* Schreibtischlampe + Licht */}
        <circle cx={iso(1.3, 1.6, 3.4)[0]} cy={iso(1.3, 1.6, 3.4)[1]} r={4.2} fill="url(#lampglow)" />
        <Box x={1.2} y={1.5} z={2.45} w={0.3} d={0.3} h={1.0} color="#2E2E2E" />
        <Box x={1.05} y={1.35} z={3.4} w={0.6} d={0.6} h={0.35} color="#FFB547" />
        {/* Belege am Boden */}
        {Array.from({ length: floorPapers }, (_, i) => (
          <Paper key={i} x={3 + rnd(i) * 6.3} y={4 + rnd(i + 50) * 5.5} z={0.01} rot={rnd(i + 100) * 3} s={0.42} />
        ))}
        <ShoeBox x={6.0} y={6.4} tipped={tipped} />
        <Person x={4.6} y={6.0} shirt="#2E7D4F" pants="#3B3B4F" skin="#F1C27D" hair="#1F5C3A" style="cap" mood={mood} bob={Math.sin(t * 9) * 0.04} armUp={armUp} />
      </Room>
      {/* fliegende Belege aus dem Karton */}
      {flying > 0 &&
        Array.from({ length: 10 }, (_, i) => {
          const p = (t * 1.3 + rnd(i)) % 1;
          const dir = rnd(i + 20) * 2 - 1;
          const x = bx + dir * 5.5 * p;
          const y = by - 6 * p + 8 * p * p;
          return (
            <rect key={i} x={x - 0.35} y={y - 0.25} width={0.7} height={0.5} rx={0.04} fill="#FBF8EF" stroke="rgba(0,0,0,0.3)" strokeWidth={0.03}
              transform={`rotate(${(p * 720 + i * 40) * dir} ${x} ${y})`} opacity={flying * (1 - p * 0.3)} />
          );
        })}
    </g>
  );
};

export const LenaRoom: React.FC<{ t: number; mood?: Mood; armUp?: number; sunset?: number }> = ({ t, mood = "happy", armUp = 0, sunset = 0 }) => (
  <g>
    <Room theme={{ floor: "#E9DCC9", wallL: "#DDF3E7", wallR: "#C9EBD9", trim: "#9CCDB3" }}>
      {/* Fenster mit Sonne */}
      <WallL y1={3.2} y2={6.4} z1={3} z2={5.6} fill={sunset ? "#FFB27A" : "#A8E4FF"} />
      <WallL y1={3.2} y2={6.4} z1={4.25} z2={4.35} fill="#FFFFFF" />
      <circle cx={iso(0, 4.2, 4.9)[0]} cy={iso(0, 4.2, 4.9)[1]} r={0.38} fill={sunset ? "#FF7A3D" : "#FFE066"} />
      {/* Spiegel */}
      <WallR x1={5.2} x2={7.6} z1={2.4} z2={5.6} fill="#F4F4F4" />
      <WallR x1={5.4} x2={7.4} z1={2.6} z2={5.4} fill="#BFE6F2" />
      <Face fill="rgba(255,255,255,0.6)" ps={[[5.7, 0.05, 3.0], [6.1, 0.05, 3.0], [6.9, 0.05, 5.0], [6.5, 0.05, 5.0]]} />
      {/* Friseurstuhl */}
      <Box x={6.0} y={1.6} w={0.4} d={0.4} h={1.1} color="#555" />
      <Box x={5.4} y={1.0} z={1.1} w={1.6} d={1.6} h={0.5} color="#1FB673" />
      <Box x={5.4} y={1.0} z={1.6} w={1.6} d={0.35} h={1.4} color="#18A065" />
      <Desk x={1.0} y={1.4} color="#F1F1EE" />
      <Laptop x={2.4} y={1.7} z={2.45} glow="#36E28F" />
      <Plant x={8.6} y={1.0} />
      <Plant x={1.0} y={8.4} />
      {/* Teppich */}
      <Face fill="#BFE9D2" ps={[[3.5, 4.5, 0.01], [8.5, 4.5, 0.01], [8.5, 8.5, 0.01], [3.5, 8.5, 0.01]]} />
      <Person x={5.6} y={6.0} shirt="#1E1E24" pants="#3A3A44" skin="#E8B48A" hair="#6B3E26" style="bun" mood={mood} bob={Math.sin(t * 4) * 0.03} armUp={armUp} />
    </Room>
  </g>
);
