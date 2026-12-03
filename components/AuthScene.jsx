// Animated backdrop for sign-in and onboarding: drifting aurora light over a
// tilted neighbourhood where door-to-door pins keep dropping onto houses.
// Pure SVG + CSS, no packages.

const PIN_COLORS = ["#22c55e", "#3b82f6", "#eab308", "#22c55e", "#ef4444", "#22c55e", "#9ca3af", "#3b82f6", "#22c55e"];

function Houses() {
  const rows = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 14; c++) {
      const x = c * 70 + (r % 2 ? 35 : 0);
      const y = r * 78;
      const roof = ["#2b3a55", "#33405f", "#283650", "#3a4766"][(r * 3 + c) % 4];
      rows.push(
        <g key={`${r}-${c}`} transform={`translate(${x} ${y})`}>
          <rect x="6" y="14" width="44" height="34" rx="4" fill="#16213a" />
          <rect x="4" y="10" width="48" height="26" rx="5" fill={roof} />
          <rect x="22" y="38" width="12" height="10" rx="2" fill="#0f182b" />
          <rect x="-12" y="58" width="80" height="6" rx="3" fill="#1d2944" />
        </g>
      );
    }
  }
  return rows;
}

export default function AuthScene() {
  return (
    <div className="scene" aria-hidden="true">
      <div className="scene-aurora a1" />
      <div className="scene-aurora a2" />
      <div className="scene-aurora a3" />
      <div className="scene-city">
        <svg viewBox="0 0 1000 700" preserveAspectRatio="xMidYMid slice">
          <rect width="1000" height="700" fill="#0d1527" />
          {[60, 140, 218, 296, 374, 452, 530, 608].map((y) => (
            <rect key={y} x="0" y={y} width="1000" height="10" fill="#141e34" />
          ))}
          <Houses />
        </svg>
        {PIN_COLORS.map((c, i) => (
          <span
            key={i}
            className="scene-pin"
            style={{
              "--c": c,
              left: `${8 + ((i * 37) % 84)}%`,
              top: `${12 + ((i * 53) % 70)}%`,
              animationDelay: `${i * 0.9}s`,
            }}
          />
        ))}
      </div>
      <div className="scene-fade" />
    </div>
  );
}
