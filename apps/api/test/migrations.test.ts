import { describe, expect, it } from 'vitest';
import { lerVariavel } from '../src/compartilhado/config.js';
import { listarPendentes } from '../src/compartilhado/migrations.js';

describe('listarPendentes', () => {
  it('devolve em ordem apenas o que falta aplicar', () => {
    const arquivos = ['0003_c.sql', '0001_a.sql', '0002_b.sql', 'LEIAME.md'];
    expect(listarPendentes(arquivos, new Set(['0001_a.sql']))).toEqual(['0002_b.sql', '0003_c.sql']);
  });

  it('recusa nome fora do padrão', () => {
    expect(() => listarPendentes(['1_a.sql'], new Set())).toThrow('inválido');
  });

  it('recusa versão repetida', () => {
    expect(() => listarPendentes(['0001_a.sql', '0001_b.sql'], new Set())).toThrow('mesma versão');
  });
});

describe('lerVariavel', () => {
  it('falha quando a variável não existe ou está vazia', () => {
    expect(() => lerVariavel('X', {})).toThrow('X');
    expect(() => lerVariavel('X', { X: '' })).toThrow('X');
    expect(lerVariavel('X', { X: 'valor' })).toBe('valor');
  });
});
