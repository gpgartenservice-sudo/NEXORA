import React from "react";
import { BRAND, pop, ramp } from "../core/timeline";
import { fontFamily } from "../core/ui";
import { line, wordAt } from "./tl";

/* ---------- Luna-Handy (Lena-Szene) ---------- */
const Row: React.FC<{ label: string; value: string; s: number; accent?: boolean }> = ({ label, value, s, accent }) => (
  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "22px 26px", borderRadius: 20, background: "#F3FBF6", marginBottom: 14,
    opacity: s, transform: `translateY(${(1 - s) * 30}px)` }}>
    <span style={{ fontSize: 28, fontWeight: 700, color: "#5E7A6C" }}>{label}</span>
    <span style={{ fontSize: 36, fontWeight: 900, color: accent ? BRAND.greenDeep : "#0E1A14" }}>{value}</span>
  </div>
);

const Receipt: React.FC<{ scale?: number }> = ({ scale = 1 }) => (
  <div style={{ width: 300 * scale, padding: 24 * scale, background: "#FFFDF6", borderRadius: 8 * scale, boxShadow: "0 20px 50px rgba(0,0,0,0.35)", fontFamily: "monospace", color: "#222",
    fontSize: 22 * scale, lineHeight: 1.5, clipPath: "polygon(0 0,100% 0,100% 96%,92% 100%,84% 96%,76% 100%,68% 96%,60% 100%,52% 96%,44% 100%,36% 96%,28% 100%,20% 96%,12% 100%,4% 96%,0 100%)" }}>
    <div style={{ fontWeight: 900, fontSize: 28 * scale, textAlign: "center" }}>TANKSTELLE</div>
    <div style={{ textAlign: "center", opacity: 0.6 }}>Hauptstr. 12</div>
    <div style={{ borderTop: `${2 * scale}px dashed #999`, margin: `${10 * scale}px 0` }} />
    <div style={{ display: "flex", justifyContent: "space-between" }}><span>Diesel 38,2 l</span><span>64,20</span></div>
    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 900 }}><span>SUMME EUR</span><span>64,20</span></div>
  </div>
);

