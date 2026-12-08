import React from 'react';
import type { FormulaBlock } from '../../types/cesgranrio14Analysis';

/**
 * Renderizador tipográfico de fórmulas matemáticas e químicas.
 * Não utiliza imagens estáticas nem depende de bibliotecas externas.
 */
export const FormulaDisplay: React.FC<{
  formula: FormulaBlock;
  compact?: boolean;
}> = ({ formula, compact = false }) => {
  return (
    <div
      className={`rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/70 ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      }`}
    >
      {formula.label && (
        <div className="text-[11px] font-semibold text-[var(--text-muted)]">
          {formula.label}
        </div>
      )}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <code className="font-mono text-xs sm:text-[13px] font-semibold tracking-tight text-[var(--text-primary)] break-words">
          {formula.expression}
        </code>
        {formula.boxedResult && (
          <span className="inline-flex items-center rounded-md border border-[var(--brand-primary)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--brand-primary-ink)] shadow-[var(--shadow-xs)] tabular-nums">
            {formula.boxedResult}
          </span>
        )}
      </div>
      {formula.explanation && (
        <p className="mt-1 text-[11px] text-[var(--text-muted)]">
          {formula.explanation}
        </p>
      )}
    </div>
  );
};

// ============================================================================
// Diagramas Técnicos em SVG (Módulo 7: Física, Mecânica e Hidráulica)
// ============================================================================

export const PulleyDrumDiagram: React.FC = () => (
  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
      Esquema físico — Q34 (Tambor + Roldana Móvel)
    </div>
    <svg
      viewBox="0 0 360 175"
      className="mt-2 h-auto w-full"
      role="img"
      aria-label="Diagrama de tambor com raio 20 cm, cabo a 200 cm/s e roldana móvel sustentando carga a 100 cm/s"
    >
      <rect x="0" y="0" width="360" height="175" fill="#F8FAFC" rx="8" />
      {/* Suporte superior fixo */}
      <line x1="18" y1="20" x2="342" y2="20" stroke="#334155" strokeWidth="3" />
      {/* Tambor motorizado */}
      <circle cx="80" cy="68" r="28" fill="#E0E7FF" stroke="#1E3A8A" strokeWidth="2.5" />
      <circle cx="80" cy="68" r="5" fill="#1E3A8A" />
      <text x="80" y="114" textAnchor="middle" className="fill-[#172033] font-mono text-[10px] font-semibold">
        Tambor (r = 20 cm)
      </text>
      <text x="80" y="127" textAnchor="middle" className="fill-[#2563EB] font-mono text-[10px]">
        ω = 10 rad/s
      </text>

      {/* Cabo do tambor até roldana móvel */}
      <line x1="108" y1="68" x2="216" y2="68" stroke="#0F172A" strokeWidth="2" />
      <line x1="216" y1="68" x2="216" y2="102" stroke="#0F172A" strokeWidth="2" />
      {/* Segundo segmento de cabo preso ao teto */}
      <line x1="256" y1="20" x2="256" y2="102" stroke="#0F172A" strokeWidth="2" />
      {/* Roldana móvel */}
      <circle cx="236" cy="102" r="20" fill="#DBEAFE" stroke="#2563EB" strokeWidth="2.5" />
      <circle cx="236" cy="102" r="4" fill="#1E3A8A" />
      {/* Carga */}
      <line x1="236" y1="122" x2="236" y2="136" stroke="#334155" strokeWidth="2" />
      <rect x="212" y="136" width="48" height="24" rx="4" fill="#14213D" />
      <text x="236" y="151" textAnchor="middle" className="fill-white font-mono text-[10px] font-bold">
        CARGA
      </text>

      {/* Vetores de velocidade */}
      <line x1="140" y1="56" x2="184" y2="56" stroke="#2563EB" strokeWidth="2" />
      <polygon points="184,52 192,56 184,60" fill="#2563EB" />
      <text x="162" y="49" textAnchor="middle" className="fill-[#1E40AF] font-mono text-[10px] font-bold">
        v_cabo = 200 cm/s
      </text>

      <line x1="278" y1="146" x2="278" y2="118" stroke="#059669" strokeWidth="2" />
      <polygon points="274,120 278,112 282,120" fill="#059669" />
      <text x="316" y="136" textAnchor="middle" className="fill-[#047857] font-mono text-[10px] font-bold">
        v_carga =
      </text>
      <text x="316" y="149" textAnchor="middle" className="fill-[#047857] font-mono text-[10px] font-bold">
        100 cm/s
      </text>
    </svg>
  </div>
);

