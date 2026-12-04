export type Plano = { valorAgronomoCentavos: number; franquiaVisitasPorAgronomo: number; valorExcedenteCentavos: number };

export type Assinatura = {
  mes: string;
  agronomosAtivos: number;
  visitas: number;
  franquiaVisitas: number;
  visitasExcedentes: number;
  valorAgronomosCentavos: number;
  valorExcedenteCentavos: number;
  totalCentavos: number;
};

// Vale para toda revenda sem linha em plano_assinatura.
export const PLANO_PADRAO: Plano = { valorAgronomoCentavos: 19900, franquiaVisitasPorAgronomo: 40, valorExcedenteCentavos: 500 };

export function ehMes(valor: unknown): valor is string {
  return typeof valor === 'string' && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(valor);
}

// Agrônomo ativo: registrou ao menos uma visita no mês. A franquia soma a de cada agrônomo ativo.
export function calcularAssinatura(mes: string, uso: { agronomosAtivos: number; visitas: number }, plano = PLANO_PADRAO): Assinatura {
  const { agronomosAtivos, visitas } = uso;
  const franquiaVisitas = agronomosAtivos * plano.franquiaVisitasPorAgronomo;
  const visitasExcedentes = Math.max(0, visitas - franquiaVisitas);
  const valorAgronomosCentavos = agronomosAtivos * plano.valorAgronomoCentavos;
  const valorExcedenteCentavos = visitasExcedentes * plano.valorExcedenteCentavos;
  return {
    mes,
    agronomosAtivos,
    visitas,
    franquiaVisitas,
    visitasExcedentes,
    valorAgronomosCentavos,
    valorExcedenteCentavos,
    totalCentavos: valorAgronomosCentavos + valorExcedenteCentavos,
  };
}
