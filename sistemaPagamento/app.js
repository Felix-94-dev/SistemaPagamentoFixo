/* =====================================================================
   Controle de Alteração Salarial — lógica do app (Supabase)

   Regras desta versão:
   - Salário final é CALCULADO: salário registro + demais colunas do ano.
     Ele não é digitado nem importado (valores antigos dele no banco são ignorados).
   - Todas as colunas de valor são em reais (R$), formatadas em pt-BR.
   - Nada é excluído: funcionário, coluna, valor e usuário são INATIVADOS
     (somem da tela, continuam no banco com ativo = false).
   - Só o master (administrador@gcv.com) cadastra e inativa usuários,
     pela aba "Usuários" (Edge Function "usuarios" no Supabase).
   ===================================================================== */

/* ---------- 1. Configuração ---------- */
const SUPABASE_URL = 'https://bgpzbsxomzzmjbbexlbh.supabase.co';
const SUPABASE_KEY = 'sb_publishable_cYDbXDhfnTZwafoRQZSOsQ_EM9fTd2S'; // chave pública. NUNCA use a service_role aqui.
const MASTER_EMAIL = 'administrador@gcv.com';
const TIPO_REGISTRO = 'Salário registro';
const TIPO_FINAL = 'Salário final';
// Sessão só na aba: fechou a aba (ou o navegador), precisa entrar de novo.
// Antes ficava no localStorage e reabrir já entrava logado.
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true },
});

/* ---------- 2. Utilitários ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// "R$ 2.247,50" / "2247,50" / "2247.50" -> número
const num = s => { s = String(s).replace(/[R$\s]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = parseFloat(s); return isNaN(n) ? null : n; };

// Número -> "R$ 2.247,50"
const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = v => v == null ? '—' : fmtBRL.format(v);

const date = s => { const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : /^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10) : ''; };

const ok = ({ data, error }) => {
  if (error) {
    const faltaMigracao = /ativo|perfis/.test(error.message || '');
    alert(error.code === '23505' ? 'Registro duplicado (ex.: essa matrícula já existe nesta fazenda).'
      : faltaMigracao ? 'O banco ainda não foi atualizado. Rode o arquivo migracao.sql no SQL Editor do Supabase.'
      : 'Erro: ' + error.message);
    throw error;
  }
  return data;
};

async function todos(consulta) {
  const out = [];
  for (let de = 0; ; de += 1000) {
    const dados = ok(await consulta(de, de + 999));
    out.push(...dados);
    if (dados.length < 1000) return out;
  }
}

const seguro = fn => async (...a) => { try { await fn(...a); } catch { carregar().catch(() => {}); } };

/* ---------- 3. Estado e carregamento ---------- */
let D = { fazendas: [], tipos: [], funcionarios: [], perfis: [] };
let meuPerfil = null;                 // linha de "perfis" de quem está logado
const anos = new Set();
const ano = () => +$('#ano').value;
const souMaster = () => !!meuPerfil && meuPerfil.ativo && meuPerfil.papel === 'master'
  && String(meuPerfil.email).toLowerCase() === MASTER_EMAIL;
const tiposVisiveis = () => D.tipos.filter(t => t.ativo || $('#mostrarInativos').checked);

// Salário final = salário registro + todas as outras colunas ATIVAS do ano.
// Sem nenhum valor lançado no ano, devolve null ("sem salário final lançado").
function salarioFinal(r, a = ano()) {
  let soma = 0, tem = false;
  for (const t of D.tipos) {
    if (!t.ativo || t.nome === TIPO_FINAL) continue;
    const v = r.v[`${a}|${t.nome}`];
    if (v != null) { soma += +v; tem = true; }
  }
  return tem ? soma : null;
}

async function carregar() {
  const [fz, tp, fu, va] = await Promise.all([
    todos((a, b) => db.from('fazendas').select('id,nome,ativo').order('nome').range(a, b)),
    todos((a, b) => db.from('tipos').select('nome,ordem,ativo').order('ordem').range(a, b)),
    todos((a, b) => db.from('funcionarios').select('*').order('id').range(a, b)),
    todos((a, b) => db.from('valores').select('*').eq('ativo', true).order('funcionario_id').order('ano').order('tipo').range(a, b)),
  ]);
  const nomeFz = new Map(fz.map(f => [f.id, f.nome]));
  const porId = new Map();
  D = {
    fazendas: fz.filter(f => f.ativo !== false),
    tipos: tp,
    funcionarios: fu.map(f => { const r = { ...f, fazenda: nomeFz.get(f.fazenda_id), v: {} }; porId.set(f.id, r); return r; }),
    perfis: D.perfis,
  };
  va.forEach(x => { const r = porId.get(x.funcionario_id); if (r) r.v[`${x.ano}|${x.tipo}`] = x.valor; anos.add(x.ano); });
  anos.add(new Date().getFullYear());
  atualizarSeletores();
  render();
}