export const LunaPhone: React.FC<{ t: number }> = ({ t }) => {
  const tIn = wordAt("n5b", "Foto") - 0.35;
  const tShot = line("n5b").end - 0.05;
  const l1 = line("l1").start;
  const lu = line("luna1b");
  const tOk = line("l2").start;
  const sIn = pop(t, tIn, 14, 170);
  if (t < tIn - 0.01) return null;
  const flash = 1 - ramp(t, tShot, tShot + 0.25);
  const phase = t < tShot ? "cam" : t < l1 ? "shot" : t < lu.start ? "listen" : "card";
  const okS = pop(t, tOk + 0.15, 10, 240);
  const pulse = 1 + 0.08 * Math.sin(t * 14);
  return (
    <div style={{ position: "absolute", left: 540 - 280, top: 270, width: 560, height: 990, transform: `translateY(${(1 - sIn) * 1300}px) rotate(${(1 - sIn) * 8}deg)`,
      borderRadius: 70, background: "#0B0F0D", padding: 18, boxShadow: `0 40px 120px rgba(0,0,0,0.6), 0 0 0 4px #2A332E` }}>
      <div style={{ position: "relative", width: "100%", height: "100%", borderRadius: 54, overflow: "hidden", background: phase === "cam" ? "#1B1F1D" : "#FFFFFF", fontFamily }}>
        {phase === "cam" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ transform: `scale(${1.25 + ramp(t, tIn, tShot) * 0.15}) rotate(-4deg)` }}><Receipt /></div>
            {/* Sucher-Ecken */}
            {[[60, 220, "0deg"], [480, 220, "90deg"], [480, 720, "180deg"], [60, 720, "270deg"]].map(([x, y, r], i) => (
              <div key={i} style={{ position: "absolute", left: (x as number) - 20, top: (y as number) - 20, width: 60, height: 60, borderTop: `8px solid ${BRAND.green}`, borderLeft: `8px solid ${BRAND.green}`,
                transform: `rotate(${r})`, borderRadius: 6 }} />
            ))}
            <div style={{ position: "absolute", bottom: 50, width: 110, height: 110, borderRadius: 999, border: "8px solid #fff", background: "rgba(255,255,255,0.25)" }} />
          </div>
        )}
        {phase !== "cam" && (
          <div style={{ position: "absolute", inset: 0, padding: "70px 34px 30px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 30 }}>
              <div style={{ width: 64, height: 64, borderRadius: 999, background: `radial-gradient(circle at 35% 35%, #8FF5C2, ${BRAND.greenDeep})`,
                transform: `scale(${phase === "listen" || (phase === "card" && t < lu.end) ? pulse : 1})`, boxShadow: `0 0 30px ${BRAND.green}` }} />
              <div>
                <div style={{ fontSize: 34, fontWeight: 900, color: "#0E1A14" }}>Luna</div>
                <div style={{ fontSize: 22, fontWeight: 600, color: "#5E7A6C" }}>{phase === "listen" ? "hört zu …" : phase === "shot" ? "Foto erhalten" : "Beleg erkannt"}</div>
              </div>
            </div>
            {(phase === "shot" || phase === "listen") && (
              <div style={{ display: "flex", justifyContent: "center", marginTop: 20, transform: `scale(${0.9 + 0.1 * pop(t, tShot, 12, 200)})` }}><Receipt scale={1.2} /></div>
            )}
            {phase === "listen" && (
              <div style={{ marginTop: 40, alignSelf: "flex-end", background: "#E7F8EF", borderRadius: 26, padding: "20px 26px", fontSize: 30, fontWeight: 700, color: "#0E1A14",
                opacity: pop(t, l1 + 0.2), marginLeft: 60 }}>„Luna, speicher den Beleg.“</div>
            )}
            {phase === "card" && (
              <div>
                <Row label="Händler" value="Tankstelle" s={pop(t, wordAt("luna1b", "Tankstelle"))} />
                <Row label="Betrag" value="64,20 €" s={pop(t, wordAt("luna1b", "64,20"))} />
                <Row label="Kategorie" value="🚗 Fahrzeug" s={pop(t, wordAt("luna1b", "Fahrzeug"))} />
                <Row label="Datum" value="22.11." s={pop(t, wordAt("luna1b", "Fahrzeug") + 0.25)} />
                <div style={{ opacity: pop(t, wordAt("luna1b", "Speichern")), marginTop: 24, fontSize: 32, fontWeight: 800, color: "#0E1A14", textAlign: "center" }}>Soll ich das so speichern?</div>
                <div style={{ display: "flex", gap: 16, marginTop: 24, opacity: pop(t, wordAt("luna1b", "Speichern") + 0.15) }}>
                  <div style={{ flex: 1, textAlign: "center", padding: "26px 0", borderRadius: 22, background: "#EEF2F0", fontSize: 30, fontWeight: 800, color: "#5E7A6C" }}>Ändern</div>
                  <div style={{ flex: 1.3, textAlign: "center", padding: "26px 0", borderRadius: 22, background: BRAND.greenDeep, fontSize: 30, fontWeight: 900, color: "#fff",
                    transform: `scale(${t >= tOk ? 1 - 0.08 * (1 - ramp(t, tOk, tOk + 0.2)) : 1})`, boxShadow: t >= tOk ? `0 0 0 ${10 * (1 - ramp(t, tOk, tOk + 0.5))}px rgba(54,226,143,0.5)` : "none" }}>Bestätigen</div>
                </div>
              </div>
            )}
            {t >= tOk + 0.15 && (
              <div style={{ position: "absolute", inset: 0, background: `rgba(20,168,102,${0.94 * okS})`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                <div style={{ width: 200, height: 200, borderRadius: 999, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${okS})` }}>
                  <svg width={120} height={120} viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke={BRAND.greenDeep} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round"
                    strokeDasharray={24} strokeDashoffset={24 * (1 - ramp(t, tOk + 0.2, tOk + 0.5))} /></svg>
                </div>
                <div style={{ marginTop: 30, fontSize: 48, fontWeight: 900, color: "#fff", opacity: okS }}>Gespeichert</div>
              </div>
            )}
            <div style={{ position: "absolute", bottom: 22, left: 0, right: 0, textAlign: "center", fontSize: 18, fontWeight: 600, color: "#8AA698" }}>Vorschau · Beispieldaten</div>
          </div>
        )}
        <div style={{ position: "absolute", inset: 0, background: "#fff", opacity: t >= tShot ? flash : 0 }} />
        <div style={{ position: "absolute", top: 16, left: "50%", transform: "translateX(-50%)", width: 150, height: 40, borderRadius: 999, background: "#0B0F0D" }} />
      </div>
    </div>
  );
};