export const InclinedPlaneDiagram: React.FC = () => (
  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
      Decomposição de forças — Q38 (Rampa 30°)
    </div>
    <svg
      viewBox="0 0 360 175"
      className="mt-2 h-auto w-full"
      role="img"
      aria-label="Diagrama de forças em rampa a 30 graus com tração de 700 N e componente Px de 500 N"
    >
      <rect x="0" y="0" width="360" height="175" fill="#F8FAFC" rx="8" />
      {/* Rampa 30° */}
      <polygon points="40,145 310,145 310,35" fill="#E2E8F0" stroke="#475569" strokeWidth="2" />
      <text x="86" y="138" className="fill-[#334155] font-mono text-[11px] font-bold">
        30°
      </text>

      {/* Bloco sobre a rampa */}
      <g transform="translate(175, 76) rotate(-22)">
        <rect x="-22" y="-16" width="44" height="32" rx="4" fill="#14213D" />
        <text x="0" y="4" textAnchor="middle" className="fill-white font-mono text-[10px] font-bold">
          100 kg
        </text>
        {/* Tração subindo */}
        <line x1="22" y1="0" x2="72" y2="0" stroke="#059669" strokeWidth="2.5" />
        <polygon points="70,-4 78,0 70,4" fill="#059669" />
        <text x="54" y="-8" textAnchor="middle" className="fill-[#047857] font-mono text-[10px] font-bold">
          T = 700 N
        </text>
        {/* Px descendo */}
        <line x1="-22" y1="0" x2="-66" y2="0" stroke="#DC2626" strokeWidth="2.5" />
        <polygon points="-64,-4 -72,0 -64,4" fill="#DC2626" />
        <text x="-52" y="-8" textAnchor="middle" className="fill-[#B91C1C] font-mono text-[10px] font-bold">
          Px = 500 N
        </text>
      </g>

      {/* Peso vertical */}
      <line x1="175" y1="88" x2="175" y2="136" stroke="#D97706" strokeWidth="2" strokeDasharray="3 2" />
      <polygon points="171,134 175,142 179,134" fill="#D97706" />
      <text x="215" y="132" className="fill-[#B45309] font-mono text-[10px] font-semibold">
        P = 1.000 N
      </text>
      <text x="18" y="25" className="fill-[#1E293B] font-mono text-[10px] font-semibold">
        F_R = 700 − 500 = 200 N  ⇒  a = 2 m/s²
      </text>
    </svg>
  </div>
);

export const PerpendicularVectorsDiagram: React.FC = () => (
  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
      Resultante vetorial — Q39 (Forças a 90°)
    </div>
    <svg
      viewBox="0 0 360 175"
      className="mt-2 h-auto w-full"
      role="img"
      aria-label="Vetores perpendiculares de 300 N e 400 N formando resultante de 500 N"
    >
      <rect x="0" y="0" width="360" height="175" fill="#F8FAFC" rx="8" />
      {/* Eixos paralelos tracejados */}
      <rect x="75" y="42" width="160" height="100" fill="#EFF6FF" stroke="#93C5FD" strokeDasharray="4 3" />
      {/* F2 horizontal 400 N */}
      <line x1="75" y1="142" x2="230" y2="142" stroke="#1E3A8A" strokeWidth="3" />
      <polygon points="228,137 238,142 228,147" fill="#1E3A8A" />
      <text x="155" y="160" textAnchor="middle" className="fill-[#1E3A8A] font-mono text-[11px] font-bold">
        F₂ = 400 N
      </text>
      {/* F1 vertical 300 N */}
      <line x1="75" y1="142" x2="75" y2="48" stroke="#1E3A8A" strokeWidth="3" />
      <polygon points="70,50 75,40 80,50" fill="#1E3A8A" />
      <text x="42" y="96" textAnchor="middle" className="fill-[#1E3A8A] font-mono text-[11px] font-bold">
        F₁ = 300 N
      </text>
      {/* Ângulo reto */}
      <rect x="75" y="128" width="14" height="14" fill="none" stroke="#334155" strokeWidth="1.5" />
      {/* Resultante R = 500 N */}
      <line x1="75" y1="142" x2="230" y2="46" stroke="#DC2626" strokeWidth="3" />
      <polygon points="225,43 236,42 230,52" fill="#DC2626" />
      <text x="172" y="84" textAnchor="middle" className="fill-[#B91C1C] font-mono text-[11px] font-bold">
        R = 500 N
      </text>
      <text x="296" y="96" textAnchor="middle" className="fill-[#334155] font-mono text-[10px]">
        √(300² + 400²)
      </text>
    </svg>
  </div>
);

export const BeamFlexionDiagram: React.FC = () => (
  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
      Viga biapoiada à flexão — Q41 (Fibras superiores vs inferiores)
    </div>
    <svg
      viewBox="0 0 360 175"
      className="mt-2 h-auto w-full"
      role="img"
      aria-label="Viga biapoiada sob carga transversal com fibras superiores em compressão e inferiores em tração"
    >
      <rect x="0" y="0" width="360" height="175" fill="#F8FAFC" rx="8" />
      {/* Carga central */}
      <line x1="180" y1="16" x2="180" y2="52" stroke="#DC2626" strokeWidth="3" />
      <polygon points="175,50 180,59 185,50" fill="#DC2626" />
      <text x="180" y="13" textAnchor="middle" className="fill-[#B91C1C] font-mono text-[10px] font-bold">
        Força transversal
      </text>

      {/* Viga fletida (arco suave) */}
      <path
        d="M 55 62 Q 180 86 305 62 L 305 94 Q 180 118 55 94 Z"
        fill="#DBEAFE"
        stroke="#1E3A8A"
        strokeWidth="2"
      />
      {/* Linha neutra tracejada */}
      <path d="M 55 78 Q 180 102 305 78" fill="none" stroke="#64748B" strokeWidth="1.5" strokeDasharray="4 3" />

      {/* Apoios triangulares */}
      <polygon points="55,95 43,122 67,122" fill="#334155" />
      <polygon points="305,95 293,122 317,122" fill="#334155" />

      {/* Rótulos */}
      <text x="180" y="72" textAnchor="middle" className="fill-[#B91C1C] font-mono text-[10px] font-bold">
        →← Fibras superiores: COMPRESSÃO
      </text>
      <text x="180" y="134" textAnchor="middle" className="fill-[#047857] font-mono text-[10px] font-bold">
        ←→ Fibras inferiores: TRAÇÃO
      </text>
      <text x="180" y="156" textAnchor="middle" className="fill-[#334155] text-[10px]">
        Esforço cortante gera tensões de cisalhamento na seção
      </text>
    </svg>
  </div>
);