function atualizarSeletores() {
  const a = $('#ano').value, f = $('#fz').value;
  $('#ano').innerHTML = [...anos].sort().map(x => `<option>${x}</option>`).join('');
  $('#ano').value = a || new Date().getFullYear();
  const opts = D.fazendas.map(x => `<option value="${x.id}">${esc(x.nome)}</option>`).join('');
  $('#fz').innerHTML = '<option value="">Todas as fazendas</option>' + opts;
  $('#fz').value = f;
}

/* ---------- 4. Tela: filtro, tabela, KPIs e totais ---------- */
function visiveis() {
  const fil = $('#fz').value, q = norm($('#q').value), inativos = $('#mostrarInativos').checked;
  return D.funcionarios.filter(r => (r.ativo !== false || inativos)
    && (!fil || r.fazenda_id == fil)
    && (!q || norm(`${r.nome} ${r.matricula} ${r.funcao}`).includes(q)));
}

function render() {
  const rows = visiveis();
  const tipos = tiposVisiveis();
  const protegida = t => t.nome === TIPO_REGISTRO || t.nome === TIPO_FINAL;

  $('#tabela thead').innerHTML = '<tr><th>Fazenda</th><th>Matrícula</th><th>Nome</th><th>Função</th><th>Admissão</th>' +
    tipos.map(t => `<th class="${t.ativo ? '' : 'inativo'}">${esc(t.nome)}${t.ativo ? '' : ' (inativa)'}` +
      (protegida(t) ? '' : t.ativo
        ? `<button data-inativar-coluna="${esc(t.nome)}" title="Inativar coluna (sai da tela, fica no banco)">✕</button>`
        : `<button data-reativar-coluna="${esc(t.nome)}" title="Reativar coluna">↩</button>`) +
      '</th>').join('') + '</tr>';

  // Linhas só de leitura: editar é com duplo clique (abre o formulário)
  $('#tabela tbody').innerHTML = rows.map(r => {
    const final = salarioFinal(r);
    return `<tr data-id="${r.id}" class="${r.ativo === false ? 'inativo' : ''}" title="Clique duas vezes para editar">` +
      `<td>${esc(r.fazenda)}</td><td>${esc(r.matricula)}</td><td>${esc(r.nome)}</td><td>${esc(r.funcao)}</td>` +
      `<td>${r.admissao ? r.admissao.split('-').reverse().join('/') : ''}</td>` +
      tipos.map(t => t.nome === TIPO_FINAL
        ? `<td class="calculado" title="Calculado: salário registro + demais colunas">${brl(final)}</td>`
        : `<td class="valor">${r.v[`${ano()}|${t.nome}`] == null ? '—' : brl(+r.v[`${ano()}|${t.nome}`])}</td>`).join('') +
      '</tr>';
  }).join('');

  // KPIs: só funcionários ATIVOS dentro do filtro atual
  const ativos = rows.filter(r => r.ativo !== false);
  const finais = ativos.map(r => salarioFinal(r)).filter(v => v != null);
  const soma = finais.reduce((s, v) => s + v, 0);
  $('#cFunc').textContent = ativos.length;
  $('#cSoma').textContent = finais.length ? brl(soma) : '—';
  $('#cMedia').textContent = finais.length ? brl(soma / finais.length) : '—';
  $('#cFalta').textContent = ativos.length - finais.length;
  $('#n').textContent = `${ativos.length} funcionário(s)`;

  // Totais por coluna (só ativos, no filtro atual)
  $('#tabela tfoot').innerHTML = '<tr><td colspan="5">Total do filtro</td>' +
    tipos.map(t => `<td>${brl(t.nome === TIPO_FINAL ? (finais.length ? soma : null)
      : ativos.reduce((s, r) => s + (+r.v[`${ano()}|${t.nome}`] || 0), 0))}</td>`).join('') + '</tr>';
}

/* ---------- 5. Formulário de funcionário (novo / editar / inativar) ---------- */
let editandoId = null;   // null = novo lançamento; id = edição

function atualizarFinalForm() {
  let soma = 0, tem = false;
  document.querySelectorAll('[data-tipo-form]').forEach(inp => {
    const n = num(inp.value);
    if (n !== null) { soma += n; tem = true; }
  });
  $('#ffFinal').textContent = tem ? brl(soma) : '—';
}

