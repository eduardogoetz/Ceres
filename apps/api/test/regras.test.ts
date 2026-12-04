import { describe, expect, it } from 'vitest';
import { ehUuid, validarLavoura, validarProdutor } from '../src/agronomico/regras.js';
import { lerCredenciais } from '../src/identidade/autenticacao.js';
import { gerarHashSenha, verificarSenha } from '../src/identidade/senha.js';

const lavoura = { produtorId: 'p', nome: 'Talhão 1', cultura: 'Soja', areaHa: 12.5, municipio: 'Sorriso' };

describe('validarProdutor', () => {
  it('exige nome e telefone e normaliza email vazio para null', () => {
    expect(validarProdutor({ nome: ' Ana ', telefone: '9999', email: '' })).toEqual({
      valor: { nome: 'Ana', telefone: '9999', email: null },
    });
    expect(validarProdutor({ nome: 'Ana' })).toHaveProperty('erro');
    expect(validarProdutor({ nome: '  ', telefone: '1' })).toHaveProperty('erro');
    expect(validarProdutor(null)).toHaveProperty('erro');
    expect(validarProdutor({ nome: 'Ana', telefone: '1', email: 3 })).toHaveProperty('erro');
    expect(validarProdutor({ nome: 'A'.repeat(201), telefone: '1' })).toHaveProperty('erro');
    expect(validarProdutor({ nome: 'A'.repeat(200), telefone: '1' })).toHaveProperty('valor');
    expect(validarProdutor({ nome: 'Ana', telefone: '1', email: `${'a'.repeat(250)}@x.test` })).toHaveProperty('erro');
  });
});

describe('validarLavoura', () => {
  it('aceita lavoura completa', () => {
    expect(validarLavoura(lavoura)).toEqual({ valor: lavoura });
  });

  it('recusa campo ausente e área que não seja número positivo', () => {
    expect(validarLavoura({ ...lavoura, cultura: undefined })).toHaveProperty('erro');
    expect(validarLavoura({ ...lavoura, municipio: 'M'.repeat(201) })).toHaveProperty('erro');
    for (const areaHa of [0, -1, '10', Number.NaN, Infinity]) {
      expect(validarLavoura({ ...lavoura, areaHa })).toHaveProperty('erro');
    }
  });
});

describe('ehUuid', () => {
  it('reconhece só UUID', () => {
    expect(ehUuid('3f1c2a4e-0000-4000-8000-000000000000')).toBe(true);
    expect(ehUuid('1')).toBe(false);
    expect(ehUuid(undefined)).toBe(false);
  });
});

describe('lerCredenciais', () => {
  it('exige os três campos e normaliza revenda e e-mail', () => {
    expect(lerCredenciais({ revenda: ' Agro-Norte ', email: ' A@B.test ', senha: 's' })).toEqual({
      revenda: 'agro-norte',
      email: 'a@b.test',
      senha: 's',
    });
    expect(lerCredenciais({ revenda: ' ', email: 'a', senha: 's' })).toBeNull();
    expect(lerCredenciais({ revenda: 'r', email: 'a', senha: 's'.repeat(201) })).toBeNull();
    expect(lerCredenciais({ revenda: 'r'.repeat(101), email: 'a', senha: 's' })).toBeNull();
    expect(lerCredenciais({ revenda: 'r', email: 'a' })).toBeNull();
    expect(lerCredenciais(undefined)).toBeNull();
  });
});

describe('senha', () => {
  it('confere só a senha certa e usa sal novo a cada hash', async () => {
    const hash = await gerarHashSenha('segredo');
    expect(await verificarSenha('segredo', hash)).toBe(true);
    expect(await verificarSenha('outra', hash)).toBe(false);
    expect(await gerarHashSenha('segredo')).not.toBe(hash);
  });

  it('recusa hash malformado', async () => {
    expect(await verificarSenha('x', 'texto-qualquer')).toBe(false);
    expect(await verificarSenha('x', 'scrypt$AAAA$AAAA')).toBe(false);
  });
});
