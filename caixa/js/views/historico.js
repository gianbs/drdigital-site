// Histórico: quem criou, alterou ou excluiu cada registro. Vem direto da nuvem; só o dono recebe.

import { store } from '../store.js';
import { esc, brl, dataBR, iso, dataExtenso, mesCurto } from '../util.js';
import { icon } from '../icons.js';
import { segmentado, vazio } from '../ui.js';
import { lerHistorico, estado, nuvemLigada } from '../sync.js';

const POR_PAGINA = 50;
let papel = '';
let chave = null; // o que está carregado: registro + filtro
let linhas = [];
let temMais = false;
let erro = '';
let carregando = false;
let quando = 0;
let reabriu = true; // entrou na tela agora: busca de novo
addEventListener('hashchange', () => (reabriu = true));

const TIPO = { lancamentos: 'lançamento', clientes: 'cliente', vendas: 'venda parcelada', fixos: 'gasto fixo', contas: 'conta', config: 'ajustes', fechamentos: 'fechamento de caixa' };
const LANC = { receita: 'receita', despesa: 'despesa', transferencia: 'transferência' };
const CAMPOS = {
  descricao: 'Descrição', nome: 'Nome', valor: 'Valor', total: 'Total', contado: 'Contado', pago: 'Pago', pagoEm: 'Data do pagamento', vencimento: 'Vencimento', data: 'Data',
  categoria: 'Categoria', clienteId: 'Cliente', fornecedor: 'Fornecedor', forma: 'Forma', contaId: 'Conta', contaDestinoId: 'Conta de destino', obs: 'Observação', tipo: 'Tipo',
  telefone: 'WhatsApp', doc: 'CPF/CNPJ', email: 'E-mail', endereco: 'Endereço', dia: 'Dia do vencimento', inicio: 'Início', fim: 'Término', parcelado: 'Parcelado', parcelas: 'Parcelas',
  parcelaInicial: 'Parcela inicial', ativo: 'Ativo', ignorado: 'Mês pulado', saldoInicial: 'Saldo inicial', empresa: 'Nome da empresa', metaMensal: 'Meta mensal', margemAlvo: 'Margem desejada (%)', horaFechar: 'Hora do aviso de fechamento',
  categoriasReceita: 'Categorias de receita', categoriasDespesa: 'Categorias de despesa', formas: 'Formas de pagamento',
};
const DINHEIRO = ['valor', 'total', 'contado', 'saldoInicial', 'metaMensal'];

function mostrar(k, v) {
  if (typeof v === 'boolean' || ['pago', 'ignorado', 'parcelado'].includes(k)) return v ? 'sim' : 'não';
  if (DINHEIRO.includes(k)) return brl(v || 0);
  if (v === undefined || v === null || v === '') return 'vazio';
  if (Array.isArray(v)) return `${v.length} itens`;
  if (['clienteId', 'contaId', 'contaDestinoId'].includes(k)) return store.get(v)?.nome || 'removido';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return dataBR(v);
  if (/^\d{4}-\d{2}$/.test(v)) return mesCurto(v);
  return String(v);
}

function mudancas(h) {
  if (h.acao !== 'alterou') return [];
  const a = h.antes || {};
  const d = h.depois || {};
  const vago = (x) => x === undefined || x === null || x === '' || x === false || x === 0;
  return Object.keys(CAMPOS).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(d[k]) && !(vago(a[k]) && vago(d[k])))
    .map((k) => `${CAMPOS[k]}: ${mostrar(k, a[k])} → ${mostrar(k, d[k])}`);
}