function abrirFormulario(r) {
  editandoId = r ? r.id : null;
  $('#tituloFuncionario').textContent = r ? 'Editar funcionário' : 'Novo funcionário';
  $('#ffSalvar').textContent = r ? 'Alterar' : 'Salvar';
  $('#tituloValores').textContent = `Valores de ${ano()} (em reais)`;
  $('#ffFazenda').innerHTML = D.fazendas.map(x => `<option value="${x.id}">${esc(x.nome)}</option>`).join('');
  $('#ffFazenda').value = r ? r.fazenda_id : (+$('#fz').value || D.fazendas[0]?.id);
  $('#ffMatricula').value = r?.matricula ?? '';
  $('#ffNome').value = r?.nome ?? '';
  $('#ffFuncao').value = r?.funcao ?? '';
  $('#ffAdmissao').value = r?.admissao ?? '';
  $('#camposValores').innerHTML = D.tipos.filter(t => t.ativo && t.nome !== TIPO_FINAL).map(t =>
    `<label>${esc(t.nome)} <input class="moeda" inputmode="decimal" data-tipo-form="${esc(t.nome)}" placeholder="R$ 0,00" value="${r && r.v[`${ano()}|${t.nome}`] != null ? brl(+r.v[`${ano()}|${t.nome}`]) : ''}"></label>`).join('');
  const btn = $('#ffInativar');
  btn.hidden = !r;
  btn.textContent = r && r.ativo === false ? 'Reativar funcionário' : 'Inativar funcionário';
  atualizarFinalForm();
  $('#dlgFuncionario').showModal();
  $('#ffNome').focus?.();
}

$('#tabela tbody').addEventListener('dblclick', e => {
  const r = D.funcionarios.find(x => x.id == e.target.closest('tr')?.dataset.id);
  if (r) abrirFormulario(r);
});
$('#camposValores').addEventListener('input', atualizarFinalForm);
$('#ffCancelar').onclick = () => $('#dlgFuncionario').close();

$('#fFuncionario').onsubmit = seguro(async e => {
  e.preventDefault();
  const dados = {
    fazenda_id: +$('#ffFazenda').value,
    matricula: $('#ffMatricula').value.trim() || null,
    nome: $('#ffNome').value.trim(),
    funcao: $('#ffFuncao').value.trim() || null,
    admissao: $('#ffAdmissao').value || null,
  };
  // Valores do ano: preenchido grava, vazio inativa (nada é excluído)
  const valores = [];
  for (const inp of document.querySelectorAll('[data-tipo-form]')) {
    if (inp.value.trim() === '') valores.push({ tipo: inp.dataset.tipoForm, valor: null });
    else {
      const n = num(inp.value);
      if (n === null) return alert(`Valor inválido em "${inp.dataset.tipoForm}". Digite em reais, ex.: 1.500,00`);
      valores.push({ tipo: inp.dataset.tipoForm, valor: n });
    }
  }

  let id = editandoId;
  if (id) ok(await db.from('funcionarios').update(dados).eq('id', id));
  else id = ok(await db.from('funcionarios').insert({ ...dados, ativo: true }).select('id'))[0].id;

  const gravar = valores.filter(v => v.valor !== null);
  if (gravar.length) ok(await db.from('valores').upsert(
    gravar.map(v => ({ funcionario_id: id, ano: ano(), tipo: v.tipo, valor: v.valor, ativo: true })),
    { onConflict: 'funcionario_id,ano,tipo' }));
  const limpar = valores.filter(v => v.valor === null).map(v => v.tipo);
  if (limpar.length) ok(await db.from('valores').update({ ativo: false })
    .eq('funcionario_id', id).eq('ano', ano()).in('tipo', limpar));

  $('#dlgFuncionario').close();
  await carregar();
});

$('#ffInativar').onclick = seguro(async () => {
  const r = D.funcionarios.find(x => x.id === editandoId);
  if (!r) return;
  const ativar = r.ativo === false;
  if (!ativar && !confirm(`Inativar ${r.nome || 'este funcionário'}? Ele sai da tela, mas continua no banco.`)) return;
  ok(await db.from('funcionarios').update({ ativo: ativar }).eq('id', r.id));
  $('#dlgFuncionario').close();
  await carregar();
});

$('#ano').onchange = $('#fz').onchange = $('#q').oninput = $('#mostrarInativos').onchange = render;

