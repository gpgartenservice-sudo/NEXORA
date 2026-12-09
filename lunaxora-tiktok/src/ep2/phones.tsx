import React from "react";
import { BRAND, pop, ramp } from "../core/timeline";
import { fontFamily } from "../core/ui";
import { line, wordAt } from "./tl";

const Shell: React.FC<{ y: number; rot?: number; bg: string; children: React.ReactNode }> = ({ y, rot = 0, bg, children }) => (
  <div style={{ position: "absolute", left: 540 - 280, top: 270, width: 560, height: 990, transform: `translateY(${y}px) rotate(${rot}deg)`, borderRadius: 70,
    background: "#0B0F0D", padding: 18, boxShadow: "0 40px 120px rgba(0,0,0,0.6), 0 0 0 4px #2A332E" }}>
    <div style={{ position: "relative", width: "100%", height: "100%", borderRadius: 54, overflow: "hidden", background: bg, fontFamily }}>
      {children}
      <div style={{ position: "absolute", top: 16, left: "50%", transform: "translateX(-50%)", width: 150, height: 40, borderRadius: 999, background: "#0B0F0D" }} />
    </div>
  </div>
);

/* Max tippt eine Nachfrage – und löscht sie wieder */
export const MaxChatPhone: React.FC<{ t: number }> = ({ t }) => {
  const tIn = wordAt("n34", "Nachfragen") - 0.25;
  const tDel = wordAt("n34", "Peinlich");
  const tOut = line("n34").end + 0.2;
  if (t < tIn || t > tOut + 0.5) return null;
  const sIn = pop(t, tIn, 14, 190);
  const out = ramp(t, tOut, tOut + 0.35);
  const msg = "Hallo Herr Krause, kurze Frage wegen der Rechnung";
  const typed = t < tDel ? Math.floor(msg.length * ramp(t, tIn + 0.2, tDel - 0.05)) : Math.max(0, Math.floor(msg.length * (1 - ramp(t, tDel, tDel + 0.45))));
  const cursor = Math.floor(t * 3) % 2 === 0;
  return (
    <Shell y={(1 - sIn) * 1300 + out * 1300} rot={(1 - sIn) * -8 + out * 10} bg="#101820">
      <div style={{ padding: "74px 30px 0", display: "flex", alignItems: "center", gap: 16, borderBottom: "2px solid #1E2A33", paddingBottom: 22 }}>
        <div style={{ width: 64, height: 64, borderRadius: 999, background: "#5B6B78", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 900, fontSize: 28 }}>HK</div>
        <div>
          <div style={{ color: "#fff", fontWeight: 800, fontSize: 32 }}>Herr Krause</div>
          <div style={{ color: "#7E92A0", fontWeight: 600, fontSize: 22 }}>zuletzt online vor 47 Tagen</div>
        </div>
      </div>
      <div style={{ padding: 30 }}>
        <div style={{ display: "inline-block", background: "#1E2A33", color: "#DCE6EC", borderRadius: 22, padding: "16px 22px", fontSize: 26, fontWeight: 600 }}>Super Arbeit, danke! Überweise die Tage 👍</div>
        <div style={{ color: "#5E7280", fontSize: 20, marginTop: 8 }}>vor 47 Tagen</div>
      </div>
      <div style={{ position: "absolute", left: 22, right: 22, bottom: 40, minHeight: 90, background: "#1E2A33", borderRadius: 30, padding: "22px 26px", color: "#fff", fontSize: 30, fontWeight: 600, lineHeight: 1.3 }}>
        {msg.slice(0, typed)}
        <span style={{ opacity: cursor ? 1 : 0, color: BRAND.green }}>|</span>
      </div>
    </Shell>
  );
};

const Row: React.FC<{ label: string; value: string; s: number; accent?: string }> = ({ label, value, s, accent }) => (
  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "20px 26px", borderRadius: 20, background: "#F3FBF6", marginBottom: 12,
    opacity: s, transform: `translateY(${(1 - s) * 30}px)` }}>
    <span style={{ fontSize: 26, fontWeight: 700, color: "#5E7A6C" }}>{label}</span>
    <span style={{ fontSize: 34, fontWeight: 900, color: accent ?? "#0E1A14" }}>{value}</span>
  </div>
);

