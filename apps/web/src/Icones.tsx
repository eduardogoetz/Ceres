import type { ReactNode } from 'react';

const DESENHOS = {
  visita: (
    <>
      <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
      <path d="M12 6.5v6M9 9.5h6" />
    </>
  ),
  recomendacao: (
    <>
      <path d="M6 3h8l5 5v13H6z" />
      <path d="M14 3v5h5M9.5 13h6M9.5 17h6" />
    </>
  ),
  historico: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
      <path d="M3.5 3.5V8H8M12 7.5V12l3 2" />
    </>
  ),
  lavoura: <path d="M3 8c3-2 6-2 9 0s6 2 9 0M3 13c3-2 6-2 9 0s6 2 9 0M3 18c3-2 6-2 9 0s6 2 9 0" />,
  produtor: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
    </>
  ),
  safra: (
    <>
      <path d="M4 6h16v15H4zM4 10.5h16M8.5 3v5M15.5 3v5" />
    </>
  ),
  assinatura: (
    <>
      <path d="M3 6h18v12H3zM3 10h18M6.5 14.5h4" />
    </>
  ),
  sair: <path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" />,
  tema: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
    </>
  ),
  imprimir: <path d="M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z" />,
  alerta: (
    <>
      <path d="M12 3.5 2.5 20h19z" />
      <path d="M12 10v4.5M12 17.5v.01" />
    </>
  ),
  mais: (
    <>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type NomeIcone = keyof typeof DESENHOS;

export function Icone({ nome }: { nome: NomeIcone }) {
  return (
    <svg
      className="icone"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {DESENHOS[nome]}
    </svg>
  );
}

/** Espiga estilizada: Ceres é a deusa romana dos grãos. */
export function Marca({ compacta = false }: { compacta?: boolean }) {
  return (
    <span className={compacta ? 'marca compacta' : 'marca'}>
      <svg viewBox="0 0 32 32" aria-hidden="true" fill="currentColor">
        <path d="M16 31V10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M16 10c-2.6-2-2.6-6.5 0-8.5 2.6 2 2.6 6.5 0 8.5z" />
        <path d="M15 16c-4 0-6.5-2.8-6.5-6 4 0 6.5 2.8 6.5 6zM17 16c4 0 6.5-2.8 6.5-6-4 0-6.5 2.8-6.5 6z" />
        <path d="M15 22.5c-4 0-6.5-2.8-6.5-6 4 0 6.5 2.8 6.5 6zM17 22.5c4 0 6.5-2.8 6.5-6-4 0-6.5 2.8-6.5 6z" />
      </svg>
      <span>Ceres</span>
    </span>
  );
}

/** Curvas de nível: textura de fundo da marca. */
export function CurvasDeNivel() {
  return (
    <svg className="curvas" viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((anel) => {
        const r = 30 + anel * 26;
        return (
          <path
            key={anel}
            d={`M ${200 - r} 230 C ${200 - r} ${150 - r * 0.6}, ${210 + r * 0.9} ${120 - r * 0.7}, ${215 + r} 210 S ${170 + r * 0.4} ${300 + r * 0.55}, ${200 - r} 230 Z`}
          />
        );
      })}
    </svg>
  );
}