/* ---------- 6. Botões do cabeçalho ---------- */
$('#addRow').onclick = () => abrirFormulario(null);
$('#addYear').onclick = () => {
  const y = +prompt('Qual ano deseja criar?', Math.max(...anos) + 1);
  if (y > 1999) { anos.add(y); atualizarSeletores(); $('#ano').value = y; render(); }
};
$('#addCol').onclick = seguro(async () => {
  const n = (prompt('Nome da nova coluna (valor em reais):') || '').trim();
  if (!n) return;
  if (norm(n) === norm(TIPO_FINAL)) return alert('O salário final já existe e é calculado automaticamente.');
  const existente = D.tipos.find(t => norm(t.nome) === norm(n));
  if (existente && !existente.ativo) {
    if (confirm(`A coluna "${existente.nome}" existe e está inativa. Reativar?`)) {
      ok(await db.from('tipos').update({ ativo: true }).eq('nome', existente.nome));
      await carregar();
    }
    return;
  }
  ok(await db.from('tipos').insert({ nome: n, ordem: Math.max(0, ...D.tipos.map(t => t.ordem || 0)) + 1, ativo: true }));
  await carregar();
});
$('#addFz').onclick = seguro(async () => {
  const n = (prompt('Nome da fazenda:') || '').trim().toUpperCase();
  if (n) { ok(await db.from('fazendas').insert({ nome: n, ativo: true })); await carregar(); }
});
$('#refresh').onclick = seguro(async () => { await carregar(); if (souMaster()) await carregarUsuarios(); });

/* ---------- 7. Exportar (CSV, Excel .xlsx ou PDF) ---------- */
// Dados do filtro atual: só ativos, salário final calculado, valores numéricos
function dadosExportacao() {
  const tipos = D.tipos.filter(t => t.ativo);
  const linhas = visiveis().filter(r => r.ativo !== false);
  const valor = (r, t) => t.nome === TIPO_FINAL ? salarioFinal(r) : (r.v[`${ano()}|${t.nome}`] ?? null);
  return {
    tipos,
    cabecalho: ['Fazenda', 'Matrícula', 'Nome', 'Função', 'Admissão', ...tipos.map(t => t.nome)],
    linhas: linhas.map(r => [r.fazenda ?? '', r.matricula ?? '', r.nome ?? '', r.funcao ?? '',
      r.admissao ? r.admissao.split('-').reverse().join('/') : '',
      ...tipos.map(t => valor(r, t))]),
    totais: tipos.map(t => linhas.reduce((soma, r) => soma + (+valor(r, t) || 0), 0)),
  };
}
const nomeArquivo = ext => `controle_salarial_${ano()}.${ext}`;
const baixar = (blob, nome) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

// Bibliotecas de XLSX/PDF só carregam quando o usuário pede esse formato
const scriptsCarregados = {};
const carregarScript = src => scriptsCarregados[src] ??= new Promise((resolve, reject) => {
  const el = document.createElement('script');
  el.src = src; el.onload = resolve;
  el.onerror = () => reject(new Error('Não consegui carregar a biblioteca de exportação. Verifique a internet/proxy e tente de novo.'));
  document.head.appendChild(el);
});

function exportarCsv() {
  const { cabecalho, linhas, totais } = dadosExportacao();
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const numero = v => v == null ? '' : String(Math.round(v * 100) / 100).replace('.', ',');
  const corpo = linhas.map(l => l.map((v, i) => i < 5 ? q(v) : numero(v)).join(';'));
  corpo.push([q('TOTAL'), '', '', '', '', ...totais.map(numero)].join(';'));
  baixar(new Blob(['\ufeff' + [cabecalho.map(q).join(';'), ...corpo].join('\r\n')], { type: 'text/csv;charset=utf-8' }), nomeArquivo('csv'));
}

