import React, { useMemo, useState } from 'react';
import { Activity, Gauge, Info, RotateCcw } from 'lucide-react';
import {
  calculateNpshAvailable,
  calculateTransmitter4to20mA,
} from '../../utils/cesgranrio14Formulas';
import { FormulaDisplay, NpshSuctionSchematic } from './FormulaVisuals';

// ============================================================================
// 1. Simulador Interativo de Transmissor 4–20 mA (Instrumentação — Q44)
// ============================================================================

export const Transmitter4to20mASimulator: React.FC = () => {
  const [currentMa, setCurrentMa] = useState(13.6);
  const [lrv, setLrv] = useState(200);
  const [urv, setUrv] = useState(1200);
  const [unit, setUnit] = useState('kPa');

  const result = useMemo(
    () => calculateTransmitter4to20mA({ currentMa, lrv, urv }),
    [currentMa, lrv, urv]
  );

  const restoreQ44 = () => {
    setCurrentMa(13.6);
    setLrv(200);
    setUrv(1200);
    setUnit('kPa');
  };

  return (
    <section className="ui-card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
        <div>
          <div className="ui-kicker flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
            Simulador Interativo — Questão 44
          </div>
          <h3 className="ui-section-title mt-1">
            Transmissor Linear 4–20 mA (Zero Vivo)
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Ajuste a corrente medida (4 a 20 mA) e os limites LRV/URV para acompanhar a fração do span e a variável de processo (PV).
          </p>
        </div>
        <button
          type="button"
          onClick={restoreQ44}
          className="ui-btn-secondary text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
          Exemplo da Q44 (13,6 mA)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-[var(--border-subtle)]">
        {/* Stage Visual */}
        <div className="space-y-4 p-5 lg:col-span-7">
          <div className="rounded-lg bg-[var(--bg-surface-subtle)]/55 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-[var(--text-muted)]">
                  Variável de Processo Calculada (PV)
                </div>
                <div className="mt-0.5 font-mono text-2xl font-bold text-[var(--brand-primary-ink)] tabular-nums">
                  {result.pv.toFixed(1).replace('.0', '')} {unit}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xs text-[var(--text-muted)]">
                  Percentual da faixa (Span)
                </div>
                <div className="text-lg font-bold text-[var(--text-primary)]">
                  {result.spanPct.toFixed(1)}%
                </div>
              </div>
            </div>

            <div className="mt-4">
              <div className="flex justify-between font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                <span>
                  4 mA (0% · {lrv} {unit})
                </span>
                <span>12 mA (50%)</span>
                <span>
                  20 mA (100% · {urv} {unit})
                </span>
              </div>
              <div className="relative mt-1.5 h-3.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)] ring-1 ring-[var(--border-strong)]">
                <div
                  className="h-full bg-[var(--brand-primary)] transition-all duration-150"
                  style={{ width: `${Math.max(2, result.spanPct)}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {[4, 8, 12, 13.6, 16, 20].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCurrentMa(preset)}
                    className={`min-h-[32px] whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                      Math.abs(currentMa - preset) < 0.05
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary-ink)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    {preset} mA
                  </button>
                ))}
              </div>
            </div>
          </div>

          <FormulaDisplay
            formula={{
              id: 'sim-420-formula',
              label: 'Equação substituída ao vivo',
              expression: `PV = ${lrv} + [(${result.clampedMa.toFixed(1)} − 4) / 16] · (${urv} − ${lrv}) = ${lrv} + ${result.spanFraction.toFixed(3)} × ${result.range}`,
              boxedResult: `${result.pv.toFixed(1).replace('.0', '')} ${unit}`,
              explanation:
                'Ponto de ouro: 4 mA representa o LRV (limite inferior da faixa), não zero absoluto da grandeza.',
            }}
          />
        </div>

        {/* Deck de controles */}
        <div className="space-y-4 border-t border-[var(--border-subtle)] p-5 lg:col-span-5 lg:border-t-0">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
              <label htmlFor="sim-ma-slider">Corrente medida I (mA)</label>
              <span className="font-mono font-bold text-[var(--brand-primary-ink)] tabular-nums">
                {result.clampedMa.toFixed(1)} mA
              </span>
            </div>
            <input
              id="sim-ma-slider"
              type="range"
              min={4}
              max={20}
              step={0.1}
              value={result.clampedMa}
              onChange={(e) => setCurrentMa(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--brand-primary)]"
            />
            <input
              type="number"
              min={4}
              max={20}
              step={0.1}
              value={currentMa}
              aria-label="Valor numérico da corrente em mA"
              onChange={(e) => setCurrentMa(Number(e.target.value) || 4)}
              className="ui-input mt-2 font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
              LRV (4 mA)
              <input
                type="number"
                value={lrv}
                onChange={(e) => setLrv(Number(e.target.value) || 0)}
                className="ui-input mt-1 font-mono"
              />
            </label>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
              URV (20 mA)
              <input
                type="number"
                value={urv}
                onChange={(e) => setUrv(Number(e.target.value) || 0)}
                className="ui-input mt-1 font-mono"
              />
            </label>
          </div>

          <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
            Unidade da PV
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="ui-select mt-1"
            >
              <option value="kPa">kPa (Pressão)</option>
              <option value="bar">bar (Pressão)</option>
              <option value="m³/h">m³/h (Vazão)</option>
              <option value="%">% (Nível)</option>
              <option value="°C">°C (Temperatura)</option>
            </select>
          </label>
        </div>
      </div>
    </section>
  );
};

