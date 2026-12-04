import { useState } from 'react';
import { formatarReais, hojeIso, useCarga, type Assinatura as Dados } from './api';
import { Erro, Esqueleto, Vazio } from './Estados';

/** O mês atual e os 23 anteriores. Lista própria porque input type="month" falta no Firefox e no Safari de PC. */
function listarMeses(): { valor: string; rotulo: string }[] {
  const [ano = 0, mes = 1] = hojeIso().split('-').map(Number);
  return Array.from({ length: 24 }, (_, i) => {
    const data = new Date(ano, mes - 1 - i, 1);
    const nome = data.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return {
      valor: `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}`,
      rotulo: nome.charAt(0).toUpperCase() + nome.slice(1),
    };
  });
}

export function Assinatura() {
  const meses = listarMeses();
  const [mes, setMes] = useState(meses[0]?.valor ?? '');
  const { dados, erro, recarregar } = useCarga<Dados>(`/assinatura?mes=${mes}`);

  return (
    <section aria-labelledby="titulo-assinatura" className="fluxo">
      <h1 id="titulo-assinatura">Assinatura</h1>
      <div className="filtros">
        <label>
          Mês
          <select value={mes} onChange={(e) => setMes(e.target.value)}>
            {meses.map((m) => (
              <option key={m.valor} value={m.valor}>
                {m.rotulo}
              </option>
            ))}
          </select>
        </label>
      </div>

      {erro && <Erro texto={erro} aoTentar={recarregar} />}
      {!dados && !erro && <Esqueleto rotulo="Carregando assinatura…" />}
      {dados && dados.totalCentavos === 0 && (
        <Vazio
          icone="assinatura"
          titulo={`Sem cobrança em ${meses.find((m) => m.valor === dados.mes)?.rotulo.toLowerCase() ?? dados.mes}`}
          texto="A cobrança começa quando um agrônomo registra visita no mês."
        />
      )}
      {dados && dados.totalCentavos > 0 && (
        <div className="painel fatura" aria-live="polite">
          <p className="meta">Total do mês</p>
          <p className="total">{formatarReais(dados.totalCentavos)}</p>
          <dl>
            <div>
              <dt>
                Agrônomos ativos
                <small>
                  {dados.agronomosAtivos} {dados.agronomosAtivos === 1 ? 'agrônomo' : 'agrônomos'} ×{' '}
                  {formatarReais(dados.valorAgronomosCentavos / (dados.agronomosAtivos || 1))}
                </small>
              </dt>
              <dd>{formatarReais(dados.valorAgronomosCentavos)}</dd>
            </div>
            <div>
              <dt>
                Visitas excedentes
                <small>
                  {dados.visitasExcedentes > 0
                    ? `${dados.visitasExcedentes} além das ${dados.franquiaVisitas} incluídas`
                    : `${dados.visitas} de ${dados.franquiaVisitas} visitas incluídas`}
                </small>
              </dt>
              <dd>{formatarReais(dados.valorExcedenteCentavos)}</dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}