async function exportarXlsx() {
  await carregarScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  const { cabecalho, linhas, totais } = dadosExportacao();
  const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...linhas, ['TOTAL', '', '', '', '', ...totais]]);
  ws['!cols'] = cabecalho.map((_, i) => ({ wch: [22, 12, 34, 24, 12][i] ?? 16 }));
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: linhas.length, c: cabecalho.length - 1 } }) };
  // Formato de moeda nas colunas de valor (o número continua somável no Excel)
  for (let r = 1; r <= linhas.length + 1; r++)
    for (let c = 5; c < cabecalho.length; c++) {
      const cel = ws[XLSX.utils.encode_cell({ r, c })];
      if (cel && typeof cel.v === 'number') cel.z = '"R$" #,##0.00';
    }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Salários ${ano()}`);
  XLSX.writeFile(wb, nomeArquivo('xlsx'));
}

async function exportarPdf() {
  await carregarScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/4.2.1/jspdf.umd.min.js');
  await carregarScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/5.0.9/jspdf.plugin.autotable.min.js');
  const { cabecalho, linhas, totais } = dadosExportacao();
  const doc = new window.jspdf.jsPDF({ orientation: 'landscape', format: 'a3' });
  const fazenda = $('#fz').selectedOptions[0]?.textContent ?? '';
  doc.setFontSize(14); doc.text(`Controle Salarial — ${ano()}`, 14, 14);
  doc.setFontSize(10); doc.text(`${fazenda} · ${linhas.length} funcionário(s)`, 14, 20);
  doc.autoTable({
    startY: 24,
    head: [cabecalho],
    body: linhas.map(l => l.map((v, i) => i < 5 ? String(v ?? '') : (v == null ? '—' : brl(v)))),
    foot: [['TOTAL', '', '', '', '', ...totais.map(brl)]],
    styles: { fontSize: 7, cellPadding: 1.6 },
    headStyles: { fillColor: [29, 69, 51], textColor: 255 },
    footStyles: { fillColor: [228, 239, 232], textColor: 20, fontStyle: 'bold' },
    columnStyles: Object.fromEntries(cabecalho.map((_, i) => [i, { halign: i < 5 ? 'left' : 'right' }])),
    didDrawPage: dados => {
      doc.setFontSize(8);
      doc.text(`Página ${dados.pageNumber}`, doc.internal.pageSize.getWidth() - 24, doc.internal.pageSize.getHeight() - 8);
    },
  });
  doc.save(nomeArquivo('pdf'));
}

/* ---------- 7b. Modelo editável: gerar, alterar no Excel e importar em lote ---------- */
const semAcento = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

// Gera o modelo com os funcionários do filtro/ano atual, já com ID para
// a importação saber exatamente quem é quem. Salário final vai só para
// conferência (é calculado e ignorado na volta).
async function exportarModelo() {
  await carregarScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  const tipos = D.tipos.filter(t => t.ativo && t.nome !== TIPO_FINAL);
  const linhas = visiveis().filter(r => r.ativo !== false);
  const cabecalho = ['ID', 'Fazenda', 'Matrícula', 'Nome', 'Função', 'Admissão',
    ...tipos.map(t => t.nome), 'Salário final (calculado)'];
  const dados = linhas.map(r => [r.id, r.fazenda ?? '', r.matricula ?? '', r.nome ?? '', r.funcao ?? '',
    r.admissao ? r.admissao.split('-').reverse().join('/') : '',
    ...tipos.map(t => r.v[`${ano()}|${t.nome}`] ?? null), salarioFinal(r)]);
  const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...dados]);
  ws['!cols'] = cabecalho.map((_, i) => ({ wch: [8, 20, 12, 34, 24, 12][i] ?? 17 }));
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: dados.length, c: cabecalho.length - 1 } }) };
  for (let r = 1; r <= dados.length; r++)
    for (let c = 6; c < cabecalho.length; c++) {
      const cel = ws[XLSX.utils.encode_cell({ r, c })];
      if (cel && typeof cel.v === 'number') cel.z = '"R$" #,##0.00';
    }
  const instrucoes = XLSX.utils.aoa_to_sheet([
    ['Modelo de alteração em lote — Controle Salarial'],
    [`Ano dos valores: ${ano()}. Importe de volta com o ano ${ano()} selecionado no sistema.`],
    [''],
    ['Como usar:'],
    ['1. Altere os dados e valores na aba Funcionários.'],
    ['2. NÃO altere a coluna ID: é ela que identifica cada funcionário.'],
    ['3. Linha nova sem ID cria um funcionário novo (nome e fazenda obrigatórios).'],
    ['4. Apagar uma linha NÃO inativa o funcionário. Para inativar, use o formulário no sistema.'],
    ['5. Valor em branco apaga (inativa) aquele valor no ano.'],
    ['6. Salário final é calculado pelo sistema e ignorado na importação.'],
    ['7. Fazenda precisa ser uma já cadastrada, escrita igual.'],
    ['8. Antes de gravar, o sistema mostra a conferência: quantos alteram, quantos entram e os erros.'],
  ]);
  instrucoes['!cols'] = [{ wch: 110 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Funcionários');
  XLSX.utils.book_append_sheet(wb, instrucoes, 'Instruções');
  XLSX.writeFile(wb, `modelo_controle_salarial_${ano()}.xlsx`);
}

// Monta o plano de importação a partir das linhas da planilha (objetos
// por título de coluna). Não grava nada: só separa atualizar/criar/erros.
function planoImportacao(linhas) {
  // Só mexe nas colunas que vieram na planilha: coluna apagada do
  // modelo não apaga os valores de ninguém.
  const colunas = new Set(linhas.flatMap(l => Object.keys(l).map(semAcento)));
  const tipos = D.tipos.filter(t => t.ativo && t.nome !== TIPO_FINAL && colunas.has(semAcento(t.nome))).map(t => t.nome);
  const fazendaPorNome = new Map(D.fazendas.map(f => [semAcento(f.nome), f]));
  const porId = new Map(D.funcionarios.map(r => [String(r.id), r]));
  const plano = { atualizar: [], criar: [], erros: [] };
  const idsVistos = new Set();

  linhas.forEach((linha, i) => {
    const n = i + 2; // linha na planilha (1 é o cabeçalho)
    const pegar = (...nomes) => {
      for (const nome of nomes) {
        const chave = Object.keys(linha).find(k => semAcento(k) === semAcento(nome));
        if (chave !== undefined && linha[chave] !== undefined) return linha[chave];
      }
      return '';
    };
    const nome = String(pegar('Nome') ?? '').trim();
    const fazenda = fazendaPorNome.get(semAcento(pegar('Fazenda')));
    if (!nome && !String(pegar('ID') ?? '').trim() && !String(pegar('Fazenda') ?? '').trim()) return; // linha vazia
    if (!nome) return plano.erros.push(`Linha ${n}: nome em branco.`);
    if (!fazenda) return plano.erros.push(`Linha ${n}: fazenda "${pegar('Fazenda')}" não cadastrada.`);

    let admissao = pegar('Admissão');
    if (admissao instanceof Date) admissao = admissao.toISOString().slice(0, 10);
    else {
      admissao = String(admissao ?? '').trim();
      const br = admissao.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (br) admissao = `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
      else if (admissao && !/^\d{4}-\d{2}-\d{2}$/.test(admissao))
        return plano.erros.push(`Linha ${n}: admissão inválida "${admissao}" (use dd/mm/aaaa).`);
    }

    const valores = [];
    for (const tipo of tipos) {
      const bruto = pegar(tipo);
      if (bruto === '' || bruto == null) valores.push({ tipo, valor: null });
      else {
        const v = typeof bruto === 'number' ? bruto : num(String(bruto));
        if (v === null) return plano.erros.push(`Linha ${n}: valor inválido em "${tipo}".`);
        valores.push({ tipo, valor: v });
      }
    }

    const item = {
      dados: {
        fazenda_id: fazenda.id,
        matricula: String(pegar('Matrícula') ?? '').trim() || null,
        nome,
        funcao: String(pegar('Função') ?? '').trim() || null,
        admissao: admissao || null,
      },
      valores,
    };
    const id = String(pegar('ID') ?? '').trim();
    if (!id) return plano.criar.push(item);
    if (!porId.has(id)) return plano.erros.push(`Linha ${n}: ID ${id} não existe no sistema.`);
    if (idsVistos.has(id)) return plano.erros.push(`Linha ${n}: ID ${id} repetido na planilha.`);
    idsVistos.add(id);
    plano.atualizar.push({ id: porId.get(id).id, ...item });
  });
  return plano;
}