// ============================================================================
// 2. Simulador Interativo de NPSH Disponível (Escoamento e Bombas — Q60)
// ============================================================================

export const NpshAvailableSimulator: React.FC = () => {
  const [patmKpa, setPatmKpa] = useState(101.3);
  const [pvKpa, setPvKpa] = useState(3.2);
  const [rho, setRho] = useState(1000);
  const [gravity, setGravity] = useState(9.81);
  const [elevationDiffM, setElevationDiffM] = useState(2.0);
  const [suctionLossM, setSuctionLossM] = useState(1.5);

  const calc = useMemo(
    () =>
      calculateNpshAvailable({
        patmKpa,
        pvKpa,
        rhoKgM3: rho,
        gravity,
        elevationDiffM,
        suctionHeadLossM: suctionLossM,
      }),
    [patmKpa, pvKpa, rho, gravity, elevationDiffM, suctionLossM]
  );

  const resetDefaults = () => {
    setPatmKpa(101.3);
    setPvKpa(3.2);
    setRho(1000);
    setGravity(9.81);
    setElevationDiffM(2.0);
    setSuctionLossM(1.5);
  };

  return (
    <section className="ui-card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
        <div>
          <div className="ui-kicker flex items-center gap-1.5">
            <Gauge className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
            Simulador Operacional — Questão 60
          </div>
          <h3 className="ui-section-title mt-1">
            NPSH Disponível na Sucção (Prevenção de Cavitação)
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Altere a perda de carga na sucção (h_f,s), cota do nível (z_s − z_b) e pressão de vapor (P_v) para observar o impacto imediato no NPSHa.
          </p>
        </div>

        <button
          type="button"
          onClick={resetDefaults}
          className="ui-btn-secondary text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
          Condição padrão
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-[var(--border-subtle)]">
        {/* Stage Visual + Termos */}
        <div className="space-y-4 p-5 lg:col-span-7">
          <NpshSuctionSchematic
            elevationDiffM={elevationDiffM}
            frictionLossM={suctionLossM}
            npshAvailable={calc.npshAvailable}
          />

          <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 sm:grid-cols-4 sm:divide-y-0">
            <div className="p-3">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                + P_atm / (ρg)
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-[var(--status-success)] tabular-nums">
                +{calc.patmHead.toFixed(2)} m
              </div>
            </div>
            <div className="p-3">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                ± (z_s − z_b)
              </div>
              <div
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  calc.elevationTerm >= 0
                    ? 'text-[var(--status-success)]'
                    : 'text-[var(--status-error)]'
                }`}
              >
                {calc.elevationTerm >= 0 ? '+' : ''}
                {calc.elevationTerm.toFixed(2)} m
              </div>
            </div>
            <div className="p-3">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                − P_v / (ρg)
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-[var(--status-error)] tabular-nums">
                −{calc.pvHead.toFixed(2)} m
              </div>
            </div>
            <div className="p-3">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                − h_f,s (sucção)
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-[var(--status-error)] tabular-nums">
                −{calc.frictionLossTerm.toFixed(2)} m
              </div>
            </div>
          </div>

          <FormulaDisplay
            formula={{
              id: 'sim-npsh-formula',
              label: 'NPSHa = Patm/(ρg) + (zs − zb) − Pv/(ρg) − hf,s',
              expression: `NPSHa = ${calc.patmHead.toFixed(2)} + (${calc.elevationTerm.toFixed(2)}) − ${calc.pvHead.toFixed(2)} − ${calc.frictionLossTerm.toFixed(2)}`,
              boxedResult: `${calc.npshAvailable.toFixed(2)} mcl`,
            }}
          />

          <div className="ui-surface-subtle flex items-start gap-2.5 p-3 text-xs text-[var(--text-secondary)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
            <div>
              <strong>Comparação operacional com NPSH requerido (NPSHr):</strong>{' '}
              o <code>NPSHr</code> é informado exclusivamente na curva do{' '}
              <strong>fabricante da bomba</strong> para a vazão de operação.
              Para evitar cavitação, o sistema deve operar com{' '}
              <code className="font-mono font-semibold">NPSHa &gt; NPSHr</code>{' '}
              e margem de segurança.
            </div>
          </div>
        </div>

        {/* Sliders e Inputs */}
        <div className="space-y-4 border-t border-[var(--border-subtle)] p-5 lg:col-span-5 lg:border-t-0">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
              <label htmlFor="npsh-hfs">Perda de carga na sucção h_f,s (m)</label>
              <span className="font-mono font-bold text-[var(--status-error)] tabular-nums">
                {suctionLossM.toFixed(2)} m
              </span>
            </div>
            <input
              id="npsh-hfs"
              type="range"
              min={0.1}
              max={8}
              step={0.1}
              value={suctionLossM}
              onChange={(e) => setSuctionLossM(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--status-error)]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
              <label htmlFor="npsh-zs">Diferença de nível z_s − z_b (m)</label>
              <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                {elevationDiffM >= 0
                  ? `+${elevationDiffM.toFixed(1)}`
                  : elevationDiffM.toFixed(1)}{' '}
                m
              </span>
            </div>
            <input
              id="npsh-zs"
              type="range"
              min={-5}
              max={8}
              step={0.5}
              value={elevationDiffM}
              onChange={(e) => setElevationDiffM(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--brand-primary)]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
              <label htmlFor="npsh-pv">Pressão de vapor P_v (kPa)</label>
              <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                {pvKpa.toFixed(1)} kPa
              </span>
            </div>
            <input
              id="npsh-pv"
              type="range"
              min={0.5}
              max={70}
              step={0.5}
              value={pvKpa}
              onChange={(e) => setPvKpa(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--brand-accent)]"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5 pt-1">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
              P_atm (kPa)
              <input
                type="number"
                step={1}
                value={patmKpa}
                onChange={(e) =>
                  setPatmKpa(Math.max(10, Number(e.target.value) || 101.3))
                }
                className="ui-input mt-1 font-mono"
              />
            </label>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
              ρ (kg/m³)
              <input
                type="number"
                step={50}
                value={rho}
                onChange={(e) =>
                  setRho(Math.max(200, Number(e.target.value) || 1000))
                }
                className="ui-input mt-1 font-mono"
              />
            </label>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
              g (m/s²)
              <input
                type="number"
                step={0.1}
                value={gravity}
                onChange={(e) =>
                  setGravity(Math.max(1, Number(e.target.value) || 9.81))
                }
                className="ui-input mt-1 font-mono"
              />
            </label>
          </div>
        </div>
      </div>
    </section>
  );
};
