import { describe, expect, it } from 'vitest';
import { calcularAssinatura, ehMes } from '../src/assinaturas/regras.js';

describe('calcularAssinatura', () => {
  it('mês sem visita não cobra nada', () => {
    expect(calcularAssinatura('2026-11', { agronomosAtivos: 0, visitas: 0 })).toEqual({
      mes: '2026-11',
      agronomosAtivos: 0,
      visitas: 0,
      franquiaVisitas: 0,
      visitasExcedentes: 0,
      valorAgronomosCentavos: 0,
      valorExcedenteCentavos: 0,
      totalCentavos: 0,
    });
  });

  it('dentro da franquia somada cobra só os agrônomos ativos', () => {
    const fatura = calcularAssinatura('2026-11', { agronomosAtivos: 3, visitas: 120 });
    expect(fatura).toMatchObject({ franquiaVisitas: 120, visitasExcedentes: 0, valorAgronomosCentavos: 59700, totalCentavos: 59700 });
  });

  it('cobra 500 centavos por visita além da franquia', () => {
    const fatura = calcularAssinatura('2026-11', { agronomosAtivos: 2, visitas: 95 });
    expect(fatura).toMatchObject({ franquiaVisitas: 80, visitasExcedentes: 15, valorExcedenteCentavos: 7500, totalCentavos: 39800 + 7500 });
  });

  it('usa o plano negociado da revenda quando há um', () => {
    const plano = { valorAgronomoCentavos: 10000, franquiaVisitasPorAgronomo: 10, valorExcedenteCentavos: 100 };
    expect(calcularAssinatura('2026-11', { agronomosAtivos: 1, visitas: 12 }, plano).totalCentavos).toBe(10200);
  });
});

describe('ehMes', () => {
  it('aceita só AAAA-MM com mês de 01 a 12', () => {
    expect(ehMes('2026-01')).toBe(true);
    expect(ehMes('2026-12')).toBe(true);
    for (const mes of ['0000-01', '2026-13', '2026-00', '2026-1', '2026-01-01', '', undefined, 202601]) expect(ehMes(mes)).toBe(false);
  });
});