function item(h) {
  const d = h.depois || h.antes || {};
  const tipo = h.col === 'lancamentos' ? LANC[d.tipo] || TIPO.lancamentos : TIPO[h.col] || h.col;
  const nome = h.col === 'fechamentos' ? dataBR(d.data) : d.descricao || d.nome || '';
  const valor = d.valor ?? d.total ?? d.contado;
  const quem = h.papel === 'sistema' ? 'Painel do Supabase' : h.autor_email === estado.email ? 'Você' : h.autor_email || 'Usuário removido';
  const hora = new Date(h.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const lista = mudancas(h);
  const ic = { criou: ['plus', 'entrada'], alterou: ['edit', 'marca'], excluiu: ['trash', 'saida'], restaurou: ['undo', 'neutra'] }[h.acao] || ['clock', 'neutra'];
  return `<div class="linha linha-alta">
    <span class="bolha ${ic[1]}">${icon(ic[0])}</span>
    <div class="linha-txt"><b>${esc(quem)} ${esc(h.acao)} ${esc(tipo)}${nome ? ` “${esc(nome)}”` : ''}</b>
      ${lista.map((t) => `<small class="mudanca">${esc(t)}</small>`).join('')}
      <small>${hora}${h.papel === 'funcionario' ? ' · funcionário' : ''}</small></div>
    ${valor !== undefined && h.acao !== 'alterou' ? `<span class="valor">${brl(valor)}</span>` : ''}
  </div>`;
}

function corpo() {
  if (erro) return vazio('cloudOff', 'Não foi possível abrir o histórico', erro, '<button class="btn" data-acao="recarregar">Tentar de novo</button>');
  if (!linhas.length) return carregando || !quando ? '<p class="fraco">Carregando…</p>' : vazio('clock', 'Nada registrado ainda', 'O histórico começa a contar a partir do dia em que foi ativado.');
  const dias = new Map();
  for (const h of linhas) {
    const d = iso(new Date(h.em));
    if (!dias.has(d)) dias.set(d, []);
    dias.get(d).push(h);
  }
  return [...dias].map(([d, hs]) => `<section class="grupo"><h3 class="grupo-titulo dia"><span>${esc(dataExtenso(d))}</span></h3><div class="lista">${hs.map(item).join('')}</div></section>`).join('')
    + (temMais ? `<div class="dias-acoes"><button type="button" class="btn-texto" data-acao="mais-historico">${carregando ? 'Carregando…' : 'Mostrar mais antigos'}</button></div>` : '');
}

function pintar() {
  const el = document.getElementById('lista-hist');
  if (el) el.innerHTML = corpo();
}

async function carregar(registro, mais = false) {
  const minha = `${registro}|${papel}`;
  if (chave !== minha) {
    linhas = [];
    quando = 0;
  }
  chave = minha;
  carregando = true;
  erro = '';
  pintar();
  try {
    const novas = await lerHistorico({ registro, papel, antesDe: mais ? linhas[linhas.length - 1]?.id : 0, limite: POR_PAGINA });
    if (chave !== minha) return; // trocou de tela ou de filtro enquanto carregava
    linhas = mais ? [...linhas, ...novas] : novas;
    temMais = novas.length === POR_PAGINA;
  } catch (e) {
    if (chave !== minha) return;
    erro = e.message;
  }
  carregando = false;
  quando = Date.now();
  pintar();
}

const registroAtual = () => decodeURIComponent(location.hash.split('/')[2] || '');

export default {
  titulo: 'Histórico',
  render(param) {
    if (!nuvemLigada) return vazio('clock', 'Histórico', 'O histórico precisa da nuvem ligada.');
    return `
      ${param ? '<p class="nota"><a href="#/historico">Ver o histórico completo</a></p>'
        : `<div class="barra-filtros">${segmentado('papel', [['', 'Todos'], ['funcionario', 'Funcionário'], ['dono', 'Dono']], papel, 'data-muda="papel"')}</div>`}
      <div id="lista-hist">${chave === `${param}|${param ? '' : papel}` ? corpo() : '<p class="fraco">Carregando…</p>'}</div>`;
  },
  montar() {
    if (!nuvemLigada) return;
    const r = registroAtual();
    if (r) papel = '';
    // A tela é redesenhada a cada sincronização: só busca de novo se mudou o que se vê ou passou um tempo.
    const novo = reabriu;
    reabriu = false;
    if (novo || erro || chave !== `${r}|${papel}` || (!carregando && Date.now() - quando > 15000 && linhas.length <= POR_PAGINA)) carregar(r);
  },
  mudou(nome, valor) {
    if (nome === 'papel') papel = valor;
  },
  acoes: {
    'recarregar': () => (carregar(registroAtual()), false),
    'mais-historico': () => (carregar(registroAtual(), true), false),
  },
};