/* Luna erinnert Lena an die offene Rechnung */
export const LunaReminderPhone: React.FC<{ t: number }> = ({ t }) => {
  const lu = line("luna1b");
  const tIn = lu.start - 0.3;
  const tSend = line("l1").start + 0.2;
  if (t < tIn) return null;
  const sIn = pop(t, tIn, 14, 170);
  const draftS = pop(t, wordAt("luna1b", "Soll"));
  const okS = pop(t, tSend + 0.15, 10, 240);
  const speaking = t < lu.end;
  return (
    <Shell y={(1 - sIn) * 1300} rot={(1 - sIn) * 8} bg="#FFFFFF">
      <div style={{ position: "absolute", inset: 0, padding: "70px 30px 30px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
          <div style={{ width: 64, height: 64, borderRadius: 999, background: `radial-gradient(circle at 35% 35%, #8FF5C2, ${BRAND.greenDeep})`,
            transform: `scale(${speaking ? 1 + 0.08 * Math.sin(t * 14) : 1})`, boxShadow: `0 0 30px ${BRAND.green}` }} />
          <div>
            <div style={{ fontSize: 34, fontWeight: 900, color: "#0E1A14" }}>Luna</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: "#5E7A6C" }}>Hinweis · offene Rechnung</div>
          </div>
        </div>
        <Row label="Kundin" value="Frau Berger" s={pop(t, wordAt("luna1b", "Berger") - 0.1)} />
        <Row label="Rechnung" value="#0112 · 850 €" s={pop(t, wordAt("luna1b", "Berger") + 0.2)} />
        <Row label="Offen seit" value="8 Tagen" accent={BRAND.orange} s={pop(t, wordAt("luna1b", "Woche"))} />
        <div style={{ marginTop: 18, opacity: draftS, transform: `scale(${0.9 + 0.1 * draftS})`, transformOrigin: "top left" }}>
          <div style={{ fontSize: 22, fontWeight: 700, color: "#5E7A6C", marginBottom: 8 }}>Entwurf von Luna</div>
          <div style={{ background: "#E7F8EF", borderRadius: 24, padding: "18px 22px", fontSize: 25, fontWeight: 600, color: "#0E1A14", lineHeight: 1.35 }}>
            Hallo Frau Berger, kleine freundliche Erinnerung an Rechnung #0112. Vielen Dank! Liebe Grüße, Lena
          </div>
          <div style={{ display: "flex", gap: 14, marginTop: 18 }}>
            <div style={{ flex: 1, textAlign: "center", padding: "24px 0", borderRadius: 22, background: "#EEF2F0", fontSize: 28, fontWeight: 800, color: "#5E7A6C" }}>Ändern</div>
            <div style={{ flex: 1.3, textAlign: "center", padding: "24px 0", borderRadius: 22, background: BRAND.greenDeep, fontSize: 28, fontWeight: 900, color: "#fff",
              transform: `scale(${t >= tSend ? 1 - 0.08 * (1 - ramp(t, tSend, tSend + 0.2)) : 1})` }}>Senden</div>
          </div>
        </div>
        {t >= tSend + 0.15 && (
          <div style={{ position: "absolute", inset: 0, background: `rgba(20,168,102,${0.94 * okS})`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 200, height: 200, borderRadius: 999, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${okS})` }}>
              <svg width={120} height={120} viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke={BRAND.greenDeep} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round"
                strokeDasharray={24} strokeDashoffset={24 * (1 - ramp(t, tSend + 0.2, tSend + 0.5))} /></svg>
            </div>
            <div style={{ marginTop: 30, fontSize: 44, fontWeight: 900, color: "#fff", opacity: okS, textAlign: "center" }}>Erinnerung<br />gesendet</div>
          </div>
        )}
        <div style={{ position: "absolute", bottom: 22, left: 0, right: 0, textAlign: "center", fontSize: 18, fontWeight: 600, color: "#8AA698" }}>Vorschau · Beispieldaten</div>
      </div>
    </Shell>
  );
};
