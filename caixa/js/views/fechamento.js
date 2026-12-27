// Fechamento de caixa: situação de hoje e contagens anteriores.

import { store } from '../store.js';
import { esc, brl, hoje, dataExtenso } from '../util.js';
import { icon } from '../icons.js';
import { vazio } from '../ui.js';
import { infoFechamento } from '../calc.js';
import { seloFechamento } from '../fechamento.js';
import { ehFuncionario } from '../sync.js';

let quantos = 31;

export default {
  titulo: 'Fechamento de caixa',
  render() {
    const func = ehFuncionario();
    const lista = store.all('fechamentos').slice().sort((a, b) => b.data.localeCompare(a.data));
    const deHoje = lista.some((f) => f.data === hoje());
    const varias = new Set(lista.map((f) => f.contaId)).size > 1;
    return `
      <section class="cartao boas-vindas">
        <h2>${deHoje ? 'O caixa de hoje já foi contado' : 'O caixa de hoje ainda não foi fechado'}</h2>
        <p>${func ? 'Conte o dinheiro da gaveta e informe o total. O dono confere a diferença.' : 'Conte o dinheiro da gaveta e o app mostra se sobrou ou faltou.'}</p>
        <div class="botoes"><button class="btn ${deHoje ? 'sec' : ''}" data-acao="fechar-caixa">${icon('cash')}${deHoje ? 'Contar outro dia' : 'Fechar o caixa'}</button></div>
      </section>
      ${lista.length ? `<section class="grupo"><h3 class="grupo-titulo">Contagens</h3><div class="lista">${lista.slice(0, quantos).map((f) => `
        <div class="linha linha-toque" data-acao="abrir-fechamento" data-id="${esc(f.id)}" role="button" tabindex="0">
          <div class="linha-txt"><b>${esc(dataExtenso(f.data))}</b><small>${esc([varias ? store.get(f.contaId)?.nome : '', f.por].filter(Boolean).join(' · ') || 'Contagem da gaveta')}</small></div>
          <div class="linha-fim"><span class="valor">${brl(f.contado)}</span>${func ? '' : seloFechamento(infoFechamento(f))}</div>
          ${icon('chevR', 'seta')}
        </div>`).join('')}</div>
        ${lista.length > quantos ? '<div class="dias-acoes"><button type="button" class="btn-texto" data-acao="mais-fechamentos">Mostrar mais</button></div>' : ''}</section>`
        : vazio('cash', 'Nenhum fechamento ainda', 'As contagens de cada dia aparecem aqui.')}`;
  },
  acoes: { 'mais-fechamentos': () => (quantos += 31) },
};