let planoPendente = null;
async function lerModelo(arquivo) {
  await carregarScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  const wb = XLSX.read(await arquivo.arrayBuffer(), { cellDates: true });
  const aba = wb.Sheets['Funcionários'] ?? wb.Sheets[wb.SheetNames[0]];
  const linhas = XLSX.utils.sheet_to_json(aba, { defval: '' });
  planoPendente = planoImportacao(linhas);
  const { atualizar, criar, erros } = planoPendente;
  $('#resumoImportacao').textContent =
    `Ano ${ano()}: ${atualizar.length} funcionário(s) serão alterados, ${criar.length} novo(s) serão criados` +
    (erros.length ? ` e ${erros.length} linha(s) têm erro e serão ignoradas.` : '.');
  $('#errosImportacao').innerHTML = erros.map(e => `<li>${esc(e)}</li>`).join('');
  $('#impConfirmar').disabled = !atualizar.length && !criar.length;
  $('#dlgImportar').showModal();
}

$('#arquivoModelo').addEventListener('change', async e => {
  const arquivo = e.target.files[0];
  e.target.value = '';
  if (arquivo) { try { await lerModelo(arquivo); } catch (err) { alert('Não consegui ler o modelo: ' + err.message); } }
});
$('#impCancelar').onclick = () => { planoPendente = null; $('#dlgImportar').close(); };
$('#impConfirmar').onclick = seguro(async () => {
  if (!planoPendente) return;
  const { atualizar, criar } = planoPendente;
  const falhas = [];
  const gravarValores = async (id, valores) => {
    const gravar = valores.filter(v => v.valor !== null);
    if (gravar.length) ok(await db.from('valores').upsert(
      gravar.map(v => ({ funcionario_id: id, ano: ano(), tipo: v.tipo, valor: v.valor, ativo: true })),
      { onConflict: 'funcionario_id,ano,tipo' }));
    const limpar = valores.filter(v => v.valor === null).map(v => v.tipo);
    if (limpar.length) ok(await db.from('valores').update({ ativo: false })
      .eq('funcionario_id', id).eq('ano', ano()).in('tipo', limpar));
  };
  for (const item of atualizar) {
    try {
      ok(await db.from('funcionarios').update(item.dados).eq('id', item.id));
      await gravarValores(item.id, item.valores);
    } catch (err) { falhas.push(`${item.dados.nome}: ${err.message}`); }
  }
  for (const item of criar) {
    try {
      const novo = ok(await db.from('funcionarios').insert({ ...item.dados, ativo: true }).select('id'))[0];
      await gravarValores(novo.id, item.valores);
    } catch (err) { falhas.push(`${item.dados.nome}: ${err.message}`); }
  }
  planoPendente = null;
  $('#dlgImportar').close();
  await carregar();
  alert(`Importação concluída: ${atualizar.length} alterado(s), ${criar.length} criado(s)` +
    (falhas.length ? `.\nFalhas:\n${falhas.join('\n')}` : '.'));
});