export const NpshSuctionSchematic: React.FC<{
  elevationDiffM: number;
  frictionLossM: number;
  npshAvailable: number;
}> = ({ elevationDiffM, frictionLossM, npshAvailable }) => {
  const isFlooded = elevationDiffM >= 0;
  const isCritical = npshAvailable < 2.0;

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
          Esquema de sucção — Reservatório aberto → Bomba (Q60)
        </span>
        <span
          className={`font-mono text-[11px] font-bold ${
            isCritical ? 'text-[var(--status-error)]' : 'text-[var(--status-success)]'
          }`}
        >
          NPSHa = {npshAvailable.toFixed(2)} mcl
        </span>
      </div>
      <svg
        viewBox="0 0 380 185"
        className="mt-2 h-auto w-full"
        role="img"
        aria-label="Esquema hidráulico de reservatório aberto e bomba centrífuga ilustrando termos do NPSH disponível"
      >
        <rect x="0" y="0" width="380" height="185" fill="#F8FAFC" rx="8" />
        {/* Reservatório aberto */}
        <path d="M 30 48 L 30 132 L 130 132 L 130 48" fill="none" stroke="#334155" strokeWidth="2.5" />
        {/* Nível líquido */}
        <rect
          x="32"
          y={isFlooded ? 62 : 102}
          width="96"
          height={isFlooded ? 68 : 28}
          fill="#BFDBFE"
        />
        <line
          x1="32"
          y1={isFlooded ? 62 : 102}
          x2="128"
          y2={isFlooded ? 62 : 102}
          stroke="#2563EB"
          strokeWidth="2"
        />
        {/* Pressão atmosférica */}
        <line x1="80" y1="22" x2="80" y2={isFlooded ? 55 : 94} stroke="#0284C7" strokeWidth="2" />
        <polygon
          points={`76,${isFlooded ? 52 : 91} 80,${isFlooded ? 60 : 99} 84,${isFlooded ? 52 : 91}`}
          fill="#0284C7"
        />
        <text x="80" y="16" textAnchor="middle" className="fill-[#0369A1] font-mono text-[10px] font-bold">
          P_atm (+ carga)
        </text>

        {/* Tubulação de sucção até bomba */}
        <path
          d={`M 130 116 L 236 116 L 236 ${isFlooded ? 102 : 76} L 266 ${isFlooded ? 102 : 76}`}
          fill="none"
          stroke="#1E293B"
          strokeWidth="6"
          strokeLinejoin="round"
        />
        <text x="184" y="134" textAnchor="middle" className="fill-[#B91C1C] font-mono text-[10px] font-bold">
          − h_f,s ({frictionLossM.toFixed(2)} m)
        </text>

        {/* Bomba centrífuga */}
        <circle
          cx="290"
          cy={isFlooded ? 102 : 76}
          r="24"
          fill={isCritical ? '#FEE2E2' : '#DCFCE7'}
          stroke={isCritical ? '#DC2626' : '#059669'}
          strokeWidth="2.5"
        />
        <text
          x="290"
          y={(isFlooded ? 102 : 76) + 4}
          textAnchor="middle"
          className="fill-[#172033] font-mono text-[10px] font-bold"
        >
          BOMBA
        </text>
        {/* Recalque */}
        <line
          x1="306"
          y1={isFlooded ? 82 : 56}
          x2="306"
          y2="24"
          stroke="#1E293B"
          strokeWidth="5"
        />
        <polygon points="301,28 306,18 311,28" fill="#1E293B" />

        {/* Cota z_s - z_b */}
        <text x="200" y="162" textAnchor="middle" className="fill-[#334155] font-mono text-[10px] font-semibold">
          z_s − z_b = {elevationDiffM >= 0 ? `+${elevationDiffM.toFixed(1)}` : elevationDiffM.toFixed(1)} m (
          {isFlooded ? 'sucção afogada +' : 'sucção negativa −'})
        </text>
        <text x="200" y="176" textAnchor="middle" className="fill-[#526077] text-[10px]">
          Menor perda h_f,s na sucção ⇒ maior NPSHa ⇒ menor risco de cavitação
        </text>
      </svg>
    </div>
  );
};
