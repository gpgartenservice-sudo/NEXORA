import React from "react";

// Isometrische Projektion: Einheiten im Raum -> Bildschirm (vor Skalierung)
const C = Math.cos(Math.PI / 6);
export type P3 = [number, number, number];
export const iso = (x: number, y: number, z: number): [number, number] => [(x - y) * C, (x + y) * 0.5 - z];
const pts = (ps: P3[]) => ps.map((p) => iso(...p).map((n) => n.toFixed(3)).join(",")).join(" ");

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mix = (a: string, b: string, k: number) => {
  const A = hex(a);
  const B = hex(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(",")})`;
};
const shades = (base: string): [string, string, string] => [mix(base, "#ffffff", 0.18), base, mix(base, "#000000", 0.25)];

export const Face: React.FC<{ ps: P3[]; fill: string; opacity?: number; stroke?: string }> = ({ ps, fill, opacity, stroke }) => (
  <polygon points={pts(ps)} fill={fill} opacity={opacity} stroke={stroke ?? "rgba(0,0,0,0.18)"} strokeWidth={0.025} strokeLinejoin="round" />
);

export const Box: React.FC<{ x: number; y: number; z?: number; w: number; d: number; h: number; color: string; opacity?: number }> = ({
  x, y, z = 0, w, d, h, color, opacity,
}) => {
  const [top, left, right] = shades(color);
  const X = x + w, Y = y + d, Z = z + h;
  return (
    <g opacity={opacity}>
      <Face fill={left} ps={[[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]]} />
      <Face fill={right} ps={[[X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z]]} />
      <Face fill={top} ps={[[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]]} />
    </g>
  );
};

/** Rechteck auf der linken Rückwand (Ebene x=0) */
export const WallL: React.FC<{ y1: number; y2: number; z1: number; z2: number; fill: string; opacity?: number }> = ({ y1, y2, z1, z2, fill, opacity }) => (
  <Face fill={fill} opacity={opacity} ps={[[0.02, y1, z1], [0.02, y2, z1], [0.02, y2, z2], [0.02, y1, z2]]} />
);
/** Rechteck auf der rechten Rückwand (Ebene y=0) */
export const WallR: React.FC<{ x1: number; x2: number; z1: number; z2: number; fill: string; opacity?: number }> = ({ x1, x2, z1, z2, fill, opacity }) => (
  <Face fill={fill} opacity={opacity} ps={[[x1, 0.02, z1], [x2, 0.02, z1], [x2, 0.02, z2], [x1, 0.02, z2]]} />
);
export const WallCircleR: React.FC<{ cx: number; cz: number; r: number; fill: string; stroke?: string }> = ({ cx, cz, r, fill, stroke }) => {
  const ps: P3[] = Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2;
    return [cx + Math.cos(a) * r, 0.03, cz + Math.sin(a) * r];
  });
  return <Face ps={ps} fill={fill} stroke={stroke ?? "rgba(0,0,0,0.4)"} />;
};
export const WallLineR: React.FC<{ a: [number, number]; b: [number, number]; color: string; width: number }> = ({ a, b, color, width }) => {
  const [x1, y1] = iso(a[0], 0.04, a[1]);
  const [x2, y2] = iso(b[0], 0.04, b[1]);
  return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} strokeLinecap="round" />;
};

/** Flaches Blatt auf dem Boden/Tisch */
export const Paper: React.FC<{ x: number; y: number; z: number; rot: number; s?: number; color?: string }> = ({ x, y, z, rot, s = 0.55, color = "#F7F3E8" }) => {
  const c = Math.cos(rot), sn = Math.sin(rot);
  const corner = (u: number, v: number): P3 => [x + u * c - v * sn, y + u * sn + v * c, z];
  return <Face fill={color} ps={[corner(-s, -s * 0.7), corner(s, -s * 0.7), corner(s, s * 0.7), corner(-s, s * 0.7)]} stroke="rgba(0,0,0,0.25)" />;
};

export type RoomTheme = { floor: string; wallL: string; wallR: string; trim: string };

export const Room: React.FC<{ theme: RoomTheme; children?: React.ReactNode }> = ({ theme, children }) => (
  <g>
    <Box x={-0.5} y={-0.5} z={-0.7} w={10.5} d={10.5} h={0.7} color={theme.trim} />
    <Face fill={theme.floor} ps={[[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]]} />
    <Box x={-0.5} y={0} w={0.5} d={10} h={7} color={theme.wallL} />
    <Box x={-0.5} y={-0.5} w={10.5} d={0.5} h={7} color={theme.wallR} />
    {children}
  </g>
);

export const Desk: React.FC<{ x: number; y: number; color: string }> = ({ x, y, color }) => (
  <g>
    <Box x={x} y={y} w={0.25} d={0.25} h={2.2} color={mix(color, "#000000", 0.3)} />
    <Box x={x + 3.25} y={y} w={0.25} d={0.25} h={2.2} color={mix(color, "#000000", 0.3)} />
    <Box x={x} y={y + 1.75} w={0.25} d={0.25} h={2.2} color={mix(color, "#000000", 0.3)} />
    <Box x={x + 3.25} y={y + 1.75} w={0.25} d={0.25} h={2.2} color={mix(color, "#000000", 0.3)} />
    <Box x={x - 0.1} y={y - 0.1} z={2.2} w={3.7} d={2.2} h={0.25} color={color} />
  </g>
);

export const Laptop: React.FC<{ x: number; y: number; z: number; glow: string; open?: number }> = ({ x, y, z, glow, open = 1 }) => (
  <g>
    <Box x={x} y={y} z={z} w={1.1} d={1.5} h={0.08} color="#3A4148" />
    <Face fill="#2A3036" ps={[[x, y, z + 0.08], [x, y + 1.5, z + 0.08], [x - 0.15, y + 1.5, z + 0.08 + 1.0 * open], [x - 0.15, y, z + 0.08 + 1.0 * open]]} />
    <Face fill={glow} ps={[[x + 0.02, y + 0.1, z + 0.18], [x + 0.02, y + 1.4, z + 0.18], [x - 0.11, y + 1.4, z + 0.98 * open], [x - 0.11, y + 0.1, z + 0.98 * open]]} />
  </g>
);

export type Mood = "stress" | "happy" | "sleep" | "neutral";
export const Person: React.FC<{
  x: number; y: number; z?: number; shirt: string; pants: string; skin: string; hair: string; style: "cap" | "bun"; mood: Mood; bob?: number; armUp?: number;
}> = ({ x, y, z = 0, shirt, pants, skin, hair, style, mood, bob = 0, armUp = 0 }) => {
  const [hx, hy] = iso(x, y, z + 3.05 + bob);
  const r = 0.62;
  const [ax, ay] = iso(x + 0.55, y + 0.1, z + 2.2 + bob);
  return (
    <g>
      <ellipse cx={iso(x, y, z)[0]} cy={iso(x, y, z)[1] + 0.05} rx={0.9} ry={0.45} fill="rgba(0,0,0,0.25)" />
      <Box x={x - 0.45} y={y - 0.4} z={z} w={0.9} d={0.8} h={1.2} color={pants} />
      <Box x={x - 0.55} y={y - 0.5} z={z + 1.2 + bob} w={1.1} d={1.0} h={1.25} color={shirt} />
      {/* Arm */}
      <line x1={ax} y1={ay} x2={ax + 0.5} y2={ay - 0.2 - armUp * 0.9} stroke={shirt} strokeWidth={0.32} strokeLinecap="round" />
      <circle cx={ax + 0.5} cy={ay - 0.2 - armUp * 0.9} r={0.17} fill={skin} />
      {/* Kopf */}
      <circle cx={hx} cy={hy} r={r} fill={skin} stroke="rgba(0,0,0,0.2)" strokeWidth={0.03} />
      {style === "cap" ? (
        <g>
          <path d={`M ${hx - r} ${hy - 0.05} A ${r} ${r} 0 0 1 ${hx + r} ${hy - 0.05} Z`} fill={hair} />
          <rect x={hx} y={hy - 0.12} width={0.85} height={0.16} rx={0.08} fill={hair} />
        </g>
      ) : (
        <g>
          <path d={`M ${hx - r - 0.04} ${hy + 0.25} A ${r + 0.04} ${r + 0.04} 0 0 1 ${hx + r + 0.04} ${hy + 0.05} L ${hx + 0.1} ${hy - 0.15} Z`} fill={hair} />
          <circle cx={hx - 0.25} cy={hy - r - 0.12} r={0.3} fill={hair} />
        </g>
      )}
      {/* Gesicht */}
      {mood === "sleep" ? (
        <g stroke="#222" strokeWidth={0.06} strokeLinecap="round" fill="none">
          <path d={`M ${hx - 0.05} ${hy + 0.12} q 0.08 0.07 0.16 0`} />
          <path d={`M ${hx + 0.27} ${hy + 0.12} q 0.08 0.07 0.16 0`} />
        </g>
      ) : (
        <g fill="#1E1E1E">
          <circle cx={hx + 0.03} cy={hy + 0.1} r={0.07} />
          <circle cx={hx + 0.35} cy={hy + 0.1} r={0.07} />
        </g>
      )}
      {mood === "happy" && <path d={`M ${hx + 0.05} ${hy + 0.3} q 0.16 0.16 0.32 0`} stroke="#1E1E1E" strokeWidth={0.06} fill="none" strokeLinecap="round" />}
      {mood === "stress" && (
        <g>
          <path d={`M ${hx + 0.05} ${hy + 0.38} q 0.16 -0.14 0.32 0`} stroke="#1E1E1E" strokeWidth={0.06} fill="none" strokeLinecap="round" />
          <path d={`M ${hx - 0.06} ${hy - 0.08} l 0.18 0.06 M ${hx + 0.44} ${hy - 0.08} l -0.18 0.06`} stroke="#1E1E1E" strokeWidth={0.06} strokeLinecap="round" />
          <path d={`M ${hx - 0.75} ${hy - 0.1} q -0.1 0.2 0 0.3 q 0.1 -0.1 0 -0.3`} fill="#7FD3FF" />
        </g>
      )}
      {mood === "neutral" && <line x1={hx + 0.08} y1={hy + 0.33} x2={hx + 0.32} y2={hy + 0.33} stroke="#1E1E1E" strokeWidth={0.06} strokeLinecap="round" />}
    </g>
  );
};

export const ShoeBox: React.FC<{ x: number; y: number; z?: number; tipped?: number }> = ({ x, y, z = 0, tipped = 0 }) => (
  <g>
    <Box x={x} y={y} z={z} w={1.6} d={1.1} h={0.75 - tipped * 0.3} color="#B07A45" />
    <Face fill="#5A3A1E" ps={[[x + 0.08, y + 0.08, z + 0.76 - tipped * 0.3], [x + 1.52, y + 0.08, z + 0.76 - tipped * 0.3], [x + 1.52, y + 1.02, z + 0.76 - tipped * 0.3], [x + 0.08, y + 1.02, z + 0.76 - tipped * 0.3]]} />
    {[0.25, 0.6, 0.95, 1.25].map((dx, i) => (
      <Face key={i} fill="#F7F3E8" ps={[[x + dx, y + 0.3, z + 0.7], [x + dx + 0.3, y + 0.3, z + 0.7], [x + dx + 0.3, y + 0.35, z + 1.05 + (i % 2) * 0.15], [x + dx, y + 0.35, z + 1.05 + (i % 2) * 0.15]]} />
    ))}
  </g>
);

export const Plant: React.FC<{ x: number; y: number }> = ({ x, y }) => {
  const [px, py] = iso(x + 0.4, y + 0.4, 1.6);
  return (
    <g>
      <Box x={x} y={y} w={0.8} d={0.8} h={0.9} color="#E7DCCB" />
      {[[-0.5, 0.1, 0.55], [0.4, 0, 0.5], [0, -0.45, 0.6], [-0.15, 0.25, 0.45]].map(([dx, dy, r], i) => (
        <circle key={i} cx={px + dx} cy={py + dy} r={r} fill={i % 2 ? "#2FAE6B" : "#3FCB80"} />
      ))}
    </g>
  );
};