const menuExportar = $('#menuExportar');
const fecharMenu = () => { menuExportar.hidden = true; $('#exportar').setAttribute('aria-expanded', 'false'); };
$('#exportar').onclick = e => {
  e.stopPropagation();
  menuExportar.hidden = !menuExportar.hidden;
  $('#exportar').setAttribute('aria-expanded', String(!menuExportar.hidden));
};
document.addEventListener('click', fecharMenu);
menuExportar.addEventListener('click', async e => {
  const formato = e.target.dataset.exportar;
  if (!formato) return;
  fecharMenu();
  try {
    if (formato === 'csv') exportarCsv();
    else if (formato === 'xlsx') await exportarXlsx();
    else if (formato === 'modelo') await exportarModelo();
    else if (formato === 'importar') $('#arquivoModelo').click();
    else await exportarPdf();
  } catch (err) { alert(err.message); }
});

/* ---------- 8. Aba de usuários (só master) ---------- */
function trocarAba(usuarios) {
  $('#abaSalarios').hidden = usuarios;
  $('#abaUsuarios').hidden = !usuarios;
  $('#abaBtnSalarios').classList.toggle('ativa', !usuarios);
  $('#abaBtnUsuarios').classList.toggle('ativa', usuarios);
  document.querySelectorAll('.so-salarios').forEach(b => b.hidden = usuarios);
}
$('#abaBtnSalarios').onclick = () => trocarAba(false);
$('#abaBtnUsuarios').onclick = () => { trocarAba(true); carregarUsuarios().catch(() => {}); };

async function chamarUsuarios(corpo) {
  const { data, error } = await db.functions.invoke('usuarios', { body: corpo });
  if (error) {
    let msg = 'Não consegui falar com a função "usuarios" do Supabase. Ela foi publicada? (veja o MIGRACAO.md)';
    try { const j = await error.context?.json(); if (j?.erro) msg = j.erro; } catch {}
    throw new Error(msg);
  }
  if (data?.erro) throw new Error(data.erro);
  return data;
}

async function carregarUsuarios() {
  if (!souMaster()) return;
  D.perfis = ok(await db.from('perfis').select('*').order('email'));
  $('#tabelaUsuarios tbody').innerHTML = D.perfis.map(p => `<tr class="${p.ativo ? '' : 'inativo'}">
    <td>${esc(p.nome || '—')}</td><td>${esc(p.email)}</td>
    <td>${p.papel === 'master' ? 'Master' : 'Usuário'}</td>
    <td>${p.ativo ? 'Ativo' : 'Inativo'}</td>
    <td>${String(p.email).toLowerCase() === MASTER_EMAIL ? ''
      : p.ativo ? `<button data-inativar-usuario="${p.id}">Inativar</button>`
                : `<button data-reativar-usuario="${p.id}">Reativar</button>`}</td></tr>`).join('');
}

$('#fUsuario').onsubmit = async e => {
  e.preventDefault();
  $('#erroUsuario').textContent = '';
  try {
    await chamarUsuarios({ acao: 'criar', nome: $('#uNome').value.trim(), email: $('#uEmail').value.trim(), senha: $('#uSenha').value });
    e.target.reset();
    await carregarUsuarios();
    alert('Usuário cadastrado.');
  } catch (err) { $('#erroUsuario').textContent = err.message; }
};

$('#tabelaUsuarios tbody').addEventListener('click', async e => {
  const { inativarUsuario, reativarUsuario } = e.target.dataset;
  const id = inativarUsuario || reativarUsuario;
  if (!id) return;
  const p = D.perfis.find(x => x.id === id);
  if (inativarUsuario && !confirm(`Inativar ${p?.email}? A pessoa não consegue mais entrar, mas o cadastro continua no banco.`)) return;
  try {
    await chamarUsuarios({ acao: inativarUsuario ? 'inativar' : 'reativar', id });
    await carregarUsuarios();
  } catch (err) { $('#erroUsuario').textContent = err.message; }
});

/* ---------- 9. Login / sessão ---------- */
let logado = false;
const mostrar = on => { $('#login').hidden = on; $('#app').hidden = !on; carregando(false); };
const carregando = (on, texto = 'Entrando') => {
  $('#carregando').hidden = !on;
  $('#carregandoTexto').textContent = texto;
  $('#entrar').disabled = on;
  $('#entrar').textContent = on ? 'Entrando…' : 'Entrar';
};
// Se algo travar na abertura, não fica preso na tela de carregamento
setTimeout(() => { if ($('#app').hidden && $('#login').hidden) mostrar(false); }, 20000);

// E-mail salvo (só o e-mail, nunca a senha) e olho de ver a senha
const emailSalvo = localStorage.getItem('emailLogin');
if (emailSalvo) { $('#email').value = emailSalvo; $('#salvarEmail').checked = true; }
$('#verSenha').onclick = () => {
  const campo = $('#senha'), mostrarSenha = campo.type === 'password';
  campo.type = mostrarSenha ? 'text' : 'password';
  $('#verSenha').title = mostrarSenha ? 'Ocultar senha' : 'Mostrar senha';
  $('#verSenha').setAttribute('aria-label', $('#verSenha').title);
  campo.focus();
};

$('#fLogin').onsubmit = async e => {
  e.preventDefault();
  const email = $('#email').value.trim();
  if ($('#salvarEmail').checked) localStorage.setItem('emailLogin', email);
  else localStorage.removeItem('emailLogin');
  carregando(true);
  const { error } = await db.auth.signInWithPassword({ email, password: $('#senha').value });
  if (error) { carregando(false); $('#erroLogin').textContent = 'E-mail ou senha inválidos.'; }
  // sem erro, o carregamento fica até a tela principal abrir (mostrar(true))
};
// Senha nunca fica no campo depois de sair ou de entrar
const limparSenha = () => {
  $('#senha').value = '';
  $('#senha').type = 'password';
  $('#verSenha').title = 'Mostrar senha';
  $('#verSenha').setAttribute('aria-label', 'Mostrar senha');
};
$('#sair').onclick = () => { limparSenha(); db.auth.signOut(); };

// Depois do login, confere o perfil: inativo (ou sem perfil) não entra.
db.auth.onAuthStateChange((_evento, sessao) => {
  if (sessao && !logado) {
    logado = true;
    setTimeout(async () => {
      try {
        const { data, error } = await db.from('perfis').select('*').eq('id', sessao.user.id).maybeSingle();
        if (error) throw error;
        if (!data || !data.ativo) {
          $('#erroLogin').textContent = !data
            ? 'Seu usuário ainda não tem perfil no sistema. Fale com o administrador.'
            : 'Seu usuário está inativo. Fale com o administrador.';
          carregando(false);
          await db.auth.signOut();
          return;
        }
        meuPerfil = data;
        $('#quemSou').textContent = `${data.email}${souMaster() ? ' (master)' : ''}`;
        $('#abaBtnUsuarios').hidden = !souMaster();
        trocarAba(false);
        limparSenha();
        await carregar();
        if (souMaster()) await carregarUsuarios();
        mostrar(true);   // só abre com a página toda carregada
      } catch (err) {
        $('#erroLogin').textContent = /perfis/.test(err.message || '')
          ? 'O banco ainda não foi atualizado. Rode o arquivo migracao.sql no SQL Editor do Supabase.'
          : 'Erro ao entrar: ' + err.message;
        carregando(false);
        await db.auth.signOut().catch(() => {});
      }
    });
  } else if (!sessao) {
    logado = false; meuPerfil = null; limparSenha(); mostrar(false);
  }
});
